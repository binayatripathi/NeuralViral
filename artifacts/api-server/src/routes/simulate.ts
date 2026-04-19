import { Router, type Request, type Response } from "express";
import {
  db,
  simulationsTable,
  uploadsTable,
  usersTable,
  simulationResultsTable,
  usageEventsTable,
  userCalibrationTable,
} from "@workspace/db";
import { eq, desc, inArray, and, sql } from "drizzle-orm";
import multer from "multer";
import path from "path";
import { randomUUID } from "crypto";
import { ObjectStorageService, objectStorageClient, buildStoragePlaybackUrl } from "../lib/objectStorage";
import { validatePublicUrl } from "../lib/urlValidator";
import { rateLimit } from "../middlewares/rateLimit";
import { scrapeBusinessContext } from "../lib/urlScraper";
import { fetchSourceMetadata, type SourceMetadata } from "../lib/sourceMetadata";
import {
  SOCIAL_VIDEO_MAX_BYTES,
  isSupportedSocialVideoUrl,
  resolveSocialVideoUrl,
  extractFrameThumbnails,
  extractAudioTrack,
  downloadViaYtDlp,
  type VideoFrameThumbnail,
} from "../lib/socialVideoExtractor";
import { isUnlimitedEmail, UNLIMITED_BALANCE_SENTINEL } from "../lib/devUsers";
import { getCachedVideo, setCachedVideo } from "../lib/videoBytesCache";
import { computeFingerprintSimilarity, getUserFingerprint } from "../lib/fingerprint";

export const simulateRouter = Router();

// ─── Upload (multer, in-memory → object storage) ────────────────────────────
// We can't write to /tmp under autoscale because the upload request and the
// downstream simulation may run on different instances. Files are buffered in
// memory by multer, then streamed straight to private object storage and the
// storage object name is recorded on the upload row.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = /\.(mp4|mov|avi|webm|jpg|jpeg|png|gif|webp|mp3|wav|ogg|m4a|flac|txt|md|csv|json)$/i;
    if (allowed.test(file.originalname)) cb(null, true);
    else cb(new Error("Allowed formats: video/image/audio/text"));
  },
});

function parsePrivateObjectDir(): { bucketName: string; dirPrefix: string } {
  const raw = process.env.PRIVATE_OBJECT_DIR;
  if (!raw) throw new Error("PRIVATE_OBJECT_DIR is not configured");
  const trimmed = raw.startsWith("/") ? raw.slice(1) : raw;
  const parts = trimmed.split("/");
  return { bucketName: parts[0], dirPrefix: parts.slice(1).join("/") };
}

async function uploadBufferToStorage(
  buffer: Buffer,
  originalName: string,
  contentType: string,
): Promise<string> {
  const { bucketName, dirPrefix } = parsePrivateObjectDir();
  const ext = path.extname(originalName) || "";
  const objectId = `${Date.now()}-${randomUUID()}${ext}`;
  const objectName = dirPrefix
    ? `${dirPrefix}/uploads/${objectId}`
    : `uploads/${objectId}`;
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(buffer, {
    metadata: { contentType: contentType || "application/octet-stream" },
    resumable: false,
  });
  // Return the canonical storage path (`/<bucket>/<object>`) — readable by
  // `readUploadAsBase64` from any instance.
  return `/${bucketName}/${objectName}`;
}

async function readStorageObjectAsBuffer(storagePath: string): Promise<Buffer | null> {
  try {
    const trimmed = storagePath.startsWith("/") ? storagePath.slice(1) : storagePath;
    const idx = trimmed.indexOf("/");
    if (idx <= 0) return null;
    const bucketName = trimmed.slice(0, idx);
    const objectName = trimmed.slice(idx + 1);
    const [data] = await objectStorageClient
      .bucket(bucketName)
      .file(objectName)
      .download();
    return data;
  } catch (err) {
    console.error("[Storage] readObject failed:", err);
    return null;
  }
}

// Reviews are FREE for any signed-in user — no quota gating.
simulateRouter.post("/upload", upload.single("file"), async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required to upload content" });
    return;
  }
  try {
    const rawContentType = (req.body.contentType as string) || "image";
    const validContentTypes = ["image", "video", "audio", "text"] as const;
    if (!(validContentTypes as readonly string[]).includes(rawContentType)) {
      res.status(400).json({ error: `Invalid contentType "${rawContentType}".` });
      return;
    }
    const contentType = rawContentType as (typeof validContentTypes)[number];
    const rawUrl = req.body.url as string | undefined;

    let safeUrl: string | null = null;
    if (rawUrl) {
      try {
        safeUrl = await validatePublicUrl(rawUrl);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Invalid URL." });
        return;
      }
    }

    let storagePath: string | null = null;
    if (req.file?.buffer) {
      try {
        storagePath = await uploadBufferToStorage(
          req.file.buffer,
          req.file.originalname || "upload.bin",
          req.file.mimetype || "application/octet-stream",
        );
      } catch (err) {
        console.error("Object storage upload error:", err);
        res.status(500).json({
          error: "Could not store uploaded file. Make sure object storage is configured.",
        });
        return;
      }
    }

    const [uploadRecord] = await db
      .insert(uploadsTable)
      .values({
        userId: req.user?.id ?? null,
        contentType,
        filename: req.file?.originalname ?? null,
        filePath: storagePath,
        url: safeUrl,
      })
      .returning();

    res.json({
      uploadId: uploadRecord.id,
      contentType,
      filename: req.file?.originalname ?? null,
      url: safeUrl,
    });
  } catch (err) {
    console.error("Upload error:", err);
    res.status(500).json({ error: "Upload failed" });
  }
});

// Start simulation — auth + real upload required. No demo / synthetic results.
simulateRouter.post(
  "/simulate",
  rateLimit({
    action: "simulate",
    perMinute: 5,
    perDay: 50,
    proPerMinute: 20,
    proPerDay: 500,
  }),
  async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Login required to run simulations" });
      return;
    }

    const body = req.body as {
      uploadId?: string;
      goal?: "virality" | "ctr" | "recall";
    };
    const uploadId = body.uploadId ?? "";
    if (!uploadId) {
      res.status(400).json({ error: "uploadId is required — upload an ad first" });
      return;
    }

    const [up] = await db
      .select({ userId: uploadsTable.userId })
      .from(uploadsTable)
      .where(eq(uploadsTable.id, uploadId));
    if (!up) {
      res.status(404).json({ error: "Upload not found" });
      return;
    }
    if (up.userId !== req.user!.id) {
      res.status(403).json({ error: "You do not own this upload" });
      return;
    }

    const [simulation] = await db
      .insert(simulationsTable)
      .values({
        userId: req.user.id,
        uploadId,
        status: "pending",
        progress: 0,
        isDemo: "false",
      })
      .returning();

    await db.insert(usageEventsTable).values({
      userId: req.user.id,
      simulationId: simulation.id,
      eventType: "simulation_started",
    });

    const goal: OptimizationGoal = ["virality", "ctr", "recall"].includes(body.goal ?? "")
      ? (body.goal as OptimizationGoal)
      : "virality";

    runSimulationPipeline(simulation.id, uploadId, goal).catch((err) => {
      console.error(`Simulation ${simulation.id} pipeline error:`, err);
    });

    res.json({ simulationId: simulation.id, status: "pending" });
  } catch (err) {
    console.error("Simulate error:", err);
    res.status(500).json({ error: "Failed to start simulation" });
  }
});

// Get simulation details
simulateRouter.get("/simulations/:id", async (req: Request, res: Response) => {
  try {
    const simId = String(req.params.id);
    const [sim] = await db
      .select()
      .from(simulationsTable)
      .where(eq(simulationsTable.id, simId));

    if (!sim) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const isDemo = sim.isDemo === "true";
    if (!isDemo && sim.userId !== (req.user?.id ?? null)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const [up] = await db.select().from(uploadsTable).where(eq(uploadsTable.id, sim.uploadId));

    res.json({
      id: sim.id,
      status: sim.status,
      createdAt: sim.createdAt,
      contentType: up?.contentType ?? "unknown",
      filename: up?.filename ?? null,
      url: up?.url ?? null,
      playbackUrl:
        up?.contentType === "video"
          ? buildStoragePlaybackUrl(up?.filePath)
          : null,
      shareToken: sim.shareToken ?? null,
      isWinner: sim.isWinner,
      result: sim.result ?? null,
      failureReason: sim.status === "failed" ? (sim.failureReason ?? "unknown") : null,
      errorMessage: sim.status === "failed" ? (sim.errorMessage ?? null) : null,
    });
  } catch (err) {
    console.error("Get simulation error:", err);
    res.status(500).json({ error: "Failed to get simulation" });
  }
});

// List user simulations
simulateRouter.get("/simulations", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.json({
      simulations: [],
      summary: { totalReviews: 0, winners: 0, avgNeuralViralityScore: null, credits: 0, tier: "free" },
      hasMore: false,
    });
    return;
  }
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "all";

    const conditions = [eq(simulationsTable.userId, req.user.id)];
    if (statusFilter === "completed") {
      conditions.push(eq(simulationsTable.status, "completed"));
    } else if (statusFilter === "failed") {
      conditions.push(eq(simulationsTable.status, "failed"));
    } else if (statusFilter === "running") {
      conditions.push(
        sql`${simulationsTable.status} NOT IN ('completed', 'failed')`,
      );
    } else if (statusFilter === "winners") {
      conditions.push(eq(simulationsTable.isWinner, true));
    }

    const where = conditions.length === 1 ? conditions[0] : and(...conditions);

    // Fetch one extra row to compute hasMore without a second count query.
    const sims = await db
      .select()
      .from(simulationsTable)
      .where(where)
      .orderBy(desc(simulationsTable.createdAt))
      .limit(limit + 1)
      .offset(offset);

    const hasMore = sims.length > limit;
    const pageSims = hasMore ? sims.slice(0, limit) : sims;

    const uploadIds = [...new Set(pageSims.map((s) => s.uploadId))];
    const uploads = uploadIds.length
      ? await db.select().from(uploadsTable).where(inArray(uploadsTable.id, uploadIds))
      : [];
    const map = new Map(uploads.map((u) => [u.id, u]));

    // Summary stats — global across the user's history (not just this page).
    const [stats] = await db
      .select({
        total: sql<number>`COUNT(*)::int`,
        winners: sql<number>`COUNT(*) FILTER (WHERE ${simulationsTable.isWinner})::int`,
        avgScore: sql<number | null>`AVG(NULLIF((${simulationsTable.result}->>'neuralViralityScore')::numeric, NULL)) FILTER (WHERE ${simulationsTable.status} = 'completed')`,
      })
      .from(simulationsTable)
      .where(eq(simulationsTable.userId, req.user.id));

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.user.id));

    const isUnlimited = isUnlimitedEmail(req.user.email);

    res.json({
      simulations: pageSims.map((sim) => {
        const up = map.get(sim.uploadId);
        const result = (sim.result ?? null) as Record<string, unknown> | null;
        const nvs =
          result && typeof result.neuralViralityScore === "number"
            ? result.neuralViralityScore
            : null;
        return {
          id: sim.id,
          status: sim.status,
          createdAt: sim.createdAt,
          contentType: up?.contentType ?? "unknown",
          filename: up?.filename ?? null,
          url: up?.url ?? null,
          uploadId: sim.uploadId ?? null,
          isWinner: sim.isWinner,
          neuralViralityScore: nvs,
          result: sim.result ?? null,
          failureReason: sim.status === "failed" ? (sim.failureReason ?? "unknown") : null,
          errorMessage: sim.status === "failed" ? (sim.errorMessage ?? null) : null,
        };
      }),
      summary: {
        totalReviews: stats?.total ?? 0,
        winners: stats?.winners ?? 0,
        avgNeuralViralityScore:
          stats?.avgScore != null ? Math.round(Number(stats.avgScore) * 10) / 10 : null,
        credits: isUnlimited ? UNLIMITED_BALANCE_SENTINEL : (user?.improvementCreditsBalance ?? 0),
        unlimited: isUnlimited,
        tier: user?.tier ?? "free",
      },
      hasMore,
    });
  } catch (err) {
    console.error("List simulations error:", err);
    res.status(500).json({ error: "Failed to list simulations" });
  }
});

// Retry a failed simulation — re-runs the pipeline against the original
// upload. Used by the friendly failure card on the Simulate / Result pages
// so a transient Modal/GPU hiccup doesn't waste the user's time.
//
// Returns the *new* simulation id; the frontend redirects/streams into it.
// Same auth + per-minute/per-day rate limits as the original /simulate.
simulateRouter.post(
  "/simulations/:id/retry",
  rateLimit({
    action: "simulate",
    perMinute: 5,
    perDay: 50,
    proPerMinute: 20,
    proPerDay: 500,
  }),
  async (req: Request, res: Response) => {
    try {
      if (!req.isAuthenticated()) {
        res.status(401).json({ error: "Login required to retry a simulation" });
        return;
      }
      const simId = String(req.params.id);
      const [original] = await db
        .select()
        .from(simulationsTable)
        .where(eq(simulationsTable.id, simId));
      if (!original) {
        res.status(404).json({ error: "Simulation not found" });
        return;
      }
      if (original.userId !== req.user.id) {
        res.status(403).json({ error: "You do not own this simulation" });
        return;
      }
      // Confirm the underlying upload still exists & is owned by the caller —
      // the original ownership check on /simulate uses uploads.userId, so we
      // mirror it here so a deleted upload surfaces a clear 404 instead of
      // a confusing pipeline error.
      const [up] = await db
        .select({ userId: uploadsTable.userId })
        .from(uploadsTable)
        .where(eq(uploadsTable.id, original.uploadId));
      if (!up) {
        res.status(404).json({ error: "Original upload no longer exists — please re-upload." });
        return;
      }
      if (up.userId !== req.user.id) {
        res.status(403).json({ error: "You do not own the original upload" });
        return;
      }

      const [simulation] = await db
        .insert(simulationsTable)
        .values({
          userId: req.user.id,
          uploadId: original.uploadId,
          status: "pending",
          progress: 0,
          isDemo: "false",
        })
        .returning();

      await db.insert(usageEventsTable).values({
        userId: req.user.id,
        simulationId: simulation.id,
        eventType: "simulation_retried",
      });

      runSimulationPipeline(simulation.id, original.uploadId, "virality").catch((err) => {
        console.error(`Simulation ${simulation.id} pipeline error:`, err);
      });

      res.json({ simulationId: simulation.id, status: "pending", retriedFrom: original.id });
    } catch (err) {
      console.error("Retry simulation error:", err);
      res.status(500).json({ error: "Failed to retry simulation" });
    }
  },
);

// Usage endpoint — kept for back-compat. Always returns unlimited; surfaces credit balance.
simulateRouter.get("/usage", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.json({ used: 0, limit: null, tier: "free", credits: 0, resetDate: null });
    return;
  }
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.user.id));
  const isUnlimited = isUnlimitedEmail(req.user.email);
  res.json({
    used: user?.simulationsUsedThisMonth ?? 0,
    limit: null,
    tier: user?.tier ?? "free",
    credits: isUnlimited ? UNLIMITED_BALANCE_SENTINEL : (user?.improvementCreditsBalance ?? 0),
    unlimited: isUnlimited,
    resetDate: null,
  });
});

// ─── Pipeline ────────────────────────────────────────────────────────────────

type OptimizationGoal = "virality" | "ctr" | "recall";

// Stable, machine-readable codes for the failure card. Keep these in sync
// with the union documented on `simulationsTable.failureReason` and with the
// FRIENDLY_FAILURE_MESSAGES map in artifacts/neural-virality/src/lib/failureMessages.ts.
export type FailureReason =
  | "gpu_cold_start"
  | "gpu_unavailable"
  | "upload_invalid"
  | "unknown";

/**
 * Map a raw error from the simulation pipeline (axios/Modal/yt-dlp/etc.) to a
 * stable code. The Simulate page uses this to:
 *   - render a friendly headline (no raw HTTP/axios strings)
 *   - decide whether to silently auto-retry (only `gpu_cold_start`).
 */
export function classifyFailureReason(err: unknown): FailureReason {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  const lower = msg.toLowerCase();

  // Upload / link-fetch problems — surfaced via prefetchUrlAsBase64 and
  // socialVideoExtractor. These are user-fixable, never auto-retried.
  if (
    /couldn't fetch this video/i.test(msg) ||
    /100mb cap/i.test(msg) ||
    /exceeds the .* cap/i.test(msg) ||
    /private or requires sign-in/i.test(msg) ||
    /unavailable or has been removed/i.test(msg) ||
    /geo-blocked/i.test(msg) ||
    /supported video platform/i.test(msg) ||
    /resolved video url failed safety checks/i.test(msg) ||
    /timed out while resolving the video link/i.test(msg) ||
    /upload not found/i.test(msg)
  ) {
    return "upload_invalid";
  }

  // Cold-start / transient GPU hiccups — these are the ones worth a single
  // silent auto-retry. Modal returns 5xx / 429 / connection resets when an
  // instance is warming up or temporarily over-subscribed.
  const httpMatch = msg.match(/HTTP\s*(\d{3})/i);
  const httpStatus = httpMatch ? Number(httpMatch[1]) : null;
  if (
    httpStatus === 429 ||
    httpStatus === 502 ||
    httpStatus === 503 ||
    httpStatus === 504 ||
    /cold[- ]?start/i.test(lower) ||
    /timeout|timed out|etimedout|econnreset|econnrefused|socket hang up/i.test(lower)
  ) {
    return "gpu_cold_start";
  }

  // Anything else from the Modal hop — config missing, 500, or generic
  // "GPU temporarily unavailable" wrapper from callModalStage.
  if (/gpu temporarily unavailable|\(modal\) failed|modal endpoints/i.test(lower)) {
    return "gpu_unavailable";
  }

  return "unknown";
}

const REGION_CTR_WEIGHTS: Record<string, number> = {
  "Nucleus Accumbens": 1.4,
  "Prefrontal Cortex": 1.2,
  "Amygdala": 1.0,
  "V1/V2 Visual": 0.9,
  "Fusiform Gyrus": 0.8,
  "Hippocampus": 0.6,
  "Superior Temporal": 0.7,
  "Insula": 0.8,
};
const REGION_RECALL_WEIGHTS: Record<string, number> = {
  "Hippocampus": 1.5,
  "Amygdala": 1.3,
  "Insula": 1.1,
  "Prefrontal Cortex": 1.0,
  "Fusiform Gyrus": 0.9,
  "Superior Temporal": 0.8,
  "Nucleus Accumbens": 0.7,
  "V1/V2 Visual": 0.6,
};

function enrichAndSortVariants(
  variants: Array<{ rank: number; description: string; score: number; improvements: string[]; scoreDelta?: number }>,
  baseScore: number,
  brainRegions: Array<{ name: string; score: number; category: string }> = [],
  goal: OptimizationGoal = "virality",
): Array<{ rank: number; description: string; score: number; improvements: string[]; scoreDelta: number }> {
  const lowRegions = brainRegions.filter((r) => r.score < 60).map((r) => r.name.toLowerCase());

  const enriched = variants.map((v) => {
    const rawDelta = Math.round(Math.max(0, v.score - baseScore));
    let goalWeight = 1.0;
    const text = (v.description + " " + v.improvements.join(" ")).toLowerCase();

    if (goal === "ctr") {
      const mentions = Object.keys(REGION_CTR_WEIGHTS).some((r) => text.includes(r.toLowerCase()));
      goalWeight = mentions ? 1.3 : 1.0;
      if (lowRegions.some((r) => text.includes(r))) goalWeight += 0.2;
    } else if (goal === "recall") {
      const mentions = Object.keys(REGION_RECALL_WEIGHTS).some((r) => text.includes(r.toLowerCase()));
      goalWeight = mentions ? 1.3 : 1.0;
      if (lowRegions.some((r) => text.includes(r))) goalWeight += 0.2;
    }

    return { ...v, scoreDelta: rawDelta, _sortKey: rawDelta * goalWeight };
  });

  enriched.sort((a, b) => b._sortKey - a._sortKey);
  return enriched.map(({ _sortKey: _k, ...v }, idx) => ({ ...v, rank: idx + 1 }));
}

// Keyword bag per MiroFish archetype. Used by the client-side persona-bias
// fallback to compute affinity vs. the inferred target audience/platform/topic
// /tone — MiroFish itself returns the same 20-archetype catalogue regardless
// of the bias_personas_to_audience flag (verified 2026-04-19), so without this
// pass the persona mix the user sees would not actually reflect targeting.
const ARCHETYPE_KEYWORDS: Record<string, string[]> = {
  "Tech Early Adopter": ["tech", "technology", "ai", "startup", "gadget", "developer", "saas", "software"],
  "Gen-Z Creator": ["gen-z", "genz", "tiktok", "creator", "teen", "young", "youth", "viral"],
  "Urban Professional": ["professional", "linkedin", "career", "b2b", "executive", "luxury", "consulting", "finance"],
  "Skeptical Parent": ["family", "parent", "mom", "dad", "kids", "child", "school"],
  "Gaming Streamer": ["gaming", "twitch", "esports", "stream", "console", "pc gaming"],
  "Fashion Blogger": ["fashion", "style", "beauty", "instagram", "outfit", "makeup", "apparel"],
  "Deal Hunter": ["deal", "discount", "sale", "budget", "coupon", "cheap", "value", "bargain"],
  "College Student": ["student", "college", "campus", "university", "dorm", "study"],
  "Fitness Enthusiast": ["fitness", "gym", "workout", "health", "yoga", "running", "athlete", "wellness"],
  "Eco-Conscious Millennial": ["eco", "sustainable", "green", "climate", "plant", "ethical", "organic"],
  "Small Business Owner": ["business", "entrepreneur", "sme", "shop", "owner", "smb", "main street"],
  "Political Activist": ["politic", "activism", "protest", "social justice", "advocacy", "campaign"],
  "Health Professional": ["medical", "doctor", "nurse", "clinic", "healthcare", "patient", "pharma"],
  "Rural Traditionalist": ["rural", "farm", "traditional", "country", "heritage", "small town"],
  "Food and Culture Writer": ["food", "recipe", "restaurant", "cuisine", "culture", "chef", "dining"],
  "Crypto Native": ["crypto", "web3", "nft", "defi", "blockchain", "token", "wallet"],
  "Sports Fan": ["sport", "football", "soccer", "basketball", "fan", "league", "team"],
  "DIY Maker": ["diy", "maker", "craft", "build", "handmade", "hobby", "collector", "vintage", "mechanical", "watch", "woodwork"],
  "Baby Boomer Executive": ["executive", "retire", "boomer", "luxury", "investment", "heritage", "estate", "premium", "aged 35", "aged 45", "aged 55"],
  "Suburban Parent": ["suburban", "family", "parent", "minivan", "neighborhood", "school"],
};

const PLATFORM_AFFINITY: Record<string, string[]> = {
  tiktok: ["Gen-Z Creator", "Gaming Streamer", "Fashion Blogger", "College Student"],
  instagram: ["Fashion Blogger", "Gen-Z Creator", "Eco-Conscious Millennial", "Food and Culture Writer", "Fitness Enthusiast"],
  youtube: ["Tech Early Adopter", "Gaming Streamer", "DIY Maker", "Fitness Enthusiast"],
  linkedin: ["Urban Professional", "Small Business Owner", "Tech Early Adopter", "Baby Boomer Executive"],
  twitter: ["Tech Early Adopter", "Political Activist", "Crypto Native", "Sports Fan"],
  x: ["Tech Early Adopter", "Political Activist", "Crypto Native", "Sports Fan"],
  facebook: ["Suburban Parent", "Skeptical Parent", "Baby Boomer Executive", "Rural Traditionalist"],
  reddit: ["Tech Early Adopter", "Gaming Streamer", "DIY Maker", "Crypto Native"],
  pinterest: ["Fashion Blogger", "Suburban Parent", "DIY Maker", "Food and Culture Writer"],
  twitch: ["Gaming Streamer", "Gen-Z Creator", "Tech Early Adopter"],
};

type NormalizedPersona = {
  name?: string;
  age?: number;
  archetype?: string;
  platform?: string;
  shareProb?: number;
  reaction?: string;
  audienceAffinity?: "high" | "medium" | "low";
};

export function applyClientSidePersonaBias<T extends NormalizedPersona>(
  personas: T[],
  audience: { audience?: string; platform?: string | null; topic?: string; tone?: string },
): T[] {
  const tokens = [audience.audience, audience.platform, audience.topic, audience.tone]
    .map((s) => (s ?? "").toLowerCase())
    .join(" ");
  const platformKey = (audience.platform ?? "").toLowerCase().trim();
  const platformBoosts = PLATFORM_AFFINITY[platformKey] ?? [];

  // No targeting signal → return unchanged so we don't introduce ordering
  // artefacts on unbiased runs.
  if (!tokens.trim() && platformBoosts.length === 0) return personas;

  const scored = personas.map((p) => {
    const archetype = p.archetype ?? "";
    const keywords = ARCHETYPE_KEYWORDS[archetype] ?? [];
    let kwHits = 0;
    for (const kw of keywords) {
      if (tokens.includes(kw)) kwHits += 1;
    }
    const platformBoost = platformBoosts.includes(archetype) ? 1 : 0;
    const score = kwHits + platformBoost;
    return { p, score };
  });

  const maxScore = scored.reduce((m, s) => Math.max(m, s.score), 0);
  const biased = scored.map(({ p, score }) => {
    const norm = maxScore > 0 ? score / maxScore : 0;
    // Multiplier in [0.6, 1.4] — 40% boost for a perfect-affinity persona,
    // 40% damping for a no-signal persona. Keeps within (0,1] for shareProb.
    const mult = 0.6 + 0.8 * norm;
    const baseShare = Number(p.shareProb ?? 0.4);
    const newShare = Math.min(1, Math.max(0, Math.round(baseShare * mult * 100) / 100));
    const tier: NormalizedPersona["audienceAffinity"] =
      score >= 2 ? "high" : score === 1 ? "medium" : "low";
    return { ...p, shareProb: newShare, audienceAffinity: tier, _score: score };
  });

  // Re-rank: high-affinity surfaces first (so the gallery the user sees
  // visibly shifts), then by shareProb desc as a stable tiebreaker.
  biased.sort((a, b) => {
    if (b._score !== a._score) return b._score - a._score;
    return Number(b.shareProb ?? 0) - Number(a.shareProb ?? 0);
  });

  return biased.map(({ _score: _s, ...rest }) => rest as T);
}

async function runSimulationPipeline(
  simulationId: string,
  uploadId: string,
  goal: OptimizationGoal = "virality",
): Promise<void> {
  const updateStatus = async (status: string, progress: number, currentStep: string | null) => {
    await db
      .update(simulationsTable)
      .set({ status, progress, currentStep })
      .where(eq(simulationsTable.id, simulationId));
  };

  try {
    const [sim] = await db
      .select({ userId: simulationsTable.userId })
      .from(simulationsTable)
      .where(eq(simulationsTable.id, simulationId));
    const userId = sim?.userId ?? null;

    const [up] = await db.select().from(uploadsTable).where(eq(uploadsTable.id, uploadId));

    let result: Record<string, unknown> = {};
    const inferenceMode: "gpu" = "gpu";
    const contentUrl = up?.url ?? null;

    let businessContext: string | null = null;
    let sourceMetadata: SourceMetadata | null = null;
    if (contentUrl) {
      // Run business-context scraping and source-metadata lookup in parallel —
      // they hit the same URL but extract different signals (free-text business
      // summary vs. structured oEmbed/OG title+author+thumbnail) and neither
      // should block the other.
      const [businessResult, metadataResult] = await Promise.allSettled([
        scrapeBusinessContext(contentUrl),
        fetchSourceMetadata(contentUrl),
      ]);
      if (businessResult.status === "fulfilled") {
        businessContext =
          businessResult.value.businessSummary || `Source URL: ${contentUrl}`;
      } else {
        businessContext = `Source URL: ${contentUrl}`;
      }
      if (metadataResult.status === "fulfilled") {
        sourceMetadata = metadataResult.value;
      }
    }

    const modalConfigured =
      process.env.MODAL_TOKEN_ID &&
      process.env.MODAL_TOKEN_SECRET &&
      process.env.TRIBE_ENDPOINT_URL &&
      process.env.MIROFISH_ENDPOINT_URL &&
      process.env.AUTORESEARCH_ENDPOINT_URL;

    if (!modalConfigured || !up) {
      throw new Error(
        "GPU temporarily unavailable — TRIBE v2 Modal endpoints are not configured. " +
        "Set MODAL_TOKEN_ID, MODAL_TOKEN_SECRET, TRIBE_ENDPOINT_URL, " +
        "MIROFISH_ENDPOINT_URL, and AUTORESEARCH_ENDPOINT_URL.",
      );
    }
    // Bias AutoResearch toward the user's Winning Ads Fingerprint when present.
    let fpTarget: { regionVector: Array<{ name: string; score: number }>; avgScore: number } | null = null;
    if (userId) {
      const fp = await getUserFingerprint(userId);
      if (fp && (fp.sampleCount ?? 0) > 0) {
        fpTarget = {
          regionVector: (fp.regionVector as Array<{ name: string; score: number }>) ?? [],
          avgScore: Number(fp.avgNeuralViralityScore ?? 0),
        };
      }
    }
    result = await callModalServices(up, updateStatus, fpTarget);

    // Goal-aware variant ranking
    const brainRegions = (result.brainRegions ?? []) as Array<{
      name: string;
      score: number;
      category: string;
    }>;
    const baseScore = typeof result.neuralViralityScore === "number" ? result.neuralViralityScore : 0;
    const rawVariants = (result.contentVariants ?? []) as Array<{
      rank: number;
      description: string;
      score: number;
      improvements: string[];
      scoreDelta?: number;
    }>;

    result = {
      ...result,
      inferenceMode,
      businessContext: businessContext ?? undefined,
      sourceMetadata: sourceMetadata ?? undefined,
      contentVariants: enrichAndSortVariants(rawVariants, baseScore, brainRegions, goal),
      optimizationGoal: goal,
    };

    // Per-user calibration offsets
    if (userId) {
      const [calibration] = await db
        .select()
        .from(userCalibrationTable)
        .where(eq(userCalibrationTable.userId, userId));

      if (calibration && calibration.dataPointCount > 0) {
        const scoreOffset = parseFloat(calibration.scoreOffset ?? "0");
        const ctrOffset = parseFloat(calibration.ctrOffset ?? "0");
        const shareProbOffset = parseFloat(calibration.shareProbOffset ?? "0");
        const velocityOffset = parseFloat(calibration.viralityVelocityOffset ?? "0");

        const rawScore = typeof result.neuralViralityScore === "number" ? result.neuralViralityScore : 0;
        const rawCtr = typeof result.predictedCtr === "number" ? result.predictedCtr : 0;
        const rawShareProb = typeof result.shareProbability === "number" ? result.shareProbability : 0;
        const rawVelocity = typeof result.viralityVelocity === "number" ? result.viralityVelocity : 0;

        result = {
          ...result,
          neuralViralityScore: Math.min(99, Math.max(10, Math.round(rawScore - scoreOffset))),
          predictedCtr: Math.round(Math.max(0, rawCtr - ctrOffset) * 10) / 10,
          shareProbability:
            Math.round(Math.min(1, Math.max(0, rawShareProb - shareProbOffset)) * 100) / 100,
          viralityVelocity: Math.round(Math.max(0, rawVelocity - velocityOffset) * 100) / 100,
          calibration: {
            dataPointCount: calibration.dataPointCount,
            scoreOffset,
            ctrOffset,
            shareProbOffset,
            velocityOffset,
          },
        };
      }

      // Fingerprint similarity (vs the user's marked winners)
      const sim = await computeFingerprintSimilarity(userId, brainRegions);
      if (sim != null) {
        result = { ...result, fingerprintSimilarity: sim };
      }
    }

    await db
      .update(simulationsTable)
      .set({ status: "completed", progress: 100, result, currentStep: null })
      .where(eq(simulationsTable.id, simulationId));

    await db.insert(simulationResultsTable).values({ simulationId, inferenceMode, result });

    console.log(`[NeuralViral] Simulation ${simulationId} completed | mode=${inferenceMode}`);
  } catch (err) {
    console.error("Pipeline error:", err);
    const message = err instanceof Error ? err.message : "Unknown pipeline error";
    const failureReason = classifyFailureReason(err);
    await db
      .update(simulationsTable)
      .set({
        status: "failed",
        errorMessage: message,
        failureReason,
        currentStep: null,
      })
      .where(eq(simulationsTable.id, simulationId));
  }
}

// ─── Modal pipeline ──────────────────────────────────────────────────────────

interface UploadRecord {
  filePath?: string | null;
  url?: string | null;
  contentType: string;
}

const MAX_MEDIA_BYTES = SOCIAL_VIDEO_MAX_BYTES;

async function streamUrlToBase64(
  url: string,
  maxBytes: number,
  timeoutMs: number,
  headers?: Record<string, string>,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal, headers });
    if (!resp.ok || !resp.body) {
      throw new Error(`Upstream returned HTTP ${resp.status}.`);
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const reader = resp.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        throw new Error(
          `Video exceeds the ${Math.round(maxBytes / (1024 * 1024))}MB cap — please trim or use a shorter clip.`,
        );
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString("base64");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Thumbnail descriptor persisted on the simulation result and read by the
 * Result page. Stores only a public URL (served via /api/storage/public-objects)
 * so result rows stay small — the JPEG bytes themselves live in object storage
 * with long-lived browser/CDN cache headers.
 */
interface SocialVideoFramePersisted {
  t: number;
  url: string;
}

interface PrefetchedMedia {
  base64: string | null;
  /** Public URLs of thumbnails extracted from a social video URL — null otherwise. */
  socialVideoFrames: SocialVideoFramePersisted[] | null;
  /** Public URL of the original audio track (AAC/m4a) — null if no audio. */
  originalAudioUrl: string | null;
}

// Singleton — wraps the GCS client with our public/private bucket helpers.
const objectStorageService = new ObjectStorageService();

/**
 * Best-effort: identify the social platform a URL points to so MiroFish can
 * weight personas toward that platform's typical viewer mix. Returns null
 * for non-social or non-URL inputs.
 */
function inferSocialPlatform(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^(m|www|mobile|web)\./, "");
    if (/(^|\.)tiktok\.com$/.test(host)) return "TikTok";
    if (/(^|\.)instagram\.com$/.test(host)) return "Instagram";
    if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) return "YouTube";
    if (/(^|\.)(facebook\.com|fb\.watch)$/.test(host)) return "Facebook";
    if (/(^|\.)(twitter\.com|x\.com)$/.test(host)) return "X";
    if (/(^|\.)vimeo\.com$/.test(host)) return "Vimeo";
    if (/(^|\.)linkedin\.com$/.test(host)) return "LinkedIn";
    return null;
  } catch {
    return null;
  }
}

/**
 * Upload extracted JPEG frames to the public bucket and return descriptors
 * containing only the public URL (not the bytes). Persisting the URLs keeps
 * simulation result rows small (~bytes per frame instead of ~30KB base64),
 * and lets the browser/CDN cache the thumbnails on subsequent loads.
 *
 * Throws if any individual upload fails — the caller already swallows errors
 * to keep frame-strip extraction best-effort.
 */
async function uploadFramesToPublicStorage(
  frames: VideoFrameThumbnail[],
): Promise<SocialVideoFramePersisted[]> {
  const batchId = randomUUID();
  return Promise.all(
    frames.map(async (f, i) => {
      const url = await objectStorageService.uploadPublicAsset({
        bytes: f.jpeg,
        contentType: "image/jpeg",
        subpath: `social-frames/${batchId}/${i}.jpg`,
      });
      return { t: f.t, url };
    }),
  );
}

/**
 * Best-effort: extract + persist the original audio track for a video buffer
 * so the Result page's frame strip can play synchronized audio. Returns null
 * if the source has no audio stream or any step (extract / upload) fails.
 */
async function extractAndUploadAudio(bytes: Buffer): Promise<string | null> {
  try {
    const audio = await extractAudioTrack(bytes);
    if (!audio) return null;
    return await objectStorageService.uploadPublicAsset({
      bytes: audio.aac,
      contentType: "audio/mp4",
      subpath: `social-audio/${randomUUID()}.m4a`,
    });
  } catch (err) {
    console.error("[NeuralViral] audio extraction/upload failed:", err);
    return null;
  }
}

async function prefetchUrlAsBase64(
  url: string | null,
  contentType: string,
): Promise<PrefetchedMedia> {
  if (!url) return { base64: null, socialVideoFrames: null, originalAudioUrl: null };

  if (contentType === "text") {
    try {
      const { scrapeBusinessContext: scrape } = await import("../lib/urlScraper");
      const ctx = await scrape(url);
      const text = ctx.businessSummary || ctx.bodyTextSnippet || url;
      return {
        base64: Buffer.from(text, "utf8").toString("base64"),
        socialVideoFrames: null,
        originalAudioUrl: null,
      };
    } catch {
      return { base64: null, socialVideoFrames: null, originalAudioUrl: null };
    }
  }

  // Video links from social platforms aren't direct media — resolve them via
  // yt-dlp first. Failures here MUST throw so the simulation surfaces a clear
  // error to the UI instead of silently falling back to page scraping.
  if (contentType === "video" && isSupportedSocialVideoUrl(url)) {
    // Short-lived cache: if a user re-runs a review on the same link within
    // the TTL, reuse the previously fetched bytes (and frames) instead of
    // shelling out to yt-dlp + redownloading up to 100MB.
    const cached = getCachedVideo(url);
    if (cached) {
      return {
        base64: cached.base64,
        socialVideoFrames: cached.frames,
        originalAudioUrl: cached.audioUrl,
      };
    }

    const resolved = await resolveSocialVideoUrl(url);
    let bytes: Buffer;
    if (resolved.kind === "directUrl") {
      // Stream from the SSRF-validated direct CDN URL with the standard cap.
      // Forward yt-dlp's per-format headers (User-Agent, Referer, Cookie, ...)
      // — TikTok / FB / IG / Vimeo CDNs reject the request without them.
      try {
        bytes = await streamUrlToBuffer(
          resolved.mediaUrl,
          MAX_MEDIA_BYTES,
          60_000,
          resolved.httpHeaders,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("100MB")) throw err;
        // If the CDN still rejects us with auth/access errors (401/403/451),
        // transparently fall back to yt-dlp's full download path. yt-dlp can
        // negotiate the request itself (cookies, signed URLs, etc.) and will
        // honor the same 100MB cap via --max-filesize.
        const isAuthFailure = /HTTP (401|403|451)/.test(msg);
        if (isAuthFailure || /Upstream returned HTTP 4\d\d/.test(msg)) {
          try {
            const fallback = await downloadViaYtDlp(resolved.sourceUrl);
            if (fallback.kind !== "buffered") {
              throw new Error("yt-dlp fallback returned an unexpected result.");
            }
            bytes = fallback.bytes;
          } catch (fallbackErr) {
            const fmsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
            if (fmsg.includes("100MB")) throw fallbackErr;
            throw new Error(
              `Couldn't fetch this video — make sure the link is public and under 100MB. (${fmsg})`,
            );
          }
        } else {
          throw new Error(
            `Couldn't fetch this video — make sure the link is public and under 100MB. (${msg})`,
          );
        }
      }
    } else {
      // Adaptive fallback: bytes were already downloaded+merged into memory.
      bytes = resolved.bytes;
    }
    const base64 = bytes.toString("base64");
    // Best-effort thumbnail strip + audio extraction in parallel. Failures
    // inside either resolve to null so a missing strip / audio never breaks
    // the simulation.
    let persistedFrames: SocialVideoFramePersisted[] | null = null;
    let originalAudioUrl: string | null = null;
    const [framesResult, audioResult] = await Promise.allSettled([
      extractFrameThumbnails(bytes, { count: 10, durationHintSec: resolved.durationSec }),
      extractAndUploadAudio(bytes),
    ]);
    if (framesResult.status === "fulfilled" && framesResult.value.length > 0) {
      try {
        persistedFrames = await uploadFramesToPublicStorage(framesResult.value);
      } catch (err) {
        console.error("[NeuralViral] frame upload failed:", err);
      }
    } else if (framesResult.status === "rejected") {
      console.error("[NeuralViral] frame extraction failed:", framesResult.reason);
    }
    if (audioResult.status === "fulfilled") {
      originalAudioUrl = audioResult.value;
    }
    setCachedVideo(url, base64, persistedFrames, originalAudioUrl);
    return { base64, socialVideoFrames: persistedFrames, originalAudioUrl };
  }

  // Direct media URL (image, audio, or non-social video host) — stream as before.
  // For direct video URLs we also extract a frame strip so the Result page can
  // render the same scrubbable filmstrip companion as social-link reviews.
  try {
    if (contentType === "video") {
      const bytes = await streamUrlToBuffer(url, MAX_MEDIA_BYTES, 30_000);
      let persistedFrames: SocialVideoFramePersisted[] | null = null;
      let originalAudioUrl: string | null = null;
      const [framesResult, audioResult] = await Promise.allSettled([
        extractFrameThumbnails(bytes, { count: 10 }),
        extractAndUploadAudio(bytes),
      ]);
      if (framesResult.status === "fulfilled" && framesResult.value.length > 0) {
        try {
          persistedFrames = await uploadFramesToPublicStorage(framesResult.value);
        } catch (err) {
          console.error("[NeuralViral] frame upload failed:", err);
        }
      }
      if (audioResult.status === "fulfilled") originalAudioUrl = audioResult.value;
      return {
        base64: bytes.toString("base64"),
        socialVideoFrames: persistedFrames,
        originalAudioUrl,
      };
    }
    return {
      base64: await streamUrlToBase64(url, MAX_MEDIA_BYTES, 30_000),
      socialVideoFrames: null,
      originalAudioUrl: null,
    };
  } catch (err) {
    if (contentType === "video") {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Couldn't fetch this video — make sure the link is public and under 100MB. (${msg})`,
      );
    }
    return { base64: null, socialVideoFrames: null, originalAudioUrl: null };
  }
}

async function streamUrlToBuffer(
  url: string,
  maxBytes: number,
  timeoutMs: number,
  headers?: Record<string, string>,
): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal, headers });
    if (!resp.ok || !resp.body) {
      throw new Error(`Upstream returned HTTP ${resp.status}.`);
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const reader = resp.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        throw new Error(
          `Video exceeds the ${Math.round(maxBytes / (1024 * 1024))}MB cap — please trim or use a shorter clip.`,
        );
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } finally {
    clearTimeout(timer);
  }
}

async function callModalServices(
  up: UploadRecord,
  onStatus?: (status: string, progress: number, step: string) => Promise<void>,
  fingerprintTarget?: { regionVector: Array<{ name: string; score: number }>; avgScore: number } | null,
): Promise<Record<string, unknown>> {
  const axios = (await import("axios")).default;

  const tribeEndpoint = process.env.TRIBE_ENDPOINT_URL!;
  const mirofishEndpoint = process.env.MIROFISH_ENDPOINT_URL!;
  const autoresearchEndpoint = process.env.AUTORESEARCH_ENDPOINT_URL!;

  const headers = {
    Authorization: `Token ${process.env.MODAL_TOKEN_ID}:${process.env.MODAL_TOKEN_SECRET}`,
    "Content-Type": "application/json",
  };

  let file_b64: string | null;
  let socialVideoFrames: SocialVideoFramePersisted[] | null = null;
  let originalAudioUrl: string | null = null;
  if (up.filePath) {
    // Read once as a Buffer so video uploads can also produce a frame strip
    // + companion audio track (same UX as social links and direct video URLs).
    const buf = await readStorageObjectAsBuffer(up.filePath);
    file_b64 = buf ? buf.toString("base64") : null;
    if (buf && up.contentType === "video") {
      const [framesResult, audioResult] = await Promise.allSettled([
        extractFrameThumbnails(buf, { count: 10 }),
        extractAndUploadAudio(buf),
      ]);
      if (framesResult.status === "fulfilled" && framesResult.value.length > 0) {
        try {
          socialVideoFrames = await uploadFramesToPublicStorage(framesResult.value);
        } catch (err) {
          console.error("[NeuralViral] frame upload failed:", err);
        }
      } else if (framesResult.status === "rejected") {
        console.error("[NeuralViral] frame extraction failed:", framesResult.reason);
      }
      if (audioResult.status === "fulfilled") originalAudioUrl = audioResult.value;
    }
  } else {
    const prefetched = await prefetchUrlAsBase64(up.url ?? null, up.contentType);
    file_b64 = prefetched.base64;
    socialVideoFrames = prefetched.socialVideoFrames;
    originalAudioUrl = prefetched.originalAudioUrl;
  }

  const payload = { file_b64, url: null, content_type: up.contentType };

  // Structured per-call observability — emitted as one JSON line per Modal hop
  // so production log scrapers can compute latency/error budgets per service.
  type ModalCallMetric = {
    event: "modal_call";
    service: "tribe" | "mirofish" | "autoresearch";
    status: "ok" | "error";
    latency_ms: number;
    http_status?: number;
    model_version?: string;
    gpu_seconds?: number;
    cost_usd?: number;
    error?: string;
  };
  const metrics: ModalCallMetric[] = [];
  function logMetric(m: ModalCallMetric) {
    metrics.push(m);
    console.log(JSON.stringify(m));
  }

  async function callModalStage<T extends Record<string, unknown>>(
    service: "tribe" | "mirofish" | "autoresearch",
    endpoint: string,
    body: unknown,
    timeoutMs: number,
  ): Promise<T> {
    const start = Date.now();
    try {
      const r = await axios.post(endpoint, body, { headers, timeout: timeoutMs });
      const data = r.data as T;
      logMetric({
        event: "modal_call",
        service,
        status: "ok",
        latency_ms: Date.now() - start,
        http_status: r.status,
        model_version: typeof (data as { model_version?: unknown }).model_version === "string"
          ? (data as { model_version?: string }).model_version
          : undefined,
        gpu_seconds: typeof (data as { gpu_seconds?: unknown }).gpu_seconds === "number"
          ? (data as { gpu_seconds?: number }).gpu_seconds
          : undefined,
        cost_usd: typeof (data as { cost_usd?: unknown }).cost_usd === "number"
          ? (data as { cost_usd?: number }).cost_usd
          : undefined,
      });
      return data;
    } catch (err: unknown) {
      const axErr = err as { response?: { status?: number } };
      const httpStatus = axErr?.response?.status;
      const msg = err instanceof Error ? err.message : String(err);
      logMetric({
        event: "modal_call",
        service,
        status: "error",
        latency_ms: Date.now() - start,
        http_status: httpStatus,
        error: msg,
      });
      throw new Error(
        `GPU temporarily unavailable — ${service} (Modal) failed${httpStatus ? ` [HTTP ${httpStatus}]` : ""}: ${msg}`,
      );
    }
  }

  // Stage 1 — TRIBE v2
  await onStatus?.("running_tribe", 20, "TRIBE v2: Encoding cortical surface via Modal GPU…");
  const tribeData = await callModalStage<Record<string, unknown>>("tribe", tribeEndpoint, payload, 600_000);

  // Stage 2 — MiroFish
  await onStatus?.("running_mirofish", 55, "MiroFish: Running GPU-accelerated multi-agent swarm simulation…");
  // Bias the 20-persona swarm toward this video's inferred audience instead of
  // a generic cross-section. Pull whatever signal TRIBE returned (topic /
  // platform / target_audience / tone) and forward it to MiroFish so the
  // sampled personas reflect the people most likely to actually see the post.
  const tribeSummary =
    (tribeData.content_summary as Record<string, unknown> | undefined) ??
    (tribeData as Record<string, unknown>);
  const inferredPlatform =
    (tribeSummary?.platform as string | undefined) ??
    inferSocialPlatform(up.url ?? null);
  const inferredTopic = (tribeSummary?.topic as string | undefined) ?? "";
  const inferredAudience =
    (tribeSummary?.target_audience as string | undefined) ??
    (tribeSummary?.audience as string | undefined) ??
    "";
  const inferredTone = (tribeSummary?.tone as string | undefined) ?? "";
  const audienceParts = [inferredAudience, inferredPlatform ? `${inferredPlatform} viewers` : "", inferredTopic, inferredTone]
    .map((s) => (s ?? "").trim())
    .filter(Boolean);
  const mirofishPayload = {
    ...payload,
    tribe_score: Number(tribeData.score ?? tribeData.neural_virality_score ?? 70),
    content_description: `${up.contentType} advertisement${inferredTopic ? ` about ${inferredTopic}` : ""}`,
    target_audience: audienceParts.length > 0 ? audienceParts.join(" · ") : null,
    target_platform: inferredPlatform ?? null,
    content_topic: inferredTopic || null,
    content_tone: inferredTone || null,
    bias_personas_to_audience: true,
  };
  const mirofishData = await callModalStage<Record<string, unknown>>("mirofish", mirofishEndpoint, mirofishPayload, 240_000);

  // Stage 3 — AutoResearch
  await onStatus?.("running_autoresearch", 80, "AutoResearch: Running GPU optimization experiment loop…");
  const swarmReactions = (mirofishData as { swarm_personas?: unknown[] }).swarm_personas ?? [];
  const autoPayload = {
    content_type: up.contentType,
    neural_score: Number(tribeData.score ?? tribeData.neural_virality_score ?? 70),
    virality_velocity: Number((mirofishData as { virality_velocity?: number }).virality_velocity ?? 0.5),
    share_probability: Number((mirofishData as { share_probability?: number }).share_probability ?? 0.4),
    swarm_reactions: swarmReactions,
    num_variants: 2,
    // Winning Ads Fingerprint target — when present, AutoResearch biases
    // generated variants toward this user's historical winning brain-region
    // pattern instead of generic high-NVS optimization.
    fingerprint_target: fingerprintTarget
      ? {
          region_vector: fingerprintTarget.regionVector,
          target_neural_score: fingerprintTarget.avgScore,
        }
      : null,
  };
  const autoData = await callModalStage<Record<string, unknown>>("autoresearch", autoresearchEndpoint, autoPayload, 240_000);

  // Persona normalisation (MiroFish format → frontend schema)
  type RawSwarmPersona = {
    persona?: string;
    platform?: string;
    share_probability?: number;
    sentiment?: string;
    name?: string;
    age?: number;
    archetype?: string;
    shareProb?: number;
    reaction?: string;
  };
  const rawPersonas: RawSwarmPersona[] = (mirofishData as { swarm_personas?: RawSwarmPersona[] }).swarm_personas ?? [];
  const sentimentReactions: Record<string, string[]> = {
    positive: ["This is exactly what I needed!", "Sharing this immediately.", "Genuinely impressed."],
    neutral: ["Interesting concept.", "Not bad.", "Has potential."],
    negative: ["Doesn't resonate.", "Skipping.", "Feels generic."],
  };
  const ARCHETYPE_AGES: Record<string, number> = {
    "Tech Early Adopter": 28, "Gen-Z Creator": 21, "Urban Professional": 34,
    "Skeptical Parent": 42, "Gaming Streamer": 25, "Fashion Blogger": 27,
  };
  function pickRandom<T>(arr: T[], seed: number): T {
    return arr[Math.abs(seed) % arr.length];
  }
  const normalizedPersonas = rawPersonas.map((p, i) => {
    if (p.name && p.shareProb !== undefined) {
      return { ...p, archetype: p.archetype ?? p.persona ?? "Social User" };
    }
    const sentiment = p.sentiment ?? "neutral";
    const reactionPool = sentimentReactions[sentiment] ?? sentimentReactions.neutral;
    const archetype = p.persona ?? "Social User";
    return {
      name: `Agent-${String(i + 1).padStart(3, "0")}`,
      age: ARCHETYPE_AGES[archetype] ?? 30,
      archetype,
      platform: p.platform,
      shareProb: Number(p.share_probability ?? 0.4),
      reaction: pickRandom(reactionPool, i * 7 + 3),
    };
  });
  // Client-side persona-bias fallback. Verified against the live MiroFish
  // endpoint on 2026-04-19 (see .local/mirofish-bias-verification.json):
  // bias_personas_to_audience + target_* fields don't change MiroFish's
  // archetype catalogue (still 1-of-each across 20 fixed archetypes), only
  // jitters platforms/sentiments. So when the upstream caller has expressed
  // an audience, we re-rank surfaced personas and reweight shareProb so the
  // averages and the order the user sees actually reflect that audience.
  const swarmPersonas = applyClientSidePersonaBias(normalizedPersonas, {
    audience: inferredAudience,
    platform: inferredPlatform,
    topic: inferredTopic,
    tone: inferredTone,
  });
  const avgShareProb =
    swarmPersonas.reduce((s, p) => s + Number((p as { shareProb: number }).shareProb ?? 0.4), 0) /
    Math.max(swarmPersonas.length, 1);

  const corticalVertices = (tribeData.cortical_vertices ?? null) as number[] | null;

  return {
    neuralViralityScore: Number(tribeData.score ?? tribeData.neural_virality_score ?? 60),
    predictedCtr: Number((autoData as { predicted_ctr?: number }).predicted_ctr ?? tribeData.predicted_ctr ?? 3.0),
    predictedShareVelocity: Number((mirofishData as { virality_velocity?: number }).virality_velocity ?? 1.0),
    shareProbability: Math.round(avgShareProb * 100) / 100,
    viralityVelocity: Number((mirofishData as { virality_velocity?: number }).virality_velocity ?? 1.0),
    sentimentScore: Number((mirofishData as { sentiment_score?: number }).sentiment_score ?? 0.65),
    brainRegions: tribeData.brain_regions ?? [],
    corticalVertices,
    numVertices: Number(tribeData.num_vertices ?? (corticalVertices?.length ?? 0)),
    // Per-second cortical activation curve (TRIBE v2). Optional — when
    // present, the Result page renders a time-synced cortex animation.
    // Shape: { duration_s: number, regions: { [name]: number[] } }.
    activationCurve: (tribeData.activation_curve ?? null) as
      | { duration_s: number; regions: Record<string, number[]> }
      | null,
    // Per-modality cortical activation (TRIBE v2 — text/audio/video channels).
    // Optional sibling of `activationCurve`; when present, the brain map
    // blends the three channels into per-region RGB colors instead of a
    // single hot colormap. Modal must emit `activation_curve_by_modality`
    // with shape { duration_s, regions: { [name]: { text?, audio?, video? } } }.
    activationCurveByModality: (tribeData.activation_curve_by_modality ?? null) as
      | {
          duration_s: number;
          regions: Record<
            string,
            { text?: number[]; audio?: number[]; video?: number[] }
          >;
        }
      | null,
    swarmPersonas,
    cascadeTimeline: (mirofishData as { cascade_timeline?: unknown[] }).cascade_timeline ?? [],
    // Cap at 2 variants — the Result page renders these in a 2-column grid and
    // the AutoResearch endpoint may still return 3 from older deployments.
    contentVariants: ((autoData as { content_variants?: unknown[] }).content_variants ?? []).slice(0, 2),
    // Evenly-spaced JPEG thumbnails extracted from a social-platform video link
    // (TikTok / IG / YouTube / etc). Null for uploaded files and other media —
    // those play directly in a <video> element so no companion strip is needed.
    socialVideoFrames,
    // Public URL of the original audio track, persisted alongside the frame
    // strip so the Result page can play synchronized audio while scrubbing.
    // Null when the source has no audio stream or extraction failed.
    originalAudioUrl,
    tribeRawOutput: tribeData,
    miroFishRawOutput: mirofishData,
  };
}
