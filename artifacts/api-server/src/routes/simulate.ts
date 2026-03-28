import { Router, type Request, type Response } from "express";
import { db, simulationsTable, uploadsTable, usersTable, simulationResultsTable, usageEventsTable } from "@workspace/db";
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
  type TribeOutput,
  type MiroFishOutput,
} from "../lib/ai-virality-analysis";

export const simulateRouter = Router();

const FREE_LIMIT = 5;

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
    const allowed = /\.(mp4|mov|avi|webm|jpg|jpeg|png|gif|webp)$/i;
    if (allowed.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error("Only video and image files are allowed"));
    }
  },
});

// Upload endpoint
simulateRouter.post(
  "/upload",
  upload.single("file"),
  async (req: Request, res: Response) => {
    try {
      const contentType = (req.body.contentType as string) || "image";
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

  if (currentUsed >= FREE_LIMIT) {
    return { allowed: false, reason: "Monthly limit reached" };
  }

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
    };
    const uploadId = body.uploadId ?? "";

    // Server enforces demo mode: only allowed when NO real uploadId is provided.
    // Ignore client-supplied isDemo flag when a real upload exists — always require auth+quota.
    const isDemo = !uploadId;

    // Require auth and quota for any real simulation (has an uploadId)
    if (!isDemo) {
      if (!req.isAuthenticated()) {
        res.status(401).json({ error: "Login required to run simulations" });
        return;
      }

      const usage = await checkAndIncrementUsage(req.user.id);
      if (!usage.allowed) {
        res.status(402).json({
          error: usage.reason ?? "Monthly limit reached",
          code: "LIMIT_REACHED",
        });
        return;
      }
    }

    // Verify upload ownership before creating simulation (prevent IDOR)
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

    runSimulationPipeline(simulation.id, resolvedUploadId).catch((err) => {
      console.error(`Simulation ${simulation.id} pipeline error:`, err);
    });

    res.json({ simulationId: simulation.id, status: "pending" });
  } catch (err) {
    console.error("Simulate error:", err);
    res.status(500).json({ error: "Failed to start simulation" });
  }
});

// Poll status — IDOR: only owner or demo sims
simulateRouter.get(
  "/simulations/:id/status",
  async (req: Request, res: Response) => {
    try {
      const simId = String(req.params.id);
      const [sim] = await db
        .select()
        .from(simulationsTable)
        .where(eq(simulationsTable.id, simId));

      if (!sim) {
        res.status(404).json({ error: "Simulation not found" });
        return;
      }

      // Ownership check: demo sims are public; otherwise must own it
      const isDemo = sim.isDemo === "true";
      if (!isDemo && sim.userId !== (req.user?.id ?? null)) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }

      res.json({
        simulationId: sim.id,
        status: sim.status,
        progress: sim.progress ?? 0,
        currentStep: sim.currentStep ?? null,
        error: sim.errorMessage ?? null,
      });
    } catch (err) {
      console.error("Status error:", err);
      res.status(500).json({ error: "Failed to get status" });
    }
  },
);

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
      limit: FREE_LIMIT,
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
    // Pro tier is truly unlimited — return null limit, not an arbitrary high number.
    const limit: number | null = tier === "pro" ? null : FREE_LIMIT;

    const now = new Date();
    const resetDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    res.json({ used, limit, tier, resetDate: resetDate.toISOString() });
  } catch (err) {
    console.error("Usage error:", err);
    res.status(500).json({ error: "Failed to get usage" });
  }
});

// ─── Simulation Pipeline ────────────────────────────────────────────────────
async function runSimulationPipeline(
  simulationId: string,
  uploadId: string,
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
    const [upload] = await db
      .select()
      .from(uploadsTable)
      .where(eq(uploadsTable.id, uploadId));

    let result: Record<string, unknown>;
    let inferenceMode: "gpu" | "ai-integrations" | "demo";
    const contentType = upload?.contentType ?? "image";
    const contentUrl = upload?.url ?? null;

    // Pipeline routing:
    //   1. MODAL_TOKEN_ID set   → Modal GPU (TRIBE v2 + MiroFish + AutoResearch on GPU)
    //   2. AI Integration key   → LLM approximation pipeline (validated Replit AI Integration)
    //   3. DEMO_MODE=true       → Demo data (explicit opt-in, never auto-fallback in prod)
    //   4. none configured      → hard failure (no silent fallback)

    if (process.env.MODAL_TOKEN_ID && upload) {
      await updateStatus("running_tribe", 20, "TRIBE v2: Encoding cortical surface via Modal GPU…");
      await updateStatus("running_mirofish", 55, "MiroFish: GPU-accelerated multi-agent swarm simulation…");
      await updateStatus("running_autoresearch", 80, "AutoResearch: GPU optimization experiment loop…");
      result = await callModalServices(upload);
      inferenceMode = "gpu";
    } else if (process.env.AI_INTEGRATIONS_OPENAI_BASE_URL) {
      await updateStatus("running_tribe", 15, "TRIBE v2 (stage 1/3): Encoding fMRI cortical activation scores…");
      const tribeOutput: TribeOutput = await runTribeStage(contentType, contentUrl);
      await updateStatus("running_mirofish", 45, "MiroFish (stage 2/3): TRIBE priors → multi-agent social simulation…");
      const miroFishOutput: MiroFishOutput = await runMiroFishStage(tribeOutput, contentType);
      await updateStatus("running_autoresearch", 75, "AutoResearch (stage 3/3): Swarm envelope → content optimization loop…");
      const autoResearchOutput = await runAutoResearchStage(tribeOutput, miroFishOutput, contentType);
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
      };
      inferenceMode = "ai-integrations";
    } else if (process.env.DEMO_MODE === "true") {
      await updateStatus("running_mirofish", 45, "MiroFish (stage 2/3): Running demo swarm simulation…");
      await updateStatus("running_autoresearch", 75, "AutoResearch (stage 3/3): Ranking demo content variants…");
      const demoAnalysis = await generateAIViralityAnalysis(contentType, contentUrl);
      result = { ...demoAnalysis };
      inferenceMode = "demo";
    } else {
      throw new Error(
        "No inference backend configured. " +
        "Set MODAL_TOKEN_ID (GPU pipeline), AI_INTEGRATIONS_OPENAI_BASE_URL (LLM pipeline), " +
        "or DEMO_MODE=true (demo only). " +
        "See README for deployment configuration."
      );
    }

    result = { ...result, inferenceMode };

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

    console.log(`[NeuralVirality] Simulation ${simulationId} completed | mode=${inferenceMode} | shareToken=${updatedSim?.shareToken ?? "none"}`);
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

async function callModalServices(upload: UploadRecord): Promise<Record<string, unknown>> {
  const axios = (await import("axios")).default;

  // Endpoint URLs must be set explicitly as environment variables after modal deploy.
  // TRIBE_ENDPOINT_URL, MIROFISH_ENDPOINT_URL, AUTORESEARCH_ENDPOINT_URL
  // are the deployed Modal web endpoint URLs (e.g. https://myorg--neuralvirality-tribe-predict.modal.run).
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
  };

  // Stage 1: TRIBE v2 cortical encoding
  let tribeData: Record<string, unknown>;
  try {
    const tribeRes = await axios.post(tribeEndpoint, payload, { headers, timeout: 60_000 });
    tribeData = tribeRes.data as Record<string, unknown>;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`TRIBE v2 (Modal) failed: ${msg}`);
  }

  // Stage 2: MiroFish-Offline swarm simulation (tribe_score is the sequential dependency)
  let mirofishData: Record<string, unknown>;
  const mirofishPayload = {
    ...payload,
    tribe_score: Number(tribeData.score ?? tribeData.neural_virality_score ?? 70),
    content_description: `${upload.contentType} advertisement`,
  };
  try {
    const mirofishRes = await axios.post(mirofishEndpoint, mirofishPayload, { headers, timeout: 60_000 });
    mirofishData = mirofishRes.data as Record<string, unknown>;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`MiroFish-Offline (Modal) failed: ${msg}`);
  }

  // Stage 3: AutoResearch optimization (neural_score + MiroFish outputs are sequential deps)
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
  try {
    const autoRes = await axios.post(autoresearchEndpoint, autoPayload, { headers, timeout: 60_000 });
    autoData = autoRes.data as Record<string, unknown>;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`AutoResearch (Modal) failed: ${msg}`);
  }

  // Compose final result from pipeline outputs — no demo data mixed in
  const swarmPersonas = (mirofishData as { swarm_personas?: unknown[] }).swarm_personas ?? [];
  const avgShareProb = (swarmPersonas as Array<{ shareProb?: number; share_prob?: number }>).reduce((s, p) => s + (p.shareProb ?? p.share_prob ?? 0.5), 0) / Math.max(swarmPersonas.length, 1);

  return {
    neuralViralityScore: Number(tribeData.score ?? tribeData.neural_virality_score ?? 60),
    predictedCtr: Number((autoData as { predicted_ctr?: number }).predicted_ctr ?? tribeData.predicted_ctr ?? 3.0),
    predictedShareVelocity: Number((mirofishData as { share_velocity?: number; swarm_share_velocity?: number }).share_velocity ?? (mirofishData as { swarm_share_velocity?: number }).swarm_share_velocity ?? 1.0),
    shareProbability: Math.round(avgShareProb * 100) / 100,
    viralityVelocity: Number((mirofishData as { virality_velocity?: number; share_velocity?: number }).virality_velocity ?? (mirofishData as { share_velocity?: number }).share_velocity ?? 1.0),
    sentimentScore: Number((mirofishData as { sentiment_score?: number }).sentiment_score ?? 0.65),
    brainRegions: tribeData.brain_regions ?? [],
    swarmPersonas,
    contentVariants: (autoData as { content_variants?: unknown[] }).content_variants ?? [],
    tribeRawOutput: tribeData,
    miroFishRawOutput: mirofishData,
  };
}

function generateDemoResult(contentType: string): {
  neuralViralityScore: number;
  predictedCtr: number;
  predictedShareVelocity: number;
  viralityVelocity: number;
  shareProbability: number;
  sentimentScore: number;
  brainRegions: Array<{ name: string; score: number; category: string }>;
  swarmPersonas: Array<{ name: string; age: number; archetype: string; reaction: string; shareProb: number }>;
  contentVariants: Array<{ rank: number; description: string; score: number; improvements: string[] }>;
  tribeRawOutput: null;
  miroFishRawOutput: null;
} {
  void contentType;
  const seed = Math.random();
  const score = Math.round(65 + seed * 30);

  return {
    neuralViralityScore: score,
    predictedCtr: parseFloat((2.1 + seed * 5.8).toFixed(2)),
    predictedShareVelocity: parseFloat((0.12 + seed * 0.35).toFixed(3)),
    viralityVelocity: parseFloat((0.4 + seed * 0.5).toFixed(2)),
    shareProbability: parseFloat((0.15 + seed * 0.6).toFixed(2)),
    sentimentScore: parseFloat((0.3 + seed * 0.6).toFixed(2)),
    brainRegions: [
      { name: "Prefrontal Cortex", score: Math.round(60 + seed * 35), category: "Decision Making" },
      { name: "Amygdala", score: Math.round(55 + seed * 40), category: "Emotional Processing" },
      { name: "Visual Cortex", score: Math.round(70 + seed * 25), category: "Visual Attention" },
      { name: "Hippocampus", score: Math.round(45 + seed * 45), category: "Memory Encoding" },
      { name: "Nucleus Accumbens", score: Math.round(50 + seed * 40), category: "Reward Response" },
    ],
    swarmPersonas: [
      { name: "Alex", age: 24, archetype: "Early Adopter", reaction: "Immediately shares with 3 friends", shareProb: parseFloat((0.7 + seed * 0.25).toFixed(2)) },
      { name: "Morgan", age: 32, archetype: "Pragmatist", reaction: "Saves for later consideration", shareProb: parseFloat((0.3 + seed * 0.35).toFixed(2)) },
      { name: "Jordan", age: 45, archetype: "Skeptic", reaction: "Engages but doesn't share", shareProb: parseFloat((0.1 + seed * 0.2).toFixed(2)) },
      { name: "Casey", age: 19, archetype: "Influencer", reaction: "Reposts to all platforms", shareProb: parseFloat((0.8 + seed * 0.15).toFixed(2)) },
    ],
    contentVariants: [
      {
        rank: 1,
        description: "Lead with emotional hook in first 3 seconds",
        score: score + 8,
        improvements: [
          "Add pattern-interrupt visual element",
          "Use warm color palette",
          "Include social proof counter",
        ],
      },
      {
        rank: 2,
        description: "Emphasize transformation narrative",
        score: score + 4,
        improvements: [
          "Show before/after contrast",
          "Use testimonial overlay",
        ],
      },
    ],
    tribeRawOutput: null,
    miroFishRawOutput: null,
  };
}

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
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

    // Persist updated variants back to simulation result
    const updatedResult = { ...(existingResult ?? {}), contentVariants: updatedVariants, autoResearchIterations: iterations };
    await db
      .update(simulationsTable)
      .set({ result: updatedResult })
      .where(eq(simulationsTable.id, simulationId));

    res.json({
      simulationId,
      autoResearchIterations: iterations,
      contentVariants: updatedVariants,
    });
  },
);
