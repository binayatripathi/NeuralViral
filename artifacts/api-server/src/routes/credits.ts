import { Router, type Request, type Response } from "express";
import { db, usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { getUncachableStripeClient } from "../stripeClient";
import { isUnlimitedEmail, isUnlimitedUserId, UNLIMITED_BALANCE_SENTINEL } from "../lib/devUsers";

export const creditsRouter = Router();

// Predefined credit packs. 1 credit = 1 Veo3 variant.
// Prices are in cents (USD). Stripe sessions use price_data so no Stripe
// product setup is required ahead of time.
export const CREDIT_PACKS: Record<string, { credits: number; amountCents: number; label: string }> = {
  starter: { credits: 10, amountCents: 1900, label: "Starter — 10 credits" },
  growth: { credits: 50, amountCents: 7900, label: "Growth — 50 credits" },
  pro: { credits: 200, amountCents: 24900, label: "Pro — 200 credits" },
};

// GET /api/credits — current improvement credit balance.
creditsRouter.get("/credits", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.json({ balance: 0, packs: CREDIT_PACKS });
    return;
  }
  if (isUnlimitedEmail(req.user.email)) {
    res.json({ balance: UNLIMITED_BALANCE_SENTINEL, packs: CREDIT_PACKS, unlimited: true });
    return;
  }
  const [user] = await db
    .select({ balance: usersTable.improvementCreditsBalance })
    .from(usersTable)
    .where(eq(usersTable.id, req.user.id));
  res.json({ balance: user?.balance ?? 0, packs: CREDIT_PACKS });
});

// POST /api/credits/checkout — start a Stripe Checkout session for a credit pack.
creditsRouter.post("/credits/checkout", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }
  const { pack } = req.body as { pack?: string };
  if (!pack || !CREDIT_PACKS[pack]) {
    res.status(400).json({ error: `Unknown pack. Choose one of: ${Object.keys(CREDIT_PACKS).join(", ")}` });
    return;
  }
  const { credits, amountCents, label } = CREDIT_PACKS[pack];

  try {
    const stripe = await getUncachableStripeClient();
    const protocol = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers.host;
    const baseUrl = `${protocol}://${host}`;

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: { name: label, description: `${credits} NeuralViral improvement credits.` },
            unit_amount: amountCents,
          },
          quantity: 1,
        },
      ],
      success_url: `${baseUrl}/?credits=success`,
      cancel_url: `${baseUrl}/?credits=cancel`,
      client_reference_id: req.user.id,
      customer_email: req.user.email ?? undefined,
      metadata: {
        type: "credits",
        userId: req.user.id,
        pack,
        credits: String(credits),
      },
    });

    res.json({ url: session.url ?? null });
  } catch (err) {
    console.error("Credits checkout error:", err);
    res.status(500).json({ error: "Failed to create checkout session" });
  }
});

// Drizzle's `db` and the transaction handle passed to `db.transaction(...)`
// share the `.update` method we use here, so callers can run the debit
// alongside their downstream writes in a single transaction (preventing
// partial charges on mid-write crashes). The `Parameters<...>` chain
// extracts the transaction handle's type without us having to import the
// node-pg-specific class name.
type DbTxn = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbExecutor = typeof db | DbTxn;

/**
 * Atomically debit a user's credit balance. Returns the new balance, or null
 * if there were insufficient funds (in which case nothing is changed).
 *
 * Pass a transaction handle when the caller wants the debit to be rolled
 * back if a subsequent write fails.
 */
export async function debitCredits(
  userId: string,
  amount: number,
  exec: DbExecutor = db,
): Promise<number | null> {
  if (await isUnlimitedUserId(userId)) {
    return UNLIMITED_BALANCE_SENTINEL;
  }
  const result = await exec
    .update(usersTable)
    .set({ improvementCreditsBalance: sql`${usersTable.improvementCreditsBalance} - ${amount}` })
    .where(sql`${usersTable.id} = ${userId} AND ${usersTable.improvementCreditsBalance} >= ${amount}`)
    .returning({ balance: usersTable.improvementCreditsBalance });
  if (result.length === 0) return null;
  return result[0].balance;
}

/**
 * Add credits to a user's balance.
 */
export async function creditCredits(
  userId: string,
  amount: number,
  exec: DbExecutor = db,
): Promise<void> {
  await exec
    .update(usersTable)
    .set({ improvementCreditsBalance: sql`${usersTable.improvementCreditsBalance} + ${amount}` })
    .where(eq(usersTable.id, userId));
}
