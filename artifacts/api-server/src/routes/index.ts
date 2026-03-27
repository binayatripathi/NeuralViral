import { Router, type IRouter } from "express";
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

// Stripe routes (products, checkout, subscription, portal)
router.use("/stripe", stripeRouter);

// Simulation routes (upload, simulate, simulations, usage)
router.use("/", simulateRouter);

export default router;
