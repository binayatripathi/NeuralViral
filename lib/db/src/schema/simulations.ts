import { sql } from "drizzle-orm";
import { jsonb, pgTable, text, timestamp, varchar, integer } from "drizzle-orm/pg-core";

export const uploadsTable = pgTable("uploads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"),
  contentType: varchar("content_type").notNull(), // video | image | url
  filename: text("filename"),
  filePath: text("file_path"),
  url: text("url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const simulationsTable = pgTable("simulations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"),
  uploadId: varchar("upload_id").notNull(),
  status: varchar("status").notNull().default("pending"),
  // Status values: pending | running_tribe | running_mirofish | running_autoresearch | completed | failed
  progress: integer("progress").default(0),
  currentStep: text("current_step"),
  errorMessage: text("error_message"),
  isDemo: varchar("is_demo").default("false"),
  // Results stored as JSONB
  result: jsonb("result"),
  shareToken: varchar("share_token").default(sql`gen_random_uuid()`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const simulationResultsTable = pgTable("simulation_results", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  simulationId: varchar("simulation_id").notNull(),
  inferenceMode: varchar("inference_mode").notNull().default("demo"),
  result: jsonb("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const usageEventsTable = pgTable("usage_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  simulationId: varchar("simulation_id"),
  eventType: varchar("event_type").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Upload = typeof uploadsTable.$inferSelect;
export type InsertUpload = typeof uploadsTable.$inferInsert;
export type Simulation = typeof simulationsTable.$inferSelect;
export type InsertSimulation = typeof simulationsTable.$inferInsert;
export type SimulationResult = typeof simulationResultsTable.$inferSelect;
export type InsertSimulationResult = typeof simulationResultsTable.$inferInsert;
export type UsageEvent = typeof usageEventsTable.$inferSelect;
export type InsertUsageEvent = typeof usageEventsTable.$inferInsert;

// Per-tier usage limits configuration table.
// simulations_per_month: null = truly unlimited (Pro tier)
export const usageLimitsTable = pgTable("usage_limits", {
  tier: varchar("tier").primaryKey(), // "free" | "pro"
  simulationsPerMonth: integer("simulations_per_month"), // null = unlimited
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type UsageLimit = typeof usageLimitsTable.$inferSelect;
export type InsertUsageLimit = typeof usageLimitsTable.$inferInsert;
