import { Router, type Request, type Response } from "express";
import { db, simulationsTable, uploadsTable, usersTable, simulationResultsTable, usageEventsTable, userCalibrationTable } from "@workspace/db";
import { eq, desc, inArray } from "drizzle-orm";
import multer from "multer";
import path from "path";
import fs from "fs";
import { validatePublicUrl } from "../lib/urlValidator";
import { scrapeBusinessContext } from "../lib/urlScraper";
import {
  generateAIViralityAnalysis,
  runTribeStage,
  runMiroFishStage,
  runAutoResearchStage,
  runContentSummaryStage,
  deterministicContentSummaryFallback,
  type TribeOutput,
  type MiroFishOutput,
  type ContentSummary,
} from "../lib/ai-virality-analysis";

export const simulateRouter = Router();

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

// Start simulation
simulateRouter.post("/simulate", async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      uploadId?: string;
      isDemo?: boolean;
      demo?: boolean;
      goal?: "virality" | "ctr" | "recall";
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
    runSimulationPipeline(simulation.id, resolvedUploadId, goal).catch((err) => {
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

    res.json({
      id: sim.id,
      status: sim.status,
      createdAt: sim.createdAt,
      contentType: upload?.contentType ?? "unknown",
      filename: upload?.filename ?? null,
      url: upload?.url ?? null,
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

    res.json({ used, limit, tier, resetDate: resetDate.toISOString() });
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
  businessContext?: string | null,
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
  try {
    return await runContentSummaryStage(contentType, contentUrl, fakeTribe, fakeMiroFish, businessContext);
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

    // Scrape website context when the input is a URL — this lets every pipeline stage
    // know what the actual business/product is about instead of guessing from the URL string.
    // If scraping fails (TLS error, timeout, etc.), we fall back to the URL itself as context
    // so the LLM pipeline can still reason about the business from the domain name.
    let businessContext: string | null = null;
    if (contentUrl) {
      try {
        const scraped = await scrapeBusinessContext(contentUrl);
        businessContext = scraped.businessSummary || null;
        if (businessContext) {
          console.log(`[NeuralViral] Scraped business context for ${contentUrl}: ${businessContext.slice(0, 200)}…`);
        } else {
          // Scraping returned empty — still pass the URL so LLM can infer from domain
          businessContext = `Source URL: ${contentUrl}`;
          console.log(`[NeuralViral] Scraping returned no content for ${contentUrl} — using URL as context`);
        }
      } catch (scrapeErr) {
        // Scraping threw — still pass the URL so LLM can infer from domain
        businessContext = `Source URL: ${contentUrl}`;
        console.warn(`[NeuralViral] URL scraping failed for ${contentUrl}, using URL as context:`, scrapeErr instanceof Error ? scrapeErr.message : String(scrapeErr));
      }
    }

    // Pipeline routing (priority order with graceful degradation):
    //   1. MODAL_TOKEN_ID set AND TRIBE_ENDPOINT_URL configured AND not a demo → Modal GPU
    //      If Modal GPU fails (any HTTP or network error), falls through to the next available backend.
    //   2. AI_INTEGRATIONS_OPENAI_BASE_URL set → LLM approximation
    //      Used as automatic fallback when Modal GPU is unavailable or fails.
    //   3. isDemo OR DEMO_MODE=true → demo data (explicit opt-in; demo sims skip GPU/LLM paths)
    //   4. No fallback available → hard failure with descriptive error
    //
    // Demo simulations are always routed to the demo path regardless of MODAL_TOKEN_ID — this
    // prevents unauthenticated/anonymous users from triggering expensive GPU workloads.
    // TRIBE_ENDPOINT_URL must also be set; MODAL_TOKEN_ID alone is not enough (endpoints need deployment).

    let modalFailed = false;
    if (process.env.MODAL_TOKEN_ID && process.env.TRIBE_ENDPOINT_URL && upload && !isDemo) {
      try {
        console.log(`[Modal] Starting GPU pipeline for simulation ${simulationId} (upload: ${upload.id}, contentType: ${upload.contentType})`);
        result = await callModalServices(upload, updateStatus);
        inferenceMode = "gpu";
        console.log(`[Modal] GPU pipeline completed successfully for simulation ${simulationId}`);
      } catch (modalErr) {
        const reason = modalErr instanceof Error ? modalErr.message : String(modalErr);
        console.warn(`[NeuralViral] Modal GPU pipeline failed (${reason}), attempting fallback…`);
        modalFailed = true;
      }
    }

    if (!inferenceMode) {
      if (process.env.AI_INTEGRATIONS_OPENAI_BASE_URL) {
        if (modalFailed) {
          await updateStatus("running_tribe", 25, "TRIBE v2 (stage 1/3): Modal GPU unavailable — falling back to LLM pipeline…");
        } else {
          await updateStatus("running_tribe", 15, "TRIBE v2 (stage 1/3): Encoding fMRI cortical activation scores…");
        }
        const tribeOutput: TribeOutput = await runTribeStage(contentType, contentUrl, businessContext);
        await updateStatus("running_mirofish", 45, "MiroFish (stage 2/3): TRIBE priors → multi-agent social simulation…");
        const miroFishOutput: MiroFishOutput = await runMiroFishStage(tribeOutput, contentType, businessContext);
        await updateStatus("running_autoresearch", 75, "AutoResearch (stage 3/3): Swarm envelope → content optimization loop…");
        const [autoResearchOutput, contentSummary] = await Promise.all([
          runAutoResearchStage(tribeOutput, miroFishOutput, contentType, businessContext),
          runContentSummaryStage(contentType, contentUrl, tribeOutput, miroFishOutput, businessContext).catch(() => null),
        ]);
        const agents = miroFishOutput.agents ?? miroFishOutput.swarmPersonas ?? [];
        const avgShareProb = agents.length > 0
          ? agents.reduce((s: number, p: { shareProb: number }) => s + p.shareProb, 0) / agents.length
          : 0.5;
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
          swarmPersonas: agents,
          swarmAgents: agents,
          swarmInteractions: miroFishOutput.interactions,
          swarmConclusion: miroFishOutput.swarmConclusion,
          swarmTopInsights: miroFishOutput.topInsights,
          suggestedPersonas: autoResearchOutput.suggestedPersonas,
          miroFishInsights: autoResearchOutput.miroFishInsights,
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
        const demoAnalysis = await generateAIViralityAnalysis(contentType, contentUrl, businessContext);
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

    result = { ...result, inferenceMode, businessContext: businessContext ?? undefined };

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
        ensureContentSummary(existingSummary, contentType, contentUrl, brainRegions, businessContext),
      ]);

      result = {
        ...result,
        contentSummary: enrichedSummary,
        contentVariants: enrichAndSortVariants(rawVariants, baseScore, brainRegions, goal),
        optimizationGoal: goal,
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

/**
 * Pre-fetch a URL's content server-side so Modal/TRIBE never has to
 * download from cloud-blocked origins.
 *
 * - text content_type: scrape the page, encode as UTF-8 .txt bytes
 * - video/audio/image content_type: stream-download with 30s timeout / 50 MB cap
 * - Returns null (not base64) if the URL is null or download fails (caller falls back gracefully)
 */
async function prefetchUrlAsBase64(url: string | null, contentType: string): Promise<string | null> {
  if (!url) return null;

  try {
    if (contentType === "text") {
      const { scrapeBusinessContext: scrape } = await import("../lib/urlScraper");
      const ctx = await scrape(url);
      const text = ctx.businessSummary || ctx.bodyTextSnippet || url;
      const buf = Buffer.from(text, "utf8");
      console.log(`[simulate] Pre-fetched text URL (${buf.length} bytes) for TRIBE: ${url}`);
      return buf.toString("base64");
    }

    // video / audio / image — stream-download with 30s timeout and 50 MB cap
    const MAX_BYTES = 50 * 1024 * 1024;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!resp.ok || !resp.body) {
        console.warn(`[simulate] Pre-fetch URL ${url} returned HTTP ${resp.status} — sending url fallback`);
        return null;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      const reader = resp.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_BYTES) {
          console.warn(`[simulate] Pre-fetch URL ${url} exceeded 50 MB cap — truncating`);
          chunks.push(Buffer.from(value));
          break;
        }
        chunks.push(Buffer.from(value));
      }
      const buf = Buffer.concat(chunks);
      console.log(`[simulate] Pre-fetched ${contentType} URL (${(buf.length / 1024 / 1024).toFixed(1)} MB) for TRIBE: ${url}`);
      return buf.toString("base64");
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[simulate] prefetchUrlAsBase64 failed for ${url}: ${msg} — sending null`);
    return null;
  }
}

async function callModalServices(
  upload: UploadRecord,
  onStatus?: (status: string, progress: number, step: string) => Promise<void>,
): Promise<Record<string, unknown>> {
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
    : await prefetchUrlAsBase64(upload.url ?? null, upload.contentType);

  const payload = {
    file_b64,
    url: null,
    content_type: upload.contentType,
  };

  // Stage 1: TRIBE v2 cortical encoding
  // Timeout: 600s — GPU cold-start (~2–4 min) + model load (~1–3 min) + inference
  await onStatus?.("running_tribe", 20, "TRIBE v2: Encoding cortical surface via Modal GPU…");
  let tribeData: Record<string, unknown>;
  const tribeStart = Date.now();
  try {
    console.log(`[Modal] Calling TRIBE v2 at ${tribeEndpoint} (timeout 600s)…`);
    const tribeRes = await axios.post(tribeEndpoint, payload, { headers, timeout: 600_000 });
    console.log(`[Modal] TRIBE v2 responded in ${((Date.now() - tribeStart) / 1000).toFixed(1)}s — HTTP ${tribeRes.status}`);
    tribeData = tribeRes.data as Record<string, unknown>;
  } catch (err: unknown) {
    const axErr = err as { response?: { status?: number; data?: unknown } };
    const status = axErr?.response?.status;
    const msg = err instanceof Error ? err.message : String(err);
    const responseBody = axErr?.response?.data
      ? JSON.stringify(axErr.response.data).slice(0, 800)
      : "(no body)";
    console.error(
      `[Modal] TRIBE v2 FAILED after ${((Date.now() - tribeStart) / 1000).toFixed(1)}s — ${status ? `HTTP ${status} ` : ""}${msg}\n  Response body: ${responseBody}`
    );
    throw new Error(
      `TRIBE v2 (Modal) failed${status ? ` [HTTP ${status}]` : ""} at ${tribeEndpoint}: ${msg}`
    );
  }

  // Stage 2: MiroFish-Offline swarm simulation (tribe_score is the sequential dependency)
  // Timeout: 240s — cold-start only, no large GPU model to load
  await onStatus?.("running_mirofish", 55, "MiroFish: Running GPU-accelerated multi-agent swarm simulation…");
  let mirofishData: Record<string, unknown>;
  const mirofishPayload = {
    ...payload,
    tribe_score: Number(tribeData.score ?? tribeData.neural_virality_score ?? 70),
    content_description: `${upload.contentType} advertisement`,
  };
  const mirofishStart = Date.now();
  try {
    console.log(`[Modal] Calling MiroFish at ${mirofishEndpoint} (timeout 240s)…`);
    const mirofishRes = await axios.post(mirofishEndpoint, mirofishPayload, { headers, timeout: 240_000 });
    console.log(`[Modal] MiroFish responded in ${((Date.now() - mirofishStart) / 1000).toFixed(1)}s — HTTP ${mirofishRes.status}`);
    mirofishData = mirofishRes.data as Record<string, unknown>;
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[Modal] MiroFish FAILED after ${((Date.now() - mirofishStart) / 1000).toFixed(1)}s — ${status ? `HTTP ${status} ` : ""}${msg}`);
    throw new Error(
      `MiroFish-Offline (Modal) failed${status ? ` [HTTP ${status}]` : ""} at ${mirofishEndpoint}: ${msg}`
    );
  }

  // Stage 3: AutoResearch optimization (neural_score + MiroFish outputs are sequential deps)
  // Timeout: 240s — cold-start only, no large GPU model to load
  await onStatus?.("running_autoresearch", 80, "AutoResearch: Running GPU optimization experiment loop…");
  const swarmReactions = (mirofishData as { swarm_personas?: unknown[] }).swarm_personas ?? [];
  const autoPayload = {
    content_type: upload.contentType,
    neural_score: Number(tribeData.score ?? tribeData.neural_virality_score ?? 70),
    virality_velocity: Number((mirofishData as { virality_velocity?: number }).virality_velocity ?? 0.5),
    share_probability: Number((mirofishData as { share_probability?: number }).share_probability ?? 0.4),
    swarm_reactions: swarmReactions,
    num_variants: 3,
  };
  let autoData: Record<string, unknown>;
  const autoStart = Date.now();
  try {
    console.log(`[Modal] Calling AutoResearch at ${autoresearchEndpoint} (timeout 240s)…`);
    const autoRes = await axios.post(autoresearchEndpoint, autoPayload, { headers, timeout: 240_000 });
    console.log(`[Modal] AutoResearch responded in ${((Date.now() - autoStart) / 1000).toFixed(1)}s — HTTP ${autoRes.status}`);
    autoData = autoRes.data as Record<string, unknown>;
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[Modal] AutoResearch FAILED after ${((Date.now() - autoStart) / 1000).toFixed(1)}s — ${status ? `HTTP ${status} ` : ""}${msg}`);
    throw new Error(
      `AutoResearch (Modal) failed${status ? ` [HTTP ${status}]` : ""} at ${autoresearchEndpoint}: ${msg}`
    );
  }

  // Normalise MiroFish swarm_personas → frontend schema {name, age, archetype, shareProb, reaction}.
  // MiroFish returns: {persona, platform, share_probability, sentiment}
  // Frontend Result.tsx expects: {name, age, archetype, shareProb, reaction}
  type RawSwarmPersona = {
    persona?: string;
    platform?: string;
    share_probability?: number;
    sentiment?: string;
    // passthrough if already normalised
    name?: string;
    age?: number;
    archetype?: string;
    shareProb?: number;
    reaction?: string;
  };
  const rawPersonas: RawSwarmPersona[] = (mirofishData as { swarm_personas?: RawSwarmPersona[] }).swarm_personas ?? [];
  const sentimentReactions: Record<string, string[]> = {
    positive: [
      "This is exactly what I needed to see!", "I'm sharing this immediately.", "Genuinely impressed — this hits different.",
      "Can't stop rewatching this.", "This brand just earned a loyal customer.",
    ],
    neutral: [
      "Interesting concept, I'll think about it.", "Not bad — might check out their site.", "Has potential, just not for me right now.",
      "Could be something here, will revisit.", "Solid execution, not overly excited.",
    ],
    negative: [
      "Doesn't resonate with me at all.", "I've seen this kind of thing before.", "Skipping — not my vibe.",
      "Not compelling enough to share.", "Feels generic — nothing new here.",
    ],
  };
  const ARCHETYPE_AGES: Record<string, number> = {
    "Tech Early Adopter": 28, "Gen-Z Creator": 21, "Urban Professional": 34,
    "Skeptical Parent": 42, "Gaming Streamer": 25, "Fashion Blogger": 27,
    "Deal Hunter": 33, "College Student": 20, "Fitness Enthusiast": 29,
    "Eco-Conscious Millennial": 31, "Small Business Owner": 38, "Political Activist": 26,
    "Health Professional": 35, "Rural Traditionalist": 52, "Food and Culture Writer": 30,
    "Crypto Native": 27, "Sports Fan": 32, "DIY Maker": 40,
    "Baby Boomer Executive": 58, "Suburban Parent": 44,
  };
  function pickRandom<T>(arr: T[], seed: number): T {
    return arr[Math.abs(seed) % arr.length];
  }
  const swarmPersonas = rawPersonas.map((p, i) => {
    if (p.name && p.shareProb !== undefined) return p; // already normalised
    const sentiment = p.sentiment ?? "neutral";
    const reactionPool = sentimentReactions[sentiment] ?? sentimentReactions.neutral;
    const archetype = p.persona ?? "Social User";
    return {
      name: `Agent-${String(i + 1).padStart(3, "0")}`,
      age: ARCHETYPE_AGES[archetype] ?? 30,
      archetype,
      shareProb: Number(p.share_probability ?? 0.4),
      reaction: pickRandom(reactionPool, i * 7 + 3),
    };
  });
  const avgShareProb = swarmPersonas.reduce((s: number, p) => s + Number((p as { shareProb: number }).shareProb ?? 0.4), 0) / Math.max(swarmPersonas.length, 1);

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
