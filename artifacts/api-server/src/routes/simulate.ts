import { Router, type Request, type Response } from "express";
import { db, simulationsTable, uploadsTable, usersTable, simulationResultsTable, usageEventsTable, userCalibrationTable } from "@workspace/db";
import { eq, desc, inArray } from "drizzle-orm";
import multer from "multer";
import path from "path";
import fs from "fs";
import { validatePublicUrl } from "../lib/urlValidator";
import {
  generateAIViralityAnalysis,
  runTribeStage,
  runMiroFishStage,
  runAutoResearchStage,
  runContentSummaryStage,
  deterministicContentSummaryFallback,
  fetchUrlMetadata,
  analyzeContentWithVision,
  type TribeOutput,
  type MiroFishOutput,
  type ContentSummary,
} from "../lib/ai-virality-analysis";

export const simulateRouter = Router();

// Simple in-memory TTL cache for usage quota DB lookups (30s TTL per user)
interface CacheEntry<T> { value: T; expiresAt: number; }
function makeCache<T>(ttlMs: number) {
  const store = new Map<string, CacheEntry<T>>();
  return {
    get(key: string): T | undefined {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (Date.now() > entry.expiresAt) { store.delete(key); return undefined; }
      return entry.value;
    },
    set(key: string, value: T): void {
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
    },
    delete(key: string): void { store.delete(key); },
  };
}
const usageCache = makeCache<object>(30_000);

// Multer setup — store in /tmp/uploads
const uploadDir = "/tmp/neural-virality-uploads";
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
  fileFilter: (_req, file, cb) => {
    // Support video, image, audio, and text content types for TRIBE v2 ingestion
    const allowed = /\.(mp4|mov|avi|webm|jpg|jpeg|png|gif|webp|mp3|wav|ogg|m4a|flac|txt|md|csv|json)$/i;
    if (allowed.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error("Allowed formats: video (mp4/mov/avi/webm), image (jpg/png/gif/webp), audio (mp3/wav/ogg/m4a), text (txt/md/csv/json)"));
    }
  },
});

// Upload endpoint — requires authentication to prevent resource abuse
simulateRouter.post(
  "/upload",
  upload.single("file"),
  async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Login required to upload content" });
      return;
    }

    try {
      const rawContentType = (req.body.contentType as string) || "image";
      const validContentTypes = ["image", "video", "audio", "text"] as const;
      type ContentTypeEnum = typeof validContentTypes[number];
      if (!(validContentTypes as readonly string[]).includes(rawContentType)) {
        res.status(400).json({
          error: `Invalid contentType "${rawContentType}". Must be one of: ${validContentTypes.join(", ")}.`,
        });
        return;
      }
      const contentType = rawContentType as ContentTypeEnum;
      const rawUrl = req.body.url as string | undefined;

      // SSRF protection: validate URL with DNS resolution to block CNAME tricks
      let safeUrl: string | null = null;
      if (rawUrl) {
        try {
          safeUrl = await validatePublicUrl(rawUrl);
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : "Invalid URL.",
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
          filePath: req.file?.path ?? null,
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
  },
);

// Usage check
async function checkAndIncrementUsage(userId: string): Promise<{ allowed: boolean; reason?: string }> {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId));

  if (!user) return { allowed: false, reason: "User not found" };

  // Reset usage if new month
  const resetDate = user.usageResetDate ?? new Date(0);
  const now = new Date();
  let currentUsed = user.simulationsUsedThisMonth ?? 0;

  if (
    resetDate.getMonth() !== now.getMonth() ||
    resetDate.getFullYear() !== now.getFullYear()
  ) {
    await db
      .update(usersTable)
      .set({ simulationsUsedThisMonth: 1, usageResetDate: now })
      .where(eq(usersTable.id, userId));
    return { allowed: true };
  }

  if (user.tier === "pro") {
    await db
      .update(usersTable)
      .set({ simulationsUsedThisMonth: currentUsed + 1 })
      .where(eq(usersTable.id, userId));
    return { allowed: true };
  }

  // No limit enforced for free users — always allowed.
  await db
    .update(usersTable)
    .set({ simulationsUsedThisMonth: currentUsed + 1 })
    .where(eq(usersTable.id, userId));

  return { allowed: true };
}

// Serve uploaded file content (auth-gated, owner-only)
simulateRouter.get("/uploads/:uploadId/file", async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Login required" });
      return;
    }

    const [upload] = await db
      .select()
      .from(uploadsTable)
      .where(eq(uploadsTable.id, req.params.uploadId));

    if (!upload || !upload.filePath) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    // Ownership check
    if (upload.userId !== req.user?.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    if (!fs.existsSync(upload.filePath)) {
      res.status(410).json({ error: "File no longer available" });
      return;
    }

    // Derive a proper MIME type from the file extension
    const ext = upload.filename ? path.extname(upload.filename).toLowerCase() : "";
    const extMimeMap: Record<string, string> = {
      ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
      ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp",
      ".mp4": "video/mp4", ".mov": "video/quicktime", ".avi": "video/x-msvideo",
      ".webm": "video/webm", ".mkv": "video/x-matroska",
      ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg",
    };
    const mimeType = extMimeMap[ext] ?? (
      upload.contentType === "video" ? "video/mp4" :
      upload.contentType === "image" ? "image/jpeg" :
      upload.contentType === "audio" ? "audio/mpeg" :
      "application/octet-stream"
    );
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${upload.filename || "content"}"`);
    res.setHeader("Cache-Control", "private, max-age=3600");
    const stream = fs.createReadStream(upload.filePath);
    stream.pipe(res);
  } catch (err) {
    console.error("Serve upload file error:", err);
    res.status(500).json({ error: "Failed to serve file" });
  }
});

// Start simulation
simulateRouter.post("/simulate", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      uploadId?: string;
      isDemo?: boolean;
      demo?: boolean;
      goal?: "virality" | "ctr" | "recall";
      userDescription?: string;
    };
    const uploadId = body.uploadId ?? "";

    // Server enforces demo mode: only allowed when NO real uploadId is provided.
    // Ignore client-supplied isDemo flag when a real upload exists — always require auth+quota.
    const isDemo = !uploadId;

    // Require auth for any real simulation (has an uploadId)
    if (!isDemo && !req.isAuthenticated()) {
      res.status(401).json({ error: "Login required to run simulations" });
      return;
    }

    // Verify upload ownership BEFORE consuming quota (prevent IDOR + quota drain on bad uploads)
    if (uploadId) {
      const [upload] = await db
        .select({ userId: uploadsTable.userId })
        .from(uploadsTable)
        .where(eq(uploadsTable.id, uploadId));
      if (!upload) {
        res.status(404).json({ error: "Upload not found" });
        return;
      }
      if (upload.userId !== req.user!.id) {
        res.status(403).json({ error: "You do not own this upload" });
        return;
      }
    }

    // Increment quota only after ownership is confirmed
    if (!isDemo) {
      const usage = await checkAndIncrementUsage(req.user!.id);
      if (!usage.allowed) {
        res.status(402).json({
          error: usage.reason ?? "Monthly limit reached",
          code: "LIMIT_REACHED",
        });
        return;
      }
      // Invalidate usage cache so next /usage call reflects the incremented counter
      usageCache.delete(`usage:${req.user!.id}`);
    }

    // For demo mode with no uploadId, create a placeholder demo upload
    let resolvedUploadId = uploadId;
    if (!resolvedUploadId) {
      const [demoUpload] = await db
        .insert(uploadsTable)
        .values({
          userId: req.user?.id ?? null,
          contentType: "demo",
          filename: "demo-ad.mp4",
          filePath: null,
          url: null,
        })
        .returning();
      resolvedUploadId = demoUpload.id;
    }

    // Create simulation record
    const [simulation] = await db
      .insert(simulationsTable)
      .values({
        userId: req.user?.id ?? null,
        uploadId: resolvedUploadId,
        status: "pending",
        progress: 0,
        isDemo: isDemo ? "true" : "false",
      })
      .returning();

    if (!isDemo && req.user?.id) {
      await db.insert(usageEventsTable).values({
        userId: req.user.id,
        simulationId: simulation.id,
        eventType: "simulation_started",
      });
    }

    const goal = (["virality", "ctr", "recall"].includes(body.goal ?? "")) ? (body.goal as OptimizationGoal) : "virality";
    const userDescription = typeof body.userDescription === "string" && body.userDescription.trim()
      ? body.userDescription.trim()
      : undefined;
    runSimulationPipeline(simulation.id, resolvedUploadId, goal, userDescription).catch((err) => {
      console.error(`Simulation ${simulation.id} pipeline error:`, err);
    });

    res.json({ simulationId: simulation.id, status: "pending" });
  } catch (err) {
    console.error("Simulate error:", err);
    res.status(500).json({ error: "Failed to start simulation" });
  }
});


// Get simulation details — IDOR protection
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

    // Ownership check
    const isDemo = sim.isDemo === "true";
    if (!isDemo && sim.userId !== (req.user?.id ?? null)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const [upload] = await db
      .select()
      .from(uploadsTable)
      .where(eq(uploadsTable.id, sim.uploadId));

    // Include uploadId so the client can build an upload file URL for media with a filePath
    const hasUploadedFile = !!(upload?.filePath && upload.filePath.length > 0);
    res.json({
      id: sim.id,
      status: sim.status,
      createdAt: sim.createdAt,
      contentType: upload?.contentType ?? "unknown",
      filename: upload?.filename ?? null,
      url: upload?.url ?? null,
      uploadId: hasUploadedFile ? sim.uploadId : null,
      shareToken: sim.shareToken ?? null,
      result: sim.result ?? null,
    });
  } catch (err) {
    console.error("Get simulation error:", err);
    res.status(500).json({ error: "Failed to get simulation" });
  }
});

// List user simulations
simulateRouter.get("/simulations", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.json({ simulations: [] });
    return;
  }

  try {
    const sims = await db
      .select()
      .from(simulationsTable)
      .where(eq(simulationsTable.userId, req.user.id))
      .orderBy(desc(simulationsTable.createdAt))
      .limit(20);

    // Fetch all uploads for these simulations in one query
    const uploadIds = [...new Set(sims.map((s) => s.uploadId))];
    const uploads =
      uploadIds.length > 0
        ? await db
            .select()
            .from(uploadsTable)
            .where(inArray(uploadsTable.id, uploadIds))
        : [];

    const uploadMap = new Map(uploads.map((u) => [u.id, u]));

    res.json({
      simulations: sims.map((sim) => {
        const upload = uploadMap.get(sim.uploadId);
        return {
          id: sim.id,
          status: sim.status,
          createdAt: sim.createdAt,
          contentType: upload?.contentType ?? "unknown",
          filename: upload?.filename ?? null,
          url: upload?.url ?? null,
          result: sim.result ?? null,
        };
      }),
    });
  } catch (err) {
    console.error("List simulations error:", err);
    res.status(500).json({ error: "Failed to list simulations" });
  }
});

// Usage endpoint
simulateRouter.get("/usage", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.json({
      used: 0,
      limit: null,
      tier: "free",
      resetDate: new Date(
        new Date().getFullYear(),
        new Date().getMonth() + 1,
        1,
      ).toISOString(),
    });
    return;
  }

  try {
    const cacheKey = `usage:${req.user.id}`;
    const cached = usageCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.user.id));

    const tier = (user?.tier ?? "free") as "free" | "pro";
    const used = user?.simulationsUsedThisMonth ?? 0;
    // No enforced limit for any tier — return null limit.
    const limit: number | null = null;

    const now = new Date();
    const resetDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const result = { used, limit, tier, resetDate: resetDate.toISOString() };
    usageCache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    console.error("Usage error:", err);
    res.status(500).json({ error: "Failed to get usage" });
  }
});

// ─── Shared result enrichment ────────────────────────────────────────────────
// The goal parameter lets the sort prioritize virality (NVS delta), CTR impact, or recall impact.
// Brain-region weighting: CTR favors reward+attention regions; recall favors memory+emotional.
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

type OptimizationGoal = "virality" | "ctr" | "recall";

function enrichAndSortVariants(
  variants: Array<{ rank: number; description: string; score: number; improvements: string[]; scoreDelta?: number }>,
  baseScore: number,
  brainRegions: Array<{ name: string; score: number; category: string }> = [],
  goal: OptimizationGoal = "virality",
): Array<{ rank: number; description: string; score: number; improvements: string[]; scoreDelta: number }> {
  // Identify the lowest-scoring regions by goal category
  const lowRegionsByGoal = brainRegions
    .filter((r) => r.score < 60)
    .sort((a, b) => a.score - b.score)
    .map((r) => r.name.toLowerCase());

  const enriched = variants.map((v) => {
    const rawDelta = Math.round(Math.max(0, v.score - baseScore));
    let goalWeight = 1.0;

    if (goal === "ctr") {
      // Check if this variant's description/improvements mention CTR-relevant regions
      const text = (v.description + " " + v.improvements.join(" ")).toLowerCase();
      const mentionsCtrRegion = Object.keys(REGION_CTR_WEIGHTS).some(
        (r) => text.includes(r.toLowerCase()),
      );
      goalWeight = mentionsCtrRegion ? 1.3 : 1.0;
      // Bonus if targeting low-scoring CTR regions
      const targetsLow = lowRegionsByGoal.some((r) =>
        Object.keys(REGION_CTR_WEIGHTS).map((k) => k.toLowerCase()).includes(r) && text.includes(r),
      );
      if (targetsLow) goalWeight += 0.2;
    } else if (goal === "recall") {
      const text = (v.description + " " + v.improvements.join(" ")).toLowerCase();
      const mentionsRecallRegion = Object.keys(REGION_RECALL_WEIGHTS).some(
        (r) => text.includes(r.toLowerCase()),
      );
      goalWeight = mentionsRecallRegion ? 1.3 : 1.0;
      const targetsLow = lowRegionsByGoal.some((r) =>
        Object.keys(REGION_RECALL_WEIGHTS).map((k) => k.toLowerCase()).includes(r) && text.includes(r),
      );
      if (targetsLow) goalWeight += 0.2;
    }

    return { ...v, scoreDelta: rawDelta, _sortKey: rawDelta * goalWeight };
  });

  enriched.sort((a, b) => b._sortKey - a._sortKey);
  return enriched.map(({ _sortKey: _k, ...v }, idx) => ({ ...v, rank: idx + 1 }));
}

async function ensureContentSummary(
  existing: ContentSummary | null | undefined,
  contentType: string,
  contentUrl: string | null,
  brainRegions: Array<{ name: string; score: number; category: string }> = [],
  contentDescription?: string | null,
): Promise<ContentSummary> {
  if (existing) return existing;
  // Build minimal tribe/mirofish-like context from available brain region data
  const attentionScore = brainRegions.find((r) => r.category === "attention")?.score ?? 60;
  const emotionalScore = brainRegions.find((r) => r.category === "emotional")?.score ?? 60;
  const dominantCategory = brainRegions.length > 0
    ? [...brainRegions].sort((a, b) => b.score - a.score)[0]?.category ?? "visual"
    : "visual";
  const sentimentScore = emotionalScore / 100;
  const fakeTribe: TribeOutput = {
    brainRegions,
    dominantNetwork: dominantCategory,
    attentionScore: attentionScore / 100,
    rewardActivation: 0.6,
    emotionalValence: emotionalScore / 100,
  };
  const fakeMiroFish: MiroFishOutput = {
    swarmPersonas: [],
    swarmShareVelocity: 1.0,
    propagationFactor: 0.5,
    sentimentScore,
  };
  const desc = contentDescription ?? (contentUrl ? await fetchUrlMetadata(contentUrl).catch(() => null) : null);
  try {
    return await runContentSummaryStage(contentType, contentUrl, fakeTribe, fakeMiroFish, desc);
  } catch {
    return deterministicContentSummaryFallback(contentType);
  }
}

// ─── Simulation Pipeline ────────────────────────────────────────────────────
export async function runSimulationPipelineExport(
  simulationId: string,
  uploadId: string,
): Promise<void> {
  return runSimulationPipeline(simulationId, uploadId);
}

async function runSimulationPipeline(
  simulationId: string,
  uploadId: string,
  goal: OptimizationGoal = "virality",
  userDescription?: string,
): Promise<void> {
  const updateStatus = async (
    status: string,
    progress: number,
    currentStep: string | null,
  ) => {
    await db
      .update(simulationsTable)
      .set({ status, progress, currentStep })
      .where(eq(simulationsTable.id, simulationId));
  };

  try {
    const [sim] = await db
      .select({ isDemo: simulationsTable.isDemo })
      .from(simulationsTable)
      .where(eq(simulationsTable.id, simulationId));
    const isDemo = sim?.isDemo === "true";

    const [upload] = await db
      .select()
      .from(uploadsTable)
      .where(eq(uploadsTable.id, uploadId));

    let result: Record<string, unknown> = {};
    let inferenceMode: "gpu" | "ai-integrations" | "demo" | undefined = undefined;
    const contentType = upload?.contentType ?? "image";
    const contentUrl = upload?.url ?? null;

    // Pipeline routing (priority order with graceful degradation):
    //   1. MODAL_TOKEN_ID set AND TRIBE_ENDPOINT_URL configured AND not a demo → Modal GPU
    //      If Modal GPU fails (any HTTP or network error), falls through to the next available backend.
    //   2. AI_INTEGRATIONS_DEV=true AND AI_INTEGRATIONS_OPENAI_BASE_URL set → LLM approximation
    //      Used as explicit opt-in (dev/staging) or as automatic fallback when Modal GPU is unavailable.
    //   3. isDemo OR DEMO_MODE=true → demo data (explicit opt-in; demo sims skip GPU/LLM paths)
    //   4. No fallback available → hard failure with descriptive error
    //
    // Demo simulations are always routed to the demo path regardless of MODAL_TOKEN_ID — this
    // prevents unauthenticated/anonymous users from triggering expensive GPU workloads.
    // TRIBE_ENDPOINT_URL must also be set; MODAL_TOKEN_ID alone is not enough (endpoints need deployment).

    let modalFailed = false;
    let pipelineContentDescription: string | null = userDescription ?? null;
    let visionAnalysisExcerpt: string | null = null;

    // Run computer-vision analysis when a real file was uploaded (not demo, not URL-only)
    if (!isDemo && upload?.filePath && upload.filePath.length > 0) {
      try {
        await updateStatus("running_vision", 8, "Vision Analysis: Analyzing uploaded content with GPT-4o…");
        const visionDesc = await analyzeContentWithVision(upload.filePath, upload.contentType);
        if (visionDesc) {
          visionAnalysisExcerpt = visionDesc.slice(0, 600);
          // Combine user description + vision analysis into pipeline context
          pipelineContentDescription = userDescription
            ? `${userDescription}\n\nVision Analysis:\n${visionDesc}`
            : visionDesc;
          console.log(`[NeuralViral] Vision analysis complete for ${simulationId} (${visionDesc.length} chars)`);
        }
      } catch (visionErr) {
        console.warn(`[NeuralViral] Vision analysis failed, continuing without it:`, visionErr instanceof Error ? visionErr.message : String(visionErr));
      }
    }

    if (process.env.MODAL_TOKEN_ID && process.env.TRIBE_ENDPOINT_URL && upload && !isDemo) {
      try {
        await updateStatus("running_tribe", 20, "TRIBE v2: Encoding cortical surface via Modal GPU…");
        await updateStatus("running_mirofish", 55, "MiroFish: GPU-accelerated multi-agent swarm simulation…");
        await updateStatus("running_autoresearch", 80, "AutoResearch: GPU optimization experiment loop…");
        result = await callModalServices(upload, pipelineContentDescription);
        inferenceMode = "gpu";
      } catch (modalErr) {
        const reason = modalErr instanceof Error ? modalErr.message : String(modalErr);
        console.warn(`[NeuralViral] Modal GPU pipeline failed (${reason}), attempting fallback…`);
        modalFailed = true;
      }
    }

    if (!inferenceMode) {
      if (process.env.AI_INTEGRATIONS_DEV === "true" && process.env.AI_INTEGRATIONS_OPENAI_BASE_URL) {
        if (modalFailed) {
          await updateStatus("running_tribe", 25, "TRIBE v2 (stage 1/3): Modal GPU unavailable — falling back to LLM pipeline…");
        } else {
          await updateStatus("running_tribe", 15, "TRIBE v2 (stage 1/3): Encoding fMRI cortical activation scores…");
        }
        // Only fetch URL metadata if we don't already have content description from vision/user
        if (!pipelineContentDescription && contentUrl) {
          pipelineContentDescription = await fetchUrlMetadata(contentUrl).catch(() => null);
        }
        if (pipelineContentDescription) {
          console.log(`[NeuralViral] Pipeline content description:`, pipelineContentDescription.slice(0, 200));
        }
        const tribeOutput: TribeOutput = await runTribeStage(contentType, contentUrl, pipelineContentDescription);
        await updateStatus("running_mirofish", 45, "MiroFish (stage 2/3): TRIBE priors → multi-agent social simulation…");
        const miroFishOutput: MiroFishOutput = await runMiroFishStage(tribeOutput, contentType);
        await updateStatus("running_autoresearch", 75, "AutoResearch (stage 3/3): Swarm envelope → content optimization loop…");
        const [autoResearchOutput, contentSummary] = await Promise.all([
          runAutoResearchStage(tribeOutput, miroFishOutput, contentType, pipelineContentDescription),
          runContentSummaryStage(contentType, contentUrl, tribeOutput, miroFishOutput, pipelineContentDescription).catch(() => null),
        ]);
        const avgShareProb = miroFishOutput.swarmPersonas.reduce((s, p) => s + p.shareProb, 0) / miroFishOutput.swarmPersonas.length;
        const neuralViralityScore = Math.min(99, Math.max(10, Math.round(
          autoResearchOutput.optimizedViralityScore * 0.40 +
          tribeOutput.attentionScore * 100 * 0.25 +
          tribeOutput.rewardActivation * 100 * 0.20 +
          miroFishOutput.propagationFactor * 100 * 0.15,
        )));
        result = {
          neuralViralityScore,
          predictedCtr: Math.round(autoResearchOutput.predictedCtr * 10) / 10,
          predictedShareVelocity: Math.round(miroFishOutput.swarmShareVelocity * 100) / 100,
          shareProbability: Math.round(avgShareProb * 100) / 100,
          viralityVelocity: Math.round(miroFishOutput.swarmShareVelocity * 100) / 100,
          sentimentScore: Math.round(miroFishOutput.sentimentScore * 100) / 100,
          brainRegions: tribeOutput.brainRegions,
          swarmPersonas: miroFishOutput.swarmPersonas,
          contentVariants: autoResearchOutput.contentVariants,
          tribeRawOutput: tribeOutput,
          miroFishRawOutput: miroFishOutput,
          contentSummary,
        };
        inferenceMode = "ai-integrations";
      } else if (isDemo || process.env.DEMO_MODE === "true" || modalFailed) {
        // When Modal GPU fails and no LLM backend is configured, fall back to the demo
        // pipeline so the user always gets a result. The inferenceMode is set to "demo"
        // so the frontend can show the appropriate badge.
        if (modalFailed) {
          await updateStatus("running_tribe", 30, "TRIBE v2: GPU endpoints unavailable — running estimated analysis…");
        }
        await updateStatus("running_mirofish", 45, "MiroFish (stage 2/3): Running swarm simulation…");
        await updateStatus("running_autoresearch", 75, "AutoResearch (stage 3/3): Ranking content variants…");
        const demoAnalysis = await generateAIViralityAnalysis(contentType, contentUrl);
        result = { ...demoAnalysis };
        inferenceMode = "demo";
      } else {
        throw new Error(
          "No inference backend configured. " +
          "Set MODAL_TOKEN_ID (GPU pipeline), AI_INTEGRATIONS_DEV=true (LLM pipeline), " +
          "or DEMO_MODE=true (demo only). " +
          "See README for deployment configuration."
        );
      }
    }

    result = { ...result, inferenceMode };

    // ── Shared post-pipeline enrichment (runs for ALL inference paths) ──────────
    // 1. Ensure contentSummary is always present (runs content summary LLM call for GPU path)
    // 2. Add scoreDelta to each variant and sort by goal-aware impact function
    {
      const brainRegions = (result.brainRegions ?? []) as Array<{ name: string; score: number; category: string }>;
      const baseScore = typeof result.neuralViralityScore === "number" ? result.neuralViralityScore : 0;
      const rawVariants = (result.contentVariants ?? []) as Array<{
        rank: number; description: string; score: number; improvements: string[]; scoreDelta?: number;
      }>;
      const existingSummary = result.contentSummary as ContentSummary | null | undefined;

      const [enrichedSummary] = await Promise.all([
        ensureContentSummary(existingSummary, contentType, contentUrl, brainRegions, pipelineContentDescription),
      ]);

      result = {
        ...result,
        contentSummary: enrichedSummary,
        contentVariants: enrichAndSortVariants(rawVariants, baseScore, brainRegions, goal),
        optimizationGoal: goal,
        ...(visionAnalysisExcerpt ? { visionAnalysis: visionAnalysisExcerpt } : {}),
        ...(userDescription ? { userDescription } : {}),
      };
    }

    // Apply per-user calibration offsets to adjust predicted scores based on historical accuracy
    const [simForCalibration] = await db
      .select({ userId: simulationsTable.userId })
      .from(simulationsTable)
      .where(eq(simulationsTable.id, simulationId));

    if (simForCalibration?.userId) {
      const [calibration] = await db
        .select()
        .from(userCalibrationTable)
        .where(eq(userCalibrationTable.userId, simForCalibration.userId));

      if (calibration && calibration.dataPointCount > 0) {
        const scoreOffset = parseFloat(calibration.scoreOffset ?? "0");
        const ctrOffset = parseFloat(calibration.ctrOffset ?? "0");
        const shareProbOffset = parseFloat(calibration.shareProbOffset ?? "0");
        const velocityOffset = parseFloat(calibration.viralityVelocityOffset ?? "0");

        const rawScore = typeof result.neuralViralityScore === "number" ? result.neuralViralityScore : 0;
        const calibratedScore = Math.min(99, Math.max(10, Math.round(rawScore - scoreOffset)));

        const rawCtr = typeof result.predictedCtr === "number" ? result.predictedCtr : 0;
        const calibratedCtr = Math.round(Math.max(0, rawCtr - ctrOffset) * 10) / 10;

        const rawShareProb = typeof result.shareProbability === "number" ? result.shareProbability : 0;
        const calibratedShareProb = Math.round(Math.min(1, Math.max(0, rawShareProb - shareProbOffset)) * 100) / 100;

        const rawVelocity = typeof result.viralityVelocity === "number" ? result.viralityVelocity : 0;
        const calibratedVelocity = Math.round(Math.max(0, rawVelocity - velocityOffset) * 100) / 100;

        result = {
          ...result,
          neuralViralityScore: calibratedScore,
          predictedCtr: calibratedCtr,
          shareProbability: calibratedShareProb,
          viralityVelocity: calibratedVelocity,
          calibration: {
            dataPointCount: calibration.dataPointCount,
            scoreOffset,
            ctrOffset,
            shareProbOffset,
            velocityOffset,
          },
        };
      }
    }

    await db
      .update(simulationsTable)
      .set({ status: "completed", progress: 100, result, currentStep: null })
      .where(eq(simulationsTable.id, simulationId));

    const [updatedSim] = await db
      .select({ shareToken: simulationsTable.shareToken })
      .from(simulationsTable)
      .where(eq(simulationsTable.id, simulationId));

    await db.insert(simulationResultsTable).values({
      simulationId,
      inferenceMode,
      result,
    });

    console.log(`[NeuralViral] Simulation ${simulationId} completed | mode=${inferenceMode} | shareToken=${updatedSim?.shareToken ?? "none"}`);
  } catch (err) {
    console.error("Pipeline error:", err);
    await db
      .update(simulationsTable)
      .set({
        status: "failed",
        errorMessage: err instanceof Error ? err.message : "Unknown pipeline error",
        currentStep: null,
      })
      .where(eq(simulationsTable.id, simulationId));
  }
}

interface UploadRecord {
  filePath?: string | null;
  url?: string | null;
  contentType: string;
}

/**
 * Base64-encode a local file so it can be sent to Modal over HTTP.
 * Modal containers cannot access Replit's local filesystem.
 */
async function readFileAsBase64(filePath: string): Promise<string | null> {
  try {
    const data = await fs.promises.readFile(filePath);
    return data.toString("base64");
  } catch {
    return null;
  }
}

async function callModalServices(upload: UploadRecord, contentDescription?: string | null): Promise<Record<string, unknown>> {
  const axios = (await import("axios")).default;

  // Endpoint URLs must be set explicitly as environment variables after modal deploy.
  // TRIBE_ENDPOINT_URL, MIROFISH_ENDPOINT_URL, AUTORESEARCH_ENDPOINT_URL
  // are the deployed Modal web endpoint URLs (e.g. https://myorg--neuralviral-tribe-predict.modal.run).
  // Using env vars avoids brittle dynamic URL construction from orgName + app name patterns.
  const tribeEndpoint = process.env.TRIBE_ENDPOINT_URL;
  const mirofishEndpoint = process.env.MIROFISH_ENDPOINT_URL;
  const autoresearchEndpoint = process.env.AUTORESEARCH_ENDPOINT_URL;

  if (!tribeEndpoint || !mirofishEndpoint || !autoresearchEndpoint) {
    throw new Error(
      "Modal endpoint URLs not configured. Set TRIBE_ENDPOINT_URL, MIROFISH_ENDPOINT_URL, " +
      "AUTORESEARCH_ENDPOINT_URL environment variables after deploying modal-services/."
    );
  }

  const headers = {
    Authorization: `Token ${process.env.MODAL_TOKEN_ID}:${process.env.MODAL_TOKEN_SECRET}`,
    "Content-Type": "application/json",
  };

  const file_b64 = upload.filePath
    ? await readFileAsBase64(upload.filePath)
    : null;

  const payload = {
    file_b64,
    url: file_b64 ? null : (upload.url ?? null),
    content_type: upload.contentType,
    ...(contentDescription ? { content_description: contentDescription } : {}),
  };

  // Stage 1: TRIBE v2 cortical encoding
  // Timeout: 360s — accommodates cold-start (~30–60s) + GPU model load (~2–5 min) + inference
  let tribeData: Record<string, unknown>;
  try {
    const tribeRes = await axios.post(tribeEndpoint, payload, { headers, timeout: 360_000 });
    tribeData = tribeRes.data as Record<string, unknown>;
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `TRIBE v2 (Modal) failed${status ? ` [HTTP ${status}]` : ""} at ${tribeEndpoint}: ${msg}`
    );
  }

  // Stage 2: MiroFish-Offline swarm simulation (tribe_score is the sequential dependency)
  // Timeout: 180s — cold-start only, no large GPU model to load
  let mirofishData: Record<string, unknown>;
  const mirofishPayload = {
    ...payload,
    tribe_score: Number(tribeData.score ?? tribeData.neural_virality_score ?? 70),
    content_description: contentDescription ?? `${upload.contentType} content`,
  };
  try {
    const mirofishRes = await axios.post(mirofishEndpoint, mirofishPayload, { headers, timeout: 180_000 });
    mirofishData = mirofishRes.data as Record<string, unknown>;
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `MiroFish-Offline (Modal) failed${status ? ` [HTTP ${status}]` : ""} at ${mirofishEndpoint}: ${msg}`
    );
  }

  // Stage 3: AutoResearch optimization (neural_score + MiroFish outputs are sequential deps)
  // Timeout: 180s — cold-start only, no large GPU model to load
  const swarmReactions = (mirofishData as { swarm_personas?: unknown[] }).swarm_personas ?? [];
  const autoPayload = {
    content_type: upload.contentType,
    neural_score: Number(tribeData.score ?? tribeData.neural_virality_score ?? 70),
    virality_velocity: Number((mirofishData as { virality_velocity?: number }).virality_velocity ?? 0.5),
    share_probability: Number((mirofishData as { share_probability?: number }).share_probability ?? 0.4),
    swarm_reactions: swarmReactions,
    num_variants: 3,
    ...(contentDescription ? { content_description: contentDescription } : {}),
  };
  let autoData: Record<string, unknown>;
  try {
    const autoRes = await axios.post(autoresearchEndpoint, autoPayload, { headers, timeout: 180_000 });
    autoData = autoRes.data as Record<string, unknown>;
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `AutoResearch (Modal) failed${status ? ` [HTTP ${status}]` : ""} at ${autoresearchEndpoint}: ${msg}`
    );
  }

  // Normalise MiroFish swarm_personas → frontend schema {name, age, archetype, shareProb, reaction, reactionType}.
  // MiroFish returns: {persona, platform, share_probability, sentiment}
  // Frontend expects exactly 20 personas with typed reactions.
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
    reactionType?: string;
  };

  type ReactionType = "like" | "comment" | "intent_to_buy" | "question" | "anger" | "share" | "wow" | "scroll_past";

  const rawPersonas: RawSwarmPersona[] = (mirofishData as { swarm_personas?: RawSwarmPersona[] }).swarm_personas ?? [];

  const ARCHETYPE_AGES: Record<string, number> = {
    "Tech Early Adopter": 28, "Gen-Z Creator": 21, "Urban Professional": 34,
    "Skeptical Parent": 42, "Gaming Streamer": 25, "Fashion Blogger": 27,
    "Deal Hunter": 33, "College Student": 20, "Fitness Enthusiast": 29,
    "Eco-Conscious Millennial": 31, "Small Business Owner": 38, "Political Activist": 26,
    "Health Professional": 35, "Rural Traditionalist": 52, "Food and Culture Writer": 30,
    "Crypto Native": 27, "Sports Fan": 32, "DIY Maker": 40,
    "Baby Boomer Executive": 58, "Suburban Parent": 44,
  };

  const PLACEHOLDER_ARCHETYPES = Object.keys(ARCHETYPE_AGES);

  const REACTION_TEXT: Record<ReactionType, string[]> = {
    like: [
      "Okay this actually slaps — I double-tapped so fast.",
      "Saved. This is genuinely good content.",
      "Finally a brand that gets it. Liked and bookmarked.",
      "Not usually one to engage but this earned a like from me.",
      "Clean execution, solid vibe. Easy like.",
    ],
    comment: [
      "Dropping a comment because this actually made me stop scrolling.",
      "This is exactly the kind of content we need more of. Commenting to boost.",
      "The way this was put together is honestly impressive — had to say something.",
      "Came for the thumbnail, stayed for the whole thing. Solid work.",
      "Left a comment just because I felt like the creator deserved the engagement.",
    ],
    intent_to_buy: [
      "Okay I need this in my life. Where do I actually buy it?",
      "Watched this three times. Already have the tab open. Take my money.",
      "I wasn't planning on spending today but here we are. Adding to cart.",
      "This hit different. I'm checking out right after this.",
      "100% converting on this. Exactly what I've been looking for.",
    ],
    question: [
      "Wait — does this actually work or is this just marketing?",
      "Curious what the actual price point is — anyone know?",
      "Is this available outside the US? Asking for a friend (me).",
      "How long does it take to see results with something like this?",
      "Genuinely interested — is there a trial or sample I can try first?",
    ],
    anger: [
      "This feels manipulative. Hard pass.",
      "Another brand using this exact same playbook. So tired of it.",
      "Who approved this? It's tone-deaf and out of touch.",
      "The audacity of this ad is actually kind of impressive in the worst way.",
      "Blocked. I'm done seeing this kind of thing in my feed.",
    ],
    share: [
      "Sending this to literally everyone I know right now.",
      "Already forwarded this to my group chat. This needs to spread.",
      "Resharing because more people need to see this. You're welcome.",
      "Shared to my story — my followers will love this.",
      "This is the rare piece of content I actually want to put my name on by sharing.",
    ],
    wow: [
      "Wait WHAT. I did not expect that. Absolutely not.",
      "My jaw dropped. I've replayed this like five times.",
      "This broke my brain in the best possible way.",
      "No way this is real. I'm stunned.",
      "Okay that ending was genuinely unexpected. Whoa.",
    ],
    scroll_past: [
      "Eh — not really for me. Moving on.",
      "Seen something like this before. Scrolling.",
      "Doesn't feel relevant right now.",
      "Not compelling enough to stop for.",
      "Nothing here grabbed me. Next.",
    ],
  };

  // Sentiment → base weighted reaction type probabilities
  const SENTIMENT_REACTION_WEIGHTS: Record<string, Record<ReactionType, number>> = {
    positive: { like: 0.30, comment: 0.15, intent_to_buy: 0.20, question: 0.10, anger: 0.01, share: 0.12, wow: 0.10, scroll_past: 0.02 },
    neutral:  { like: 0.15, comment: 0.15, intent_to_buy: 0.10, question: 0.15, anger: 0.05, share: 0.05, wow: 0.05, scroll_past: 0.30 },
    negative: { like: 0.02, comment: 0.10, intent_to_buy: 0.02, question: 0.08, anger: 0.40, share: 0.03, wow: 0.05, scroll_past: 0.30 },
  };

  // Archetype-specific modifiers that boost certain reaction types (additive deltas)
  const ARCHETYPE_REACTION_MODS: Record<string, Partial<Record<ReactionType, number>>> = {
    "Deal Hunter":               { intent_to_buy: +0.20, question: +0.10, scroll_past: -0.10 },
    "Small Business Owner":      { intent_to_buy: +0.15, question: +0.10 },
    "Baby Boomer Executive":     { intent_to_buy: +0.10, scroll_past: +0.10 },
    "Suburban Parent":           { intent_to_buy: +0.08, question: +0.08 },
    "Gen-Z Creator":             { share: +0.20, wow: +0.10, scroll_past: -0.10 },
    "Gaming Streamer":           { wow: +0.15, share: +0.10, comment: +0.05 },
    "Fashion Blogger":           { share: +0.18, wow: +0.08, like: +0.05 },
    "Crypto Native":             { wow: +0.12, anger: +0.08, share: +0.10 },
    "Political Activist":        { anger: +0.15, share: +0.12, comment: +0.08 },
    "Skeptical Parent":          { anger: +0.10, question: +0.12, scroll_past: +0.08 },
    "Rural Traditionalist":      { anger: +0.08, scroll_past: +0.12 },
    "Urban Professional":        { like: +0.08, comment: +0.08 },
    "Health Professional":       { question: +0.15, like: +0.05 },
    "Eco-Conscious Millennial":  { like: +0.08, share: +0.10, anger: +0.05 },
    "Tech Early Adopter":        { wow: +0.10, like: +0.08, intent_to_buy: +0.08 },
    "Fitness Enthusiast":        { like: +0.10, share: +0.08 },
    "Food and Culture Writer":   { comment: +0.12, share: +0.08, wow: +0.05 },
    "College Student":           { wow: +0.08, share: +0.10, scroll_past: +0.05 },
    "Sports Fan":                { like: +0.08, wow: +0.08, share: +0.05 },
    "DIY Maker":                 { question: +0.12, intent_to_buy: +0.10 },
  };

  function pickRandom<T>(arr: T[], seed: number): T {
    return arr[Math.abs(seed) % arr.length];
  }

  function pickReactionType(sentiment: string, archetype: string, seed: number): ReactionType {
    const base = SENTIMENT_REACTION_WEIGHTS[sentiment] ?? SENTIMENT_REACTION_WEIGHTS.neutral;
    const mods = ARCHETYPE_REACTION_MODS[archetype] ?? {};
    // Apply archetype modifiers on top of base weights
    const blended: Record<ReactionType, number> = { ...base };
    for (const [type, delta] of Object.entries(mods) as [ReactionType, number][]) {
      blended[type] = Math.max(0, (blended[type] ?? 0) + delta);
    }
    const entries = Object.entries(blended) as [ReactionType, number][];
    // deterministic weighted pick using seed
    const hash = Math.abs(seed * 2654435761) % 10000;
    const total = entries.reduce((s, [, w]) => s + w, 0);
    let cumulative = 0;
    for (const [type, weight] of entries) {
      cumulative += (weight / total) * 10000;
      if (hash < cumulative) return type;
    }
    return "scroll_past";
  }

  const normalisePersona = (p: RawSwarmPersona, i: number) => {
    if (p.name && p.shareProb !== undefined && p.reactionType) return p as Required<RawSwarmPersona>;
    const sentiment = p.sentiment ?? "neutral";
    const archetype = p.persona ?? pickRandom(PLACEHOLDER_ARCHETYPES, i * 13 + 7);
    const reactionType = pickReactionType(sentiment, archetype, i * 17 + 5);
    return {
      name: p.name ?? `Agent-${String(i + 1).padStart(3, "0")}`,
      age: p.age ?? (ARCHETYPE_AGES[archetype] ?? 30),
      archetype,
      shareProb: Number(p.shareProb ?? p.share_probability ?? 0.4),
      reaction: p.reaction ?? pickRandom(REACTION_TEXT[reactionType], i * 7 + 3),
      reactionType,
    };
  };

  // Ensure exactly 20 personas — slice if more, pad with placeholders if fewer
  const TARGET_COUNT = 20;
  let swarmPersonas = rawPersonas.slice(0, TARGET_COUNT).map(normalisePersona);
  if (swarmPersonas.length < TARGET_COUNT) {
    const overallSentimentScore = Number((mirofishData as { sentiment_score?: number }).sentiment_score ?? 0.65);
    const padSentiment = overallSentimentScore >= 0.65 ? "positive" : overallSentimentScore >= 0.4 ? "neutral" : "negative";
    while (swarmPersonas.length < TARGET_COUNT) {
      const i = swarmPersonas.length;
      const archetype = pickRandom(PLACEHOLDER_ARCHETYPES, i * 31 + 11);
      const reactionType = pickReactionType(padSentiment, archetype, i * 23 + 9);
      swarmPersonas.push({
        name: `Agent-${String(i + 1).padStart(3, "0")}`,
        age: ARCHETYPE_AGES[archetype] ?? 30,
        archetype,
        shareProb: 0.3 + (((i * 37 + 13) % 100) / 100) * 0.5,
        reaction: pickRandom(REACTION_TEXT[reactionType], i * 7 + 3),
        reactionType,
      });
    }
  }

  // Compute reaction breakdown
  const reactionBreakdown: Record<ReactionType, number> = {
    like: 0, comment: 0, intent_to_buy: 0, question: 0, anger: 0, share: 0, wow: 0, scroll_past: 0,
  };
  for (const p of swarmPersonas) {
    const rt = (p.reactionType as ReactionType) ?? "scroll_past";
    reactionBreakdown[rt] = (reactionBreakdown[rt] ?? 0) + 1;
  }

  const avgShareProb = swarmPersonas.reduce((s: number, p) => s + Number(p.shareProb ?? 0.4), 0) / Math.max(swarmPersonas.length, 1);

  // cortical_vertices from TRIBE — persist in output for future vertex-level visualization.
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
    swarmPersonas,
    reactionBreakdown,
    cascadeTimeline: (mirofishData as { cascade_timeline?: unknown[] }).cascade_timeline ?? [],
    contentVariants: (autoData as { content_variants?: unknown[] }).content_variants ?? [],
    tribeRawOutput: tribeData,
    miroFishRawOutput: mirofishData,
  };
}

// ─── Pro-only AutoResearch Iteration ────────────────────────────────────────
// POST /api/autoresearch/iterate — requires Pro tier
// Runs additional AutoResearch optimization passes on an existing completed simulation
simulateRouter.post(
  "/autoresearch/iterate",
  async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Login required" });
      return;
    }

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.user.id));

    if (!user || user.tier !== "pro") {
      res.status(403).json({
        error: "AutoResearch iterations are available on the Pro plan",
        code: "PRO_REQUIRED",
      });
      return;
    }

    const { simulationId, iterations = 5 } = req.body as {
      simulationId: string;
      iterations?: number;
    };

    // Ownership: must own the simulation
    const [sim] = await db
      .select()
      .from(simulationsTable)
      .where(eq(simulationsTable.id, simulationId));

    if (!sim || sim.userId !== req.user.id) {
      res.status(404).json({ error: "Simulation not found" });
      return;
    }

    if (sim.status !== "completed") {
      res.status(400).json({ error: "Simulation must be completed to iterate" });
      return;
    }

    const existingResult = sim.result as Record<string, unknown> | null;

    // Call AutoResearch Modal service for additional iterations
    let updatedVariants: unknown[] = [];
    if (process.env.MODAL_TOKEN_ID && process.env.AUTORESEARCH_ENDPOINT_URL) {
      try {
        const axios = (await import("axios")).default;
        const autoRes = await axios.post(
          process.env.AUTORESEARCH_ENDPOINT_URL,
          {
            content_type: (existingResult?.contentType ?? "image"),
            neural_score: existingResult?.neuralViralityScore ?? 70,
            virality_velocity: existingResult?.viralityVelocity ?? 0.5,
            share_probability: existingResult?.shareProbability ?? 0.4,
            swarm_reactions: existingResult?.swarmPersonas ?? [],
            num_variants: 4,
            iterations: Math.min(iterations, 10),
          },
          {
            headers: {
              Authorization: `Token ${process.env.MODAL_TOKEN_ID}:${process.env.MODAL_TOKEN_SECRET}`,
            },
          },
        );
        updatedVariants =
          (autoRes.data as { content_variants?: unknown[] }).content_variants ??
          [];
      } catch (err) {
        console.warn("AutoResearch Modal call failed, using local fallback:", err);
      }
    }

    if (updatedVariants.length === 0 && existingResult) {
      // Local deterministic fallback when Modal is not available
      const baseScore = (existingResult.neuralViralityScore as number) ?? 70;
      updatedVariants = [
        { rank: 1, description: "Add urgency with countdown timer overlay", score: baseScore + 9, improvements: ["Flash sale badge", "Countdown animation", "Limited stock indicator"] },
        { rank: 2, description: "Lead with user-generated content testimonial", score: baseScore + 7, improvements: ["Real customer face", "Before/after split", "Authentic caption"] },
        { rank: 3, description: "Gamify the CTA with micro-reward language", score: baseScore + 5, improvements: ["Spin-to-win element", "Points badge", "Challenge framing"] },
        { rank: 4, description: "Platform-native format (vertical, no border)", score: baseScore + 3, improvements: ["Aspect ratio 9:16", "No letterboxing", "Safe-zone caption"] },
      ];
    }

    // Apply shared enrichment: add scoreDelta and sort by goal
    const existingGoal = ((existingResult?.optimizationGoal ?? "virality") as OptimizationGoal);
    const brainRegionsForIter = (existingResult?.brainRegions ?? []) as Array<{ name: string; score: number; category: string }>;
    const baseScoreForIter = (existingResult?.neuralViralityScore as number) ?? 70;
    const rawVariantsForIter = updatedVariants as Array<{
      rank: number; description: string; score: number; improvements: string[]; scoreDelta?: number;
    }>;
    const enrichedVariants = enrichAndSortVariants(rawVariantsForIter, baseScoreForIter, brainRegionsForIter, existingGoal);

    // Persist updated variants back to simulation result
    const updatedResult = { ...(existingResult ?? {}), contentVariants: enrichedVariants, autoResearchIterations: iterations };
    await db
      .update(simulationsTable)
      .set({ result: updatedResult })
      .where(eq(simulationsTable.id, simulationId));

    res.json({
      simulationId,
      autoResearchIterations: iterations,
      contentVariants: enrichedVariants,
    });
  },
);
