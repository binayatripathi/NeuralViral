import Stripe from "stripe";
import { db, usersTable, stripeProcessedEventsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { getUncachableStripeClient } from "./stripeClient";
import { logger } from "./lib/logger";

type StripeEventType =
  | "customer.subscription.created"
  | "customer.subscription.updated"
  | "customer.subscription.deleted"
  | "checkout.session.completed"
  | "invoice.payment_failed";

/**
 * Update user tier and Stripe IDs based on subscription state.
 * Called from Stripe webhook handlers to keep user.tier in sync.
 */
async function syncSubscriptionToUser(
  customerId: string,
  subscriptionId: string | null,
  status: string,
): Promise<void> {
  const isActive = status === "active" || status === "trialing";
  const tier = isActive ? "pro" : "free";

  // Find user by stripe_customer_id
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.stripeCustomerId, customerId));

  if (!user) {
    logger.warn({ customerId }, "Webhook: user not found for Stripe customer");
    return;
  }

  await db
    .update(usersTable)
    .set({
      stripeSubscriptionId: subscriptionId ?? undefined,
      tier,
      updatedAt: new Date(),
    })
    .where(eq(usersTable.id, user.id));

  logger.info({ userId: user.id, tier, status }, "User tier synced from Stripe webhook");
}

export class WebhookHandlers {
  static async processWebhook(payload: Buffer, signature: string): Promise<void> {
    if (!Buffer.isBuffer(payload)) {
      throw new Error(
        "STRIPE WEBHOOK ERROR: Payload must be a Buffer. " +
          "Received type: " + typeof payload + ". " +
          "This usually means express.json() parsed the body before reaching this handler. " +
          "FIX: Ensure webhook route is registered BEFORE app.use(express.json()).",
      );
    }

    const stripe = await getUncachableStripeClient();
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    // Require a signed webhook in all environments — no NODE_ENV bypass.
    // STRIPE_WEBHOOK_SECRET must always be set to prevent tier-escalation forgery.
    if (!webhookSecret) {
      throw new Error(
        "STRIPE_WEBHOOK_SECRET is not configured. " +
        "Set it in Replit Secrets to enable Stripe webhooks. " +
        "Unsigned webhooks are never accepted."
      );
    }

    const event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);

    const eventType = event.type as StripeEventType;

    // Idempotency guard: insert event.id; if it was already processed the
    // insert no-ops and we skip handler logic. Stripe retries deliveries on
    // 5xx / timeout, so without this duplicate webhook calls would
    // double-credit users on credit-pack purchases.
    const inserted = await db
      .insert(stripeProcessedEventsTable)
      .values({ eventId: event.id, eventType })
      .onConflictDoNothing()
      .returning({ eventId: stripeProcessedEventsTable.eventId });

    if (inserted.length === 0) {
      logger.info({ eventId: event.id, eventType }, "Stripe webhook duplicate — skipping");
      return;
    }

    logger.info({ eventType, eventId: event.id }, "Processing Stripe webhook event");

    switch (eventType) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;

        // Credit-pack purchases (mode=payment, metadata.type=credits)
        if (
          session.mode === "payment" &&
          session.metadata?.type === "credits" &&
          session.metadata.userId &&
          session.metadata.credits
        ) {
          const userId = session.metadata.userId;
          const credits = parseInt(session.metadata.credits, 10);
          if (credits > 0) {
            await db
              .update(usersTable)
              .set({
                improvementCreditsBalance: sql`${usersTable.improvementCreditsBalance} + ${credits}`,
                updatedAt: new Date(),
              })
              .where(eq(usersTable.id, userId));
            logger.info(
              { userId, credits, sessionId: session.id },
              "Credits added from Stripe checkout",
            );
          }
          break;
        }

        if (session.mode === "subscription" && session.customer && session.subscription) {
          const customerId = typeof session.customer === "string" ? session.customer : session.customer.id;
          const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;

          // Retrieve subscription to get status
          const sub = await stripe.subscriptions.retrieve(subscriptionId);

          // Link the customer to the user via client_reference_id
          if (session.client_reference_id) {
            await db
              .update(usersTable)
              .set({
                stripeCustomerId: customerId,
                stripeSubscriptionId: subscriptionId,
                tier: sub.status === "active" ? "pro" : "free",
                updatedAt: new Date(),
              })
              .where(eq(usersTable.id, session.client_reference_id));
          } else {
            await syncSubscriptionToUser(customerId, subscriptionId, sub.status);
          }
        }
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
        await syncSubscriptionToUser(customerId, sub.id, sub.status);
        break;
      }

      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
        await syncSubscriptionToUser(customerId, null, "canceled");
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
        // Access subscription via parent.subscription_details in Stripe API v2025+
        const invoiceAny = invoice as unknown as Record<string, unknown>;
        const rawSub =
          (invoiceAny["subscription"] as string | { id: string } | undefined) ??
          ((invoiceAny["parent"] as Record<string, unknown> | undefined)
            ?.["subscription_details"] as Record<string, unknown> | undefined)
            ?.["subscription"];
        if (customerId && rawSub) {
          const subId = typeof rawSub === "string" ? rawSub : (rawSub as { id: string }).id;
          await syncSubscriptionToUser(customerId, subId, "past_due");
        }
        break;
      }

      default:
        logger.debug({ eventType }, "Unhandled Stripe event type (ignored)");
    }
  }
}
