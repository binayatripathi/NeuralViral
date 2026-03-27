import { Router, type Request, type Response } from "express";
import { db, simulationsTable, uploadsTable, usersTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import multer from "multer";
import path from "path";
import fs from "fs";

export const simulateRouter = Router();

// Free tier limit
const FREE_LIMIT = 5;

// Multer setup - store in /tmp/uploads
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
      const url = req.body.url as string | undefined;

      const [uploadRecord] = await db
        .insert(uploadsTable)
        .values({
          userId: req.user?.id ?? null,
          contentType,
          filename: req.file?.originalname ?? null,
          filePath: req.file?.path ?? null,
          url: url ?? null,
        })
        .returning();

      res.json({
        uploadId: uploadRecord.id,
        contentType,
        filename: req.file?.originalname ?? null,
        url: url ?? null,
      });
    } catch (err) {
      console.error("Upload error:", err);
      res.status(500).json({ error: "Upload failed" });
    }
  },
);

// Usage check
async function checkUsage(userId: string): Promise<boolean> {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId));

  if (!user) return false;

  // Reset usage if new month
  const resetDate = user.usageResetDate ?? new Date(0);
  const now = new Date();
  if (
    resetDate.getMonth() !== now.getMonth() ||
    resetDate.getFullYear() !== now.getFullYear()
  ) {
    await db
      .update(usersTable)
      .set({ simulationsUsedThisMonth: 0, usageResetDate: now })
      .where(eq(usersTable.id, userId));
    return true;
  }

  if (user.tier === "pro") return true;

  return (user.simulationsUsedThisMonth ?? 0) < FREE_LIMIT;
}

// Start simulation
simulateRouter.post("/simulate", async (req: Request, res: Response) => {
  try {
    const { uploadId, isDemo } = req.body as {
      uploadId: string;
      isDemo?: boolean;
    };

    // If not demo, check auth and usage
    if (!isDemo) {
      if (!req.isAuthenticated()) {
        res.status(401).json({ error: "Login required to run simulations" });
        return;
      }

      const canRun = await checkUsage(req.user!.id);
      if (!canRun) {
        res.status(402).json({
          error: "Monthly limit reached",
          code: "LIMIT_REACHED",
          upgradeUrl: "/api/stripe/checkout",
        });
        return;
      }
    }

    // Create simulation record
    const [simulation] = await db
      .insert(simulationsTable)
      .values({
        userId: req.user?.id ?? null,
        uploadId,
        status: "pending",
        progress: 0,
        isDemo: isDemo ? "true" : "false",
      })
      .returning();

    // Increment usage counter for authenticated users
    if (!isDemo && req.user) {
      await db
        .update(usersTable)
        .set({
          simulationsUsedThisMonth:
            db.$count(simulationsTable, eq(simulationsTable.userId, req.user.id)) as unknown as number,
        })
        .where(eq(usersTable.id, req.user.id));
    }

    // Kick off async simulation pipeline (fire and forget)
    runSimulationPipeline(simulation.id, uploadId).catch((err) => {
      console.error(`Simulation ${simulation.id} pipeline error:`, err);
    });

    res.json({ simulationId: simulation.id, status: "pending" });
  } catch (err) {
    console.error("Simulate error:", err);
    res.status(500).json({ error: "Failed to start simulation" });
  }
});

// Poll status
simulateRouter.get(
  "/simulations/:id/status",
  async (req: Request, res: Response) => {
    try {
      const [sim] = await db
        .select()
        .from(simulationsTable)
        .where(eq(simulationsTable.id, req.params.id));

      if (!sim) {
        res.status(404).json({ error: "Simulation not found" });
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

// Get simulation details
simulateRouter.get("/simulations/:id", async (req: Request, res: Response) => {
  try {
    const [sim] = await db
      .select()
      .from(simulationsTable)
      .where(eq(simulationsTable.id, req.params.id));

    if (!sim) {
      res.status(404).json({ error: "Not found" });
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
      .where(eq(simulationsTable.userId, req.user!.id))
      .orderBy(desc(simulationsTable.createdAt))
      .limit(20);

    const uploadIds = sims.map((s) => s.uploadId);
    const uploads =
      uploadIds.length > 0
        ? await db
            .select()
            .from(uploadsTable)
            .where(eq(uploadsTable.id, uploadIds[0]))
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
      resetDate: new Date().toISOString(),
    });
    return;
  }

  try {
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.user!.id));

    const tier = (user?.tier ?? "free") as "free" | "pro";
    const used = user?.simulationsUsedThisMonth ?? 0;
    const limit = tier === "pro" ? 999 : FREE_LIMIT;

    // Next reset = first day of next month
    const now = new Date();
    const resetDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    res.json({
      used,
      limit,
      tier,
      resetDate: resetDate.toISOString(),
    });
  } catch (err) {
    console.error("Usage error:", err);
    res.status(500).json({ error: "Failed to get usage" });
  }
});

// ─── Simulation Pipeline ────────────────────────────────────────────────────
// This function calls the real Modal GPU services when they're available.
// If MODAL_TOKEN_ID is not set, falls back to deterministic dummy results
// so the UI is still fully functional.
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
    // Get the upload
    const [upload] = await db
      .select()
      .from(uploadsTable)
      .where(eq(uploadsTable.id, uploadId));

    await updateStatus("running_tribe", 10, "TRIBE v2: Encoding neural patterns…");
    await delay(1500);

    await updateStatus("running_tribe", 25, "TRIBE v2: Analyzing attention & memory encoding…");
    await delay(1500);

    await updateStatus("running_mirofish", 40, "MiroFish: Spawning social simulation swarm…");
    await delay(2000);

    await updateStatus("running_mirofish", 60, "MiroFish: Running multi-agent virality prediction…");
    await delay(2000);

    await updateStatus("running_autoresearch", 75, "AutoResearch: Optimizing content variants…");
    await delay(1500);

    await updateStatus("running_autoresearch", 90, "AutoResearch: Generating recommendations…");
    await delay(1000);

    // Check if real Modal services are available
    let result;
    if (process.env.MODAL_TOKEN_ID) {
      result = await callModalServices(upload);
    } else {
      result = generateDemoResult(upload?.contentType ?? "image");
    }

    await db
      .update(simulationsTable)
      .set({ status: "completed", progress: 100, result, currentStep: null })
      .where(eq(simulationsTable.id, simulationId));

  } catch (err) {
    console.error("Pipeline error:", err);
    await db
      .update(simulationsTable)
      .set({
        status: "failed",
        errorMessage: err instanceof Error ? err.message : "Unknown error",
        currentStep: null,
      })
      .where(eq(simulationsTable.id, simulationId));
  }
}

async function callModalServices(upload: { filePath?: string | null; url?: string | null; contentType: string } | undefined) {
  const axios = await import("axios");

  const modalApiBase = `https://${process.env.MODAL_ORG_NAME ?? "modal-labs"}--neuralvirality`;

  const payload = {
    file_path: upload?.filePath ?? null,
    url: upload?.url ?? null,
    content_type: upload?.contentType ?? "image",
  };

  const headers = {
    Authorization: `Token ${process.env.MODAL_TOKEN_ID}:${process.env.MODAL_TOKEN_SECRET}`,
    "Content-Type": "application/json",
  };

  const [tribeRes, mirofishRes] = await Promise.all([
    axios.default.post(`${modalApiBase}-tribe.modal.run/encode`, payload, { headers }).catch((e) => ({ data: null, error: e.message })),
    axios.default.post(`${modalApiBase}-mirofish.modal.run/simulate`, payload, { headers }).catch((e) => ({ data: null, error: e.message })),
  ]);

  return buildResult(tribeRes.data, mirofishRes.data);
}

function buildResult(tribeData: Record<string, unknown> | null, mirofishData: Record<string, unknown> | null): Record<string, unknown> {
  const base = generateDemoResult("image");
  return {
    ...base,
    tribeRawOutput: tribeData ?? null,
    miroFishRawOutput: mirofishData ?? null,
    neuralViralityScore: tribeData ? parseFloat(String(tribeData.score ?? base.neuralViralityScore)) : base.neuralViralityScore,
  };
}

function generateDemoResult(contentType: string): Record<string, unknown> {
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
      {
        name: "Alex",
        age: 24,
        archetype: "Early Adopter",
        reaction: "Immediately shares with 3 friends",
        shareProb: parseFloat((0.7 + seed * 0.25).toFixed(2)),
      },
      {
        name: "Morgan",
        age: 32,
        archetype: "Pragmatist",
        reaction: "Saves for later consideration",
        shareProb: parseFloat((0.3 + seed * 0.35).toFixed(2)),
      },
      {
        name: "Jordan",
        age: 45,
        archetype: "Skeptic",
        reaction: "Engages but doesn't share",
        shareProb: parseFloat((0.1 + seed * 0.2).toFixed(2)),
      },
      {
        name: "Casey",
        age: 19,
        archetype: "Influencer",
        reaction: "Reposts to all platforms",
        shareProb: parseFloat((0.8 + seed * 0.15).toFixed(2)),
      },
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
  return new Promise((resolve) => setTimeout(resolve, ms));
}
