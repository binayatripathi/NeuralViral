import { Router, type Request, type Response } from "express";
import { db, simulationsTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { getUserFingerprint, markSimulationAsWinner } from "../lib/fingerprint";

export const fingerprintRouter = Router();

// GET /api/fingerprint — current Winning Ads Fingerprint for the signed-in user.
fingerprintRouter.get("/fingerprint", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.json({ fingerprint: null });
    return;
  }
  const fp = await getUserFingerprint(req.user.id);
  res.json({ fingerprint: fp });
});

// POST /api/simulations/:id/mark-winner — fold a sim into the user's fingerprint.
fingerprintRouter.post("/simulations/:id/mark-winner", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }
  const result = await markSimulationAsWinner(req.user.id, String(req.params.id));
  if (!result.ok) {
    const status = result.error === "Forbidden" ? 403 : result.error === "Simulation not found" ? 404 : 400;
    res.status(status).json({ error: result.error });
    return;
  }
  res.json({ ok: true, fingerprint: result.fingerprint });
});

// POST /api/simulations/:id/unmark-winner — flip is_winner=false. The
// running-mean fingerprint is not recomputed (it would require keeping
// a per-winner audit log). The flag still drives UI badges and filters.
fingerprintRouter.post("/simulations/:id/unmark-winner", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }
  const simId = String(req.params.id);
  const result = await db
    .update(simulationsTable)
    .set({ isWinner: false })
    .where(and(eq(simulationsTable.id, simId), eq(simulationsTable.userId, req.user.id)))
    .returning({ id: simulationsTable.id });

  if (result.length === 0) {
    res.status(404).json({ error: "Simulation not found" });
    return;
  }
  res.json({ ok: true });
});
