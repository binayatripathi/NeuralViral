import { Router, type IRouter, type Request, type Response } from "express";
import { authRouter } from "./auth";
import { stripeRouter } from "./stripe";
import { simulateRouter } from "./simulate";

const router: IRouter = Router();

// Health check
router.get("/healthz", (_req, res) => {
  res.json({ status: "ok" });
});

// Auth routes (login, callback, logout, user) — all prefixed with /auth
router.use("/auth", authRouter);

// Mobile-auth routes at the path the OpenAPI spec defines (/mobile-auth/*)
// authRouter handles them at /mobile-auth/* internally, so we forward here too
router.post("/mobile-auth/token-exchange", (req: Request, res: Response) => {
  req.url = "/mobile-auth/token-exchange";
  authRouter(req, res, () => res.status(404).json({ error: "Not found" }));
});
router.post("/mobile-auth/logout", (req: Request, res: Response) => {
  req.url = "/mobile-auth/logout";
  authRouter(req, res, () => res.status(404).json({ error: "Not found" }));
});

// Stripe routes — primary prefix is /stripe
router.use("/stripe", stripeRouter);

// Stripe route aliases for backwards compatibility (/checkout, /subscription)
router.post("/checkout", (req: Request, res: Response) => {
  req.url = "/checkout";
  stripeRouter(req, res, () => res.status(404).json({ error: "Not found" }));
});
router.get("/subscription", (req: Request, res: Response) => {
  req.url = "/subscription";
  stripeRouter(req, res, () => res.status(404).json({ error: "Not found" }));
});

// Simulation routes (upload, simulate, simulations, usage)
router.use("/", simulateRouter);

// /api/results/:id alias for /api/simulations/:id
router.get("/results/:id", (req: Request, res: Response) => {
  req.url = `/simulations/${req.params.id}`;
  simulateRouter(req, res, () => res.status(404).json({ error: "Not found" }));
});

// SSE: live simulation status stream
// GET /api/simulations/:id/stream
// Streams status updates every 1.5s until completed/failed (or timeout at 60s)
router.get(
  "/simulations/:id/stream",
  async (req: Request, res: Response) => {
    const simId = String(req.params.id);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    const { db, simulationsTable } = await import("@workspace/db");
    const { eq } = await import("drizzle-orm");

    const MAX_MS = 60_000;
    const POLL_MS = 1_500;
    const deadline = Date.now() + MAX_MS;

    const sendEvent = (data: object) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    const poll = async () => {
      const [sim] = await db
        .select()
        .from(simulationsTable)
        .where(eq(simulationsTable.id, simId));

      if (!sim) {
        sendEvent({ error: "Not found" });
        res.end();
        return;
      }

      // IDOR: only owner or demo sims
      const isDemo = sim.isDemo === "true";
      if (!isDemo && sim.userId !== (req.user?.id ?? null)) {
        sendEvent({ error: "Forbidden" });
        res.end();
        return;
      }

      sendEvent({
        simulationId: sim.id,
        status: sim.status,
        progress: sim.progress ?? 0,
        currentStep: sim.currentStep ?? null,
        result: sim.status === "completed" ? sim.result : null,
        error: sim.status === "failed" ? (sim.errorMessage ?? "Unknown error") : null,
      });

      if (sim.status === "completed" || sim.status === "failed") {
        res.end();
        return;
      }

      if (Date.now() >= deadline) {
        sendEvent({ error: "Stream timeout — poll /status instead" });
        res.end();
        return;
      }

      setTimeout(() => {
        if (!res.writableEnded) poll().catch(() => res.end());
      }, POLL_MS);
    };

    req.on("close", () => res.end());
    poll().catch(() => res.end());
  },
);

export default router;
