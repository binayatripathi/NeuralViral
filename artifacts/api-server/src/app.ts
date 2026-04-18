import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import cookieParser from "cookie-parser";
import router from "./routes";
import { logger } from "./lib/logger";
import { WebhookHandlers } from "./webhookHandlers";
import { authMiddleware } from "./middlewares/authMiddleware";
import { csrfGuard } from "./middlewares/csrf";

const app: Express = express();

// Security headers. We disable contentSecurityPolicy here because the SPA
// is served by a separate static artifact — wiring CSP from the API would
// be ineffective. crossOriginResourcePolicy is set to "cross-origin" so
// the browser can pull /api/storage/* assets from the SPA origin.
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
    crossOriginEmbedderPolicy: false,
  }),
);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// CORS: allow the Replit proxy origin (same host, different port), deployed .replit.app
// domains, and any explicitly configured production origin. In development the proxy
// sends requests from the same Replit domain so we match on that pattern.
const ALLOWED_ORIGIN_PATTERNS: Array<RegExp | string> = [
  // Replit workspace proxy — the frontend Vite dev server origin
  /^https?:\/\/.*\.replit\.dev(:\d+)?$/,
  /^https?:\/\/.*\.repl\.co(:\d+)?$/,
  // Deployed .replit.app domains
  /^https:\/\/.*\.replit\.app$/,
  // Explicitly configured production origin
  ...(process.env.PRODUCTION_ORIGIN ? [process.env.PRODUCTION_ORIGIN] : []),
];

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no Origin header (curl, server-to-server, Stripe webhooks)
    if (!origin) return callback(null, true);
    const allowed = ALLOWED_ORIGIN_PATTERNS.some(pattern =>
      typeof pattern === "string" ? pattern === origin : pattern.test(origin)
    );
    if (allowed) {
      callback(null, true);
    } else {
      // Deny by omitting the CORS headers (the browser will block).
      // Don't throw — that turns into a 500 and pollutes logs for what
      // is just a normal cross-origin denial. Server-to-server requests
      // (no Origin) still work because we early-allow above.
      logger.warn({ origin }, "CORS: origin not allowed");
      callback(null, false);
    }
  },
  credentials: true,
}));

// STRIPE WEBHOOK: Must be registered BEFORE express.json() to get raw body
app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  async (req: Request, res: Response) => {
    const signature = req.headers["stripe-signature"] as string;
    if (!signature) {
      res.status(400).json({ error: "Missing stripe-signature header" });
      return;
    }
    try {
      await WebhookHandlers.processWebhook(req.body as Buffer, signature);
      res.json({ received: true });
    } catch (err) {
      logger.error({ err }, "Stripe webhook error");
      res.status(400).json({ error: "Webhook failed" });
    }
  },
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Auth middleware — populates req.user from session cookie
app.use(authMiddleware);

// CSRF guard for state-changing cookie-authenticated routes. Runs after
// auth so we know whether a session cookie is present, but before the
// router so handlers never see a forged request.
app.use(csrfGuard);

app.use("/api", router);

// Last-resort error handler. Express 5 forwards async-throws here. We
// log with full context but only return a generic message to clients so
// internal URLs / stack traces never leak in production responses.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  logger.error({ err, url: req.url, method: req.method }, "Unhandled route error");
  if (res.headersSent) return;
  res.status(500).json({ error: "Internal server error" });
});

export default app;
