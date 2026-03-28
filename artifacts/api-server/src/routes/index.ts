import { Router, type IRouter, type Request, type Response } from "express";
import { authRouter } from "./auth";
import { stripeRouter } from "./stripe";
import { simulateRouter } from "./simulate";
import { db, simulationsTable, uploadsTable, type Simulation } from "@workspace/db";
import { eq, or } from "drizzle-orm";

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

// GET /api/results/:id — result endpoint supporting:
//   1. Owner access (authenticated user owns the simulation)
//   2. Demo simulations (public, no auth required)
//   3. Token-based sharing: ?token=<shareToken> (public, no auth required)
router.get("/results/:id", async (req: Request, res: Response) => {
  const simId = String(req.params.id);
  const tokenParam = typeof req.query.token === "string" ? req.query.token : null;

  const rows = await db
    .select()
    .from(simulationsTable)
    .leftJoin(uploadsTable, eq(simulationsTable.uploadId, uploadsTable.id))
    .where(eq(simulationsTable.id, simId));

  if (rows.length === 0) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  const { simulations: sim, uploads: upload } = rows[0];

  const isDemo = sim.isDemo === "true";
  const isOwner = sim.userId === (req.user?.id ?? null) && req.user?.id != null;
  const hasValidToken = tokenParam != null && tokenParam === sim.shareToken;

  if (!isDemo && !isOwner && !hasValidToken) {
    res.status(403).json({ error: "Forbidden. Provide a valid share token or log in." });
    return;
  }

  res.json({
    id: sim.id,
    status: sim.status,
    createdAt: sim.createdAt.toISOString(),
    contentType: upload?.contentType ?? "unknown",
    filename: upload?.filename ?? null,
    url: upload?.url ?? null,
    shareToken: sim.shareToken ?? null,
    result: sim.result ?? null,
  });
});

// GET /api/gpu-status — check inference mode availability
// Probes the actual deployed Modal service endpoints (TRIBE, MiroFish, AutoResearch)
// to determine real GPU availability — not a generic modal.run/health check.
router.get("/gpu-status", async (_req: Request, res: Response) => {
  const modalConfigured = Boolean(process.env.MODAL_TOKEN_ID);
  const aiIntegrationsConfigured = Boolean(process.env.AI_INTEGRATIONS_OPENAI_BASE_URL);

  let available = false;
  let mode: "gpu" | "ai-integrations" | "demo" = "demo";
  let provider: string | null = null;

  if (modalConfigured) {
    // Probe the actual deployed TRIBE v2 endpoint (primary service) for a real health check.
    // Falls back to MiroFish, then AutoResearch if TRIBE_ENDPOINT_URL is not configured.
    const tribeUrl = process.env.TRIBE_ENDPOINT_URL;
    const mirofishUrl = process.env.MIROFISH_ENDPOINT_URL;
    const autoresearchUrl = process.env.AUTORESEARCH_ENDPOINT_URL;
    const probeUrl = tribeUrl ?? mirofishUrl ?? autoresearchUrl;

    if (!probeUrl) {
      // MODAL_TOKEN_ID is set but no service endpoint URLs configured yet —
      // treat as gpu-pending rather than erroneously reporting gpu or demo mode.
      mode = "demo";
      provider = null;
    } else {
      try {
        const resp = await fetch(`${probeUrl}/health`, { signal: AbortSignal.timeout(5000) });
        if (resp.ok) {
          available = true;
          mode = "gpu";
          provider = "Modal Labs";
        } else {
          // Modal endpoint reachable but unhealthy — report unavailable GPU
          available = false;
          mode = "gpu";
          provider = "Modal Labs (unhealthy)";
        }
      } catch {
        // Endpoint unreachable (cold start / network timeout) — still GPU mode, just offline
        available = false;
        mode = "gpu";
        provider = "Modal Labs (offline/cold-start)";
      }
    }
  } else if (aiIntegrationsConfigured && process.env.AI_INTEGRATIONS_DEV === "true") {
    // LLM approximation path — only available when explicitly enabled for dev/staging
    available = true;
    mode = "ai-integrations";
    provider = "Replit AI Integrations (OpenAI) [dev]";
  } else if (process.env.DEMO_MODE === "true") {
    // Demo mode is only "available" when explicitly opted in via DEMO_MODE=true
    available = true;
    mode = "demo";
    provider = null;
  } else {
    // No backend configured and DEMO_MODE not set — simulate will hard-fail.
    // Reflect this as unavailable so UI can surface a clear configuration error.
    available = false;
    mode = "demo";
    provider = null;
  }

  res.json({ available, mode, provider });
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

// GET /api/simulations/:id/status — polling endpoint for SSE fallback
// Used by frontend when SSE times out or disconnects before completion.
// Returns current simulation state in the same shape as SSE events.
router.get(
  "/simulations/:id/status",
  async (req: Request, res: Response) => {
    const simId = String(req.params.id);

    const { db, simulationsTable } = await import("@workspace/db");
    const { eq } = await import("drizzle-orm");

    const [sim] = await db
      .select()
      .from(simulationsTable)
      .where(eq(simulationsTable.id, simId));

    if (!sim) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const isDemo = sim.isDemo === "true";
    const tokenParam = typeof req.query.token === "string" ? req.query.token : null;
    const isOwner = sim.userId === (req.user?.id ?? null) && req.user?.id != null;
    const hasValidToken = tokenParam != null && tokenParam === sim.shareToken;

    if (!isDemo && !isOwner && !hasValidToken) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    res.json({
      simulationId: sim.id,
      status: sim.status,
      progress: sim.progress ?? 0,
      currentStep: sim.currentStep ?? null,
      result: sim.status === "completed" ? sim.result : null,
      error: sim.status === "failed" ? (sim.errorMessage ?? "Unknown error") : null,
    });
  },
);

export default router;
