import express, { type Express, type Request, type Response } from "express";
import cors from "cors";
import compression from "compression";
import pinoHttp from "pino-http";
import cookieParser from "cookie-parser";
import router from "./routes";
import { logger } from "./lib/logger";
import { WebhookHandlers } from "./webhookHandlers";
import { authMiddleware } from "./middlewares/authMiddleware";

const app: Express = express();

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
      callback(new Error(`CORS: origin not allowed — ${origin}`));
    }
  },
  credentials: true,
}));

// Gzip compression for all JSON API responses
app.use(compression());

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

app.use("/api", router);

export default app;
