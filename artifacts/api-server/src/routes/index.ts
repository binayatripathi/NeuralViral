import { Router, type IRouter, type Request, type Response } from "express";
import { authRouter } from "./auth";
import { stripeRouter } from "./stripe";
import { simulateRouter } from "./simulate";
import { compareRouter } from "./compare";
import { postizRouter, pollPublishedPosts } from "./postiz";
import { videosRouter } from "./videos";
import storageRouter from "./storage";
import { videoGenerateRouter } from "./videoGenerate";
import { db, simulationsTable, uploadsTable, type Simulation } from "@workspace/db";
import { eq, or } from "drizzle-orm";

// Simple in-memory TTL cache for hot endpoints
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

function makeCache<T>(ttlMs: number) {
  const store = new Map<string, CacheEntry<T>>();
  return {
    get(key: string): T | undefined {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key: string, value: T): void {
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
    },
  };
}

const gpuStatusCache = makeCache<object>(30_000);

const router: IRouter = Router();

// Health check
router.get("/healthz", (_req, res) => {
  res.json({ status: "ok" });
});

// Auth routes (login, callback, logout, user) — all prefixed with /auth
router.use("/auth", authRouter);

// Mobile-auth routes: authRouter internally handles /mobile-auth/* paths.
// Mount at "/" so /mobile-auth/token-exchange and /mobile-auth/logout resolve correctly.
router.use("/mobile-auth", (req, res, next) => {
  req.url = "/mobile-auth" + req.url;
  authRouter(req, res, next);
});

// Stripe routes — also at /stripe for primary access
router.use("/stripe", stripeRouter);
// Checkout and subscription aliases mount the stripe router at root so
// paths like /checkout and /subscription match its handlers directly.
router.use("/", stripeRouter);

// Simulation routes (upload, simulate, simulations, usage)
router.use("/", simulateRouter);

// Comparison routes
router.use("/", compareRouter);

// Postiz publishing routes
router.use("/", postizRouter);

// Videos routes (list, render marketing videos)
router.use("/", videosRouter);

// Object storage routes (upload URL, serve objects)
router.use("/", storageRouter);

// Video generation routes (Veo 3 prompt builder + SSE generation stream)
router.use("/", videoGenerateRouter);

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

  // Expose uploadId only when the simulation has a locally stored file (not URL-only or demo)
  const hasUploadedFile = !!(upload?.filePath && upload.filePath.length > 0);
  // mediaType is the enum value ("image" | "video") for frontend type-checking
  const mediaType = hasUploadedFile ? (upload?.contentType ?? null) : null;

  res.json({
    id: sim.id,
    status: sim.status,
    createdAt: sim.createdAt.toISOString(),
    contentType: upload?.contentType ?? "unknown",
    filename: upload?.filename ?? null,
    url: upload?.url ?? null,
    uploadId: hasUploadedFile ? sim.uploadId : null,
    mediaType,
    shareToken: sim.shareToken ?? null,
    result: sim.result ?? null,
  });
});

// GET /api/gpu-status — check inference mode availability
// Probes the actual deployed Modal service endpoints (TRIBE, MiroFish, AutoResearch)
// to determine real GPU availability — not a generic modal.run/health check.
router.get("/gpu-status", async (_req: Request, res: Response) => {
  const cached = gpuStatusCache.get("gpu-status");
  if (cached) {
    res.json(cached);
    return;
  }

  const modalConfigured = Boolean(process.env.MODAL_TOKEN_ID);
  const aiIntegrationsConfigured = Boolean(process.env.AI_INTEGRATIONS_OPENAI_BASE_URL);

  let available = false;
  let mode: "gpu" | "ai-integrations" | "demo" = "demo";
  let provider: string | null = null;

  if (modalConfigured) {
    // Each Modal service has a dedicated health function at a separate URL.
    // Use TRIBE_HEALTH_URL / MIROFISH_HEALTH_URL / AUTORESEARCH_HEALTH_URL when set.
    // Fall back to a lightweight GET on the predict endpoint URL if health URLs are absent.
    const tribeHealthUrl = process.env.TRIBE_HEALTH_URL ?? process.env.TRIBE_ENDPOINT_URL ?? null;
    const mirofishHealthUrl = process.env.MIROFISH_HEALTH_URL ?? process.env.MIROFISH_ENDPOINT_URL ?? null;
    const autoresearchHealthUrl = process.env.AUTORESEARCH_HEALTH_URL ?? process.env.AUTORESEARCH_ENDPOINT_URL ?? null;

    // Prefer the TRIBE health URL as the primary probe target.
    const probeUrl = tribeHealthUrl ?? mirofishHealthUrl ?? autoresearchHealthUrl;

    if (!probeUrl) {
      // MODAL_TOKEN_ID is set but no service endpoint URLs configured yet —
      // treat as gpu-pending rather than erroneously reporting gpu or demo mode.
      mode = "demo";
      provider = null;
    } else {
      try {
        // Health URLs point directly to the health function endpoint (GET /), not /health suffix.
        const resp = await fetch(probeUrl, { signal: AbortSignal.timeout(5000) });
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

  const result = { available, mode, provider };
  gpuStatusCache.set("gpu-status", result);
  res.json(result);
});

// SSE: live simulation status stream
// GET /api/simulations/:id/stream
// Streams status updates every 1.5s until completed/failed (or timeout at 780s).
// A comment-line heartbeat is sent every 15s to prevent proxy/browser connection drops
// during the TRIBE v2 cold-start window (can take up to 5+ min on first call).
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

    // 780s = 13 min: covers the full sequential worst-case pipeline duration
    // (360s TRIBE v2 cold-start + 180s MiroFish + 180s AutoResearch = 720s max) with 60s margin.
    const MAX_MS = 780_000;
    const POLL_MS = 1_500;
    const HEARTBEAT_MS = 15_000;
    const deadline = Date.now() + MAX_MS;

    const sendEvent = (data: object) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    // SSE comment-line ping — keeps the connection alive through proxies and browsers
    // that would otherwise close an idle connection after ~30s.
    const heartbeatInterval = setInterval(() => {
      if (!res.writableEnded) {
        res.write(`: heartbeat\n\n`);
      }
    }, HEARTBEAT_MS);

    const cleanup = () => {
      clearInterval(heartbeatInterval);
      if (!res.writableEnded) res.end();
    };

    const poll = async () => {
      const [sim] = await db
        .select()
        .from(simulationsTable)
        .where(eq(simulationsTable.id, simId));

      if (!sim) {
        sendEvent({ error: "Not found" });
        cleanup();
        return;
      }

      // IDOR: only owner or demo sims
      const isDemo = sim.isDemo === "true";
      if (!isDemo && sim.userId !== (req.user?.id ?? null)) {
        sendEvent({ error: "Forbidden" });
        cleanup();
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
        cleanup();
        return;
      }

      if (Date.now() >= deadline) {
        sendEvent({ error: "Stream timeout — poll /status instead" });
        cleanup();
        return;
      }

      setTimeout(() => {
        if (!res.writableEnded) poll().catch(() => cleanup());
      }, POLL_MS);
    };

    req.on("close", () => cleanup());
    poll().catch(() => cleanup());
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

// Start background Postiz analytics poller — runs every 15 minutes
const POLL_INTERVAL_MS = 15 * 60 * 1000;
setInterval(() => {
  pollPublishedPosts().catch((err) =>
    console.error("[PostizPoller] Interval error:", err),
  );
}, POLL_INTERVAL_MS);

export default router;
