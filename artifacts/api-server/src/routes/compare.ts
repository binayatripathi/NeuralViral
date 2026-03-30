import { Router, type Request, type Response } from "express";
import { db, simulationsTable, uploadsTable, usersTable, comparisonSessionsTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

export const compareRouter = Router();

compareRouter.post("/compare", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required to run comparisons" });
    return;
  }

  try {
    const body = req.body as { uploadIds: string[]; labels?: string[] };
    const { uploadIds, labels } = body;

    if (!Array.isArray(uploadIds) || uploadIds.length < 2 || uploadIds.length > 3) {
      res.status(400).json({ error: "Provide 2 or 3 uploadIds to compare" });
      return;
    }

    const uploads = await db
      .select()
      .from(uploadsTable)
      .where(inArray(uploadsTable.id, uploadIds));

    if (uploads.length !== uploadIds.length) {
      res.status(404).json({ error: "One or more uploads not found" });
      return;
    }

    for (const upload of uploads) {
      if (upload.userId !== req.user!.id) {
        res.status(403).json({ error: "You do not own all provided uploads" });
        return;
      }
    }

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.user!.id));

    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const simulations = await Promise.all(
      uploadIds.map(async (uploadId) => {
        const [sim] = await db
          .insert(simulationsTable)
          .values({
            userId: req.user!.id,
            uploadId,
            status: "pending",
            progress: 0,
            isDemo: "false",
          })
          .returning();
        return sim;
      }),
    );

    const simulationIds = simulations.map((s) => s.id);

    const [session] = await db
      .insert(comparisonSessionsTable)
      .values({
        userId: req.user!.id,
        simulationIds,
        labels: labels ?? null,
      })
      .returning();

    const { runSimulationPipelineExport } = await import("./simulate");
    simulations.forEach((sim) => {
      runSimulationPipelineExport(sim.id, sim.uploadId).catch((err) => {
        console.error(`[Compare] Simulation ${sim.id} pipeline error:`, err);
      });
    });

    res.json({
      comparisonId: session.id,
      simulationIds,
      status: "pending",
    });
  } catch (err) {
    console.error("Compare error:", err);
    res.status(500).json({ error: "Failed to start comparison" });
  }
});

compareRouter.get("/compare/:id", async (req: Request, res: Response) => {
  const compId = String(req.params.id);

  try {
    const [session] = await db
      .select()
      .from(comparisonSessionsTable)
      .where(eq(comparisonSessionsTable.id, compId));

    if (!session) {
      res.status(404).json({ error: "Comparison session not found" });
      return;
    }

    if (session.userId !== (req.user?.id ?? null)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const simulationIds = session.simulationIds as string[];
    const labels = (session.labels ?? null) as string[] | null;

    const sims = await db
      .select()
      .from(simulationsTable)
      .where(inArray(simulationsTable.id, simulationIds));

    const uploadIds = [...new Set(sims.map((s) => s.uploadId))];
    const uploads =
      uploadIds.length > 0
        ? await db.select().from(uploadsTable).where(inArray(uploadsTable.id, uploadIds))
        : [];
    const uploadMap = new Map(uploads.map((u) => [u.id, u]));
    const simMap = new Map(sims.map((s) => [s.id, s]));

    const videos = simulationIds.map((simId, idx) => {
      const sim = simMap.get(simId);
      const upload = sim ? uploadMap.get(sim.uploadId) : null;
      return {
        simulationId: simId,
        label: labels?.[idx] ?? `Video ${idx + 1}`,
        status: sim?.status ?? "unknown",
        progress: sim?.progress ?? 0,
        currentStep: sim?.currentStep ?? null,
        result: sim?.status === "completed" ? sim.result : null,
        url: upload?.url ?? null,
        filename: upload?.filename ?? null,
        contentType: upload?.contentType ?? "unknown",
      };
    });

    const allCompleted = videos.every((v) => v.status === "completed");
    const anyFailed = videos.some((v) => v.status === "failed");
    const overallStatus = anyFailed
      ? "partial"
      : allCompleted
        ? "completed"
        : "running";

    res.json({
      comparisonId: compId,
      status: overallStatus,
      videos,
    });
  } catch (err) {
    console.error("Get comparison error:", err);
    res.status(500).json({ error: "Failed to get comparison" });
  }
});
