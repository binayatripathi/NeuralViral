import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";

// (IMPORTANT) Mandatory for Replit Auth, do not drop.
export const sessionsTable = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// (IMPORTANT) Mandatory for Replit Auth, do not drop.
// Reviews are free; users pay only for "Improve" actions via the credit balance.
// Legacy `tier` / `simulationsUsedThisMonth` columns are retained for back-compat
// but no longer enforced anywhere in the app.
export const usersTable = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").unique(),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  // Stripe billing
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  // Improvement credits — 1 credit per Veo3 video variant generated.
  improvementCreditsBalance: integer("improvement_credits_balance").notNull().default(0),
  // Legacy / sunset (kept for back-compat — no longer enforced):
  tier: varchar("tier").default("free"),
  simulationsUsedThisMonth: integer("simulations_used_this_month").default(0),
  usageResetDate: timestamp("usage_reset_date", { withTimezone: true }).defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type UpsertUser = typeof usersTable.$inferInsert;
export type User = typeof usersTable.$inferSelect;
