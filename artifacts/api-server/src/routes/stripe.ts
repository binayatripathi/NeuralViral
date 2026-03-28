import { Router, type Request, type Response } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  getUncachableStripeClient,
  getStripePublishableKey,
} from "../stripeClient";

export const stripeRouter = Router();

// Get Stripe publishable key for frontend (no auth required)
stripeRouter.get("/publishable-key", async (_req: Request, res: Response) => {
  try {
    const publishableKey = await getStripePublishableKey();
    res.json({ publishableKey });
  } catch (err) {
    console.error("Error fetching publishable key:", err);
    res.status(500).json({ error: "Failed to get publishable key" });
  }
});

// List products with prices
stripeRouter.get(
  "/products-with-prices",
  async (_req: Request, res: Response) => {
    try {
      const stripe = await getUncachableStripeClient();
      const [products, prices] = await Promise.all([
        stripe.products.list({ active: true }),
        stripe.prices.list({ active: true }),
      ]);

      const data = products.data.map((product) => ({
        id: product.id,
        name: product.name,
        description: product.description,
        prices: prices.data.filter((p) => p.product === product.id),
      }));

      res.json({ data });
    } catch (err) {
      console.error("Error fetching products:", err);
      res.status(500).json({ error: "Failed to fetch products" });
    }
  },
);

// Create checkout session
// Server-side allowlist of approved NeuralVirality Pro plan price IDs.
// The client sends a price ID; we verify it matches one of these before
// creating a Stripe session — prevents subscribing to arbitrary prices.
const ALLOWED_PRICE_IDS = new Set(
  [
    process.env.STRIPE_PRO_PRICE_ID,
    process.env.STRIPE_PRO_PRICE_ID_TEST,
  ].filter(Boolean) as string[],
);

stripeRouter.post("/checkout", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const { priceId } = req.body as { priceId: string };

    if (!priceId || typeof priceId !== "string") {
      res.status(400).json({ error: "priceId is required." });
      return;
    }

    // Validate against the server-side allowlist when it is configured.
    // If neither env var is set (local dev / first run), skip allowlist check
    // so the platform can still configure prices without redeploying.
    if (ALLOWED_PRICE_IDS.size > 0 && !ALLOWED_PRICE_IDS.has(priceId)) {
      res.status(403).json({ error: "Price not available for purchase." });
      return;
    }

    const stripe = await getUncachableStripeClient();

    const protocol = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers.host;
    const baseUrl = `${protocol}://${host}`;

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      payment_method_types: ["card"],
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${baseUrl}/?checkout=success`,
      cancel_url: `${baseUrl}/?checkout=cancel`,
      client_reference_id: req.user.id,
      customer_email: req.user.email ?? undefined,
    });

    res.json({ url: session.url ?? null });
  } catch (err) {
    console.error("Checkout error:", err);
    res.status(500).json({ error: "Failed to create checkout session" });
  }
});

// Get user subscription
stripeRouter.get("/subscription", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.user.id));

    if (!user?.stripeSubscriptionId) {
      res.json({ subscription: null });
      return;
    }

    const stripe = await getUncachableStripeClient();
    const subscription = await stripe.subscriptions.retrieve(
      user.stripeSubscriptionId,
    );
    res.json({ subscription });
  } catch (err) {
    console.error("Subscription fetch error:", err);
    res.status(500).json({ error: "Failed to get subscription" });
  }
});

// Create customer portal session
stripeRouter.post("/portal", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.user.id));

    if (!user?.stripeCustomerId) {
      res.status(400).json({ error: "No Stripe customer found" });
      return;
    }

    const stripe = await getUncachableStripeClient();
    const protocol = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers.host;

    const portal = await stripe.billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: `${protocol}://${host}/`,
    });

    res.json({ url: portal.url ?? null });
  } catch (err) {
    console.error("Portal error:", err);
    res.status(500).json({ error: "Failed to create portal session" });
  }
});
