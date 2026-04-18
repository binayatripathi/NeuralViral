import { Router, type IRouter, type Request, type Response } from "express";
import { authRouter } from "./auth";
import { stripeRouter } from "./stripe";
import { simulateRouter } from "./simulate";
import { postizRouter, pollPublishedPosts } from "./postiz";
import storageRouter from "./storage";
import { videoGenerateRouter } from "./videoGenerate";
import { creditsRouter } from "./credits";
import { fingerprintRouter } from "./fingerprint";
import { abTestsRouter, pollAbTestDecisions } from "./abTests";
import { db, simulationsTable, uploadsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { buildStoragePlaybackUrl, ObjectStorageService } from "../lib/objectStorage";
import { logger } from "../lib/logger";
import { csrfTokenHandler } from "../middlewares/csrf";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  res.json({ status: "ok" });
});

// CSRF token issuance — the SPA calls this once at startup (and again on a
// 403/EBADCSRFTOKEN) to refresh the double-submit token. The handler sets
// the signed cookie and returns the token body.
router.get("/csrf-token", csrfTokenHandler);

router.use("/auth", authRouter);
router.use("/mobile-auth", (req, res, next) => {
  req.url = "/mobile-auth" + req.url;
  authRouter(req, res, next);
});

// Stripe (subscription endpoints + portal); credits live on a sibling router.
router.use("/stripe", stripeRouter);
router.use("/", stripeRouter);
router.use("/stripe", creditsRouter);
router.use("/", creditsRouter);

router.use("/", simulateRouter);
router.use("/", postizRouter);
router.use("/", storageRouter);
router.use("/", videoGenerateRouter);
router.use("/", fingerprintRouter);
router.use("/", abTestsRouter);

// GET /api/results/:id — supports owner / demo / token-based public sharing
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
    playbackUrl:
      upload?.contentType === "video"
        ? buildStoragePlaybackUrl(upload?.filePath)
        : null,
    shareToken: sim.shareToken ?? null,
    isWinner: sim.isWinner,
    result: sim.result ?? null,
    failureReason: sim.status === "failed" ? (sim.failureReason ?? "unknown") : null,
    errorMessage: sim.status === "failed" ? (sim.errorMessage ?? null) : null,
  });
});

// GET /api/gpu-status — Modal-only signal for the UI banner.
router.get("/gpu-status", async (_req: Request, res: Response) => {
  const modalConfigured = Boolean(
    process.env.MODAL_TOKEN_ID &&
      process.env.TRIBE_ENDPOINT_URL &&
      process.env.MIROFISH_ENDPOINT_URL &&
      process.env.AUTORESEARCH_ENDPOINT_URL,
  );

  if (!modalConfigured) {
    res.json({
      available: false,
      mode: "unavailable",
      provider: null,
      message: "GPU temporarily unavailable — Modal endpoints not configured.",
    });
    return;
  }

  // Probe all three Modal services in parallel. Aggregate availability
  // is only `true` when every service responds OK — a single offline
  // dependency would still 500 the brain-review pipeline, so the UI
  // banner needs to reflect that honestly.
  const probes: Array<{ name: string; url: string | undefined }> = [
    { name: "tribe", url: process.env.TRIBE_HEALTH_URL ?? process.env.TRIBE_ENDPOINT_URL },
    { name: "mirofish", url: process.env.MIROFISH_HEALTH_URL ?? process.env.MIROFISH_ENDPOINT_URL },
    {
      name: "autoresearch",
      url: process.env.AUTORESEARCH_HEALTH_URL ?? process.env.AUTORESEARCH_ENDPOINT_URL,
    },
  ];

  const results = await Promise.all(
    probes.map(async ({ name, url }) => {
      if (!url) return { name, ok: false, reason: "no_url" as const };
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
        return { name, ok: r.ok, status: r.status };
      } catch {
        return { name, ok: false, reason: "offline" as const };
      }
    }),
  );

  const allOk = results.every((r) => r.ok);
  const services = Object.fromEntries(
    results.map((r) => [r.name, { ok: r.ok, ...("reason" in r ? { reason: r.reason } : {}) }]),
  );

  if (allOk) {
    res.json({ available: true, mode: "gpu", provider: "Modal Labs", services });
    return;
  }

  const offline = results.filter((r) => !r.ok).map((r) => r.name);
  res.json({
    available: false,
    mode: "gpu",
    provider: "Modal Labs (degraded)",
    message: `GPU temporarily unavailable — ${offline.join(", ")} cold-start or offline.`,
    services,
  });
});

// SSE: live simulation status stream
router.get("/simulations/:id/stream", async (req: Request, res: Response) => {
  const simId = String(req.params.id);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const MAX_MS = 780_000;
  const POLL_MS = 1_500;
  const HEARTBEAT_MS = 15_000;
  const deadline = Date.now() + MAX_MS;

  const sendEvent = (data: object) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  const heartbeatInterval = setInterval(() => {
    if (!res.writableEnded) res.write(`: heartbeat\n\n`);
  }, HEARTBEAT_MS);

  const cleanup = () => {
    clearInterval(heartbeatInterval);
    if (!res.writableEnded) res.end();
  };

  const poll = async () => {
    const [sim] = await db.select().from(simulationsTable).where(eq(simulationsTable.id, simId));
    if (!sim) {
      sendEvent({ error: "Not found" });
      cleanup();
      return;
    }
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
      failureReason: sim.status === "failed" ? (sim.failureReason ?? "unknown") : null,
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
});

router.get("/simulations/:id/status", async (req: Request, res: Response) => {
  const simId = String(req.params.id);
  const [sim] = await db.select().from(simulationsTable).where(eq(simulationsTable.id, simId));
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
    failureReason: sim.status === "failed" ? (sim.failureReason ?? "unknown") : null,
  });
});

// Background pollers — guarded by Postgres advisory locks so only one
// autoscale instance runs each poller per tick AND a per-process
// `inFlight` flag so a single tick can never overlap with itself if the
// previous run hasn't returned yet (e.g. slow Postiz API). When skipped
// we log at debug to avoid noisy warnings on every tick.
import { runWithAdvisoryLock } from "../lib/advisoryLock";

function makeReentrantInterval(
  name: string,
  lockKey: string,
  intervalMs: number,
  task: () => Promise<unknown>,
): void {
  let inFlight = false;
  setInterval(() => {
    if (inFlight) {
      logger.debug({ poller: name }, "Skipping tick — previous run still in flight");
      return;
    }
    inFlight = true;
    runWithAdvisoryLock(lockKey, task)
      .catch((err) => logger.error({ err, poller: name }, "Poller tick failed"))
      .finally(() => {
        inFlight = false;
      });
  }, intervalMs);
}

const POLL_INTERVAL_MS = 15 * 60 * 1000;
makeReentrantInterval(
  "PostizPoller",
  "neuralviral.postiz_poller",
  POLL_INTERVAL_MS,
  () => pollPublishedPosts(),
);

const AB_POLL_MS = 10 * 60 * 1000;
makeReentrantInterval(
  "AbTestPoller",
  "neuralviral.abtest_poller",
  AB_POLL_MS,
  () => pollAbTestDecisions(),
);

// Storage cleanup: delete public `social-frames/*` JPEG thumbnails older
// than 14 days. Each social-video review writes a fresh batch and those
// thumbnails are only used by the current sim — left alone they would
// grow the public bucket without bound.
const STORAGE_CLEANUP_MS = 6 * 60 * 60 * 1000; // every 6h
const FRAME_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const storageService = new ObjectStorageService();
makeReentrantInterval(
  "PublicFrameCleanup",
  "neuralviral.public_frame_cleanup",
  STORAGE_CLEANUP_MS,
  async () => {
    try {
      const deleted = await storageService.pruneOldPublicAssets({
        subpathPrefix: "social-frames",
        olderThanMs: FRAME_TTL_MS,
      });
      if (deleted > 0) {
        logger.info({ deleted }, "[PublicFrameCleanup] Deleted stale frame thumbnails");
      }
    } catch (err) {
      logger.warn({ err }, "[PublicFrameCleanup] Skipped — storage not configured or unreachable");
    }
  },
);

export default router;
