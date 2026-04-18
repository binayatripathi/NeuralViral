import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, text, timestamp, varchar, integer } from "drizzle-orm/pg-core";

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
  // pending | running_tribe | running_mirofish | running_autoresearch | completed | failed
  progress: integer("progress").default(0),
  currentStep: text("current_step"),
  errorMessage: text("error_message"),
  // Stable, machine-readable failure code so the UI can render a friendly,
  // localized failure card without parsing the raw error message. Set in
  // tandem with errorMessage by runSimulationPipeline's catch block.
  // Known values: gpu_cold_start | gpu_unavailable | upload_invalid | unknown
  failureReason: varchar("failure_reason"),
  isDemo: varchar("is_demo").default("false"),
  // Marked as a Winner — feeds the user's Winning Ads Fingerprint.
  isWinner: boolean("is_winner").notNull().default(false),
  // Results stored as JSONB (includes brainRegions, swarm, variants, fingerprintSimilarity, ...)
  result: jsonb("result"),
  shareToken: varchar("share_token").default(sql`gen_random_uuid()`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => ({
  // Hot path: dashboard / fingerprint pages list a user's sims by recency.
  byUserCreated: index("simulations_user_created_idx").on(t.userId, t.createdAt),
}));

export const simulationResultsTable = pgTable("simulation_results", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  simulationId: varchar("simulation_id").notNull(),
  inferenceMode: varchar("inference_mode").notNull().default("gpu"),
  result: jsonb("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  bySimulation: index("simulation_results_sim_idx").on(t.simulationId),
}));

export const usageEventsTable = pgTable("usage_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  simulationId: varchar("simulation_id"),
  eventType: varchar("event_type").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  byUserCreated: index("usage_events_user_created_idx").on(t.userId, t.createdAt),
}));

export type Upload = typeof uploadsTable.$inferSelect;
export type InsertUpload = typeof uploadsTable.$inferInsert;
export type Simulation = typeof simulationsTable.$inferSelect;
export type InsertSimulation = typeof simulationsTable.$inferInsert;
export type SimulationResult = typeof simulationResultsTable.$inferSelect;
export type InsertSimulationResult = typeof simulationResultsTable.$inferInsert;
export type UsageEvent = typeof usageEventsTable.$inferSelect;
export type InsertUsageEvent = typeof usageEventsTable.$inferInsert;

// Postiz API key connections per user
export const postizConnectionsTable = pgTable("postiz_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique(),
  apiKey: text("api_key").notNull(),
  channelsJson: jsonb("channels_json"),
  lastValidatedAt: timestamp("last_validated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type PostizConnection = typeof postizConnectionsTable.$inferSelect;
export type InsertPostizConnection = typeof postizConnectionsTable.$inferInsert;

// Published social variants — one per content variant that was sent to Postiz
export const publishedVariantsTable = pgTable("published_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  simulationId: varchar("simulation_id").notNull(),
  variantIndex: integer("variant_index").notNull(),
  generatedVariantId: text("generated_variant_id"),
  postizPostId: text("postiz_post_id"),
  channelIds: jsonb("channel_ids"),
  // Per-channel publish outcome captured from Postiz at publish time.
  // Shape: ChannelPublishResult[] = [{ channelId, success, postizPostId?, error? }]
  // Persisting the full map (not just successes) lets the UI surface per-channel
  // status across reloads and lets a retry button target only the failed channels.
  channelResultsJson: jsonb("channel_results_json"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  predictedScore: integer("predicted_score"),
  predictedCtr: text("predicted_ctr"),
  predictedShareProbability: text("predicted_share_probability"),
  predictedViralityVelocity: text("predicted_virality_velocity"),
  realImpressions: integer("real_impressions"),
  realShares: integer("real_shares"),
  realCtr: text("real_ctr"),
  realReach: integer("real_reach"),
  realEngagementRate: text("real_engagement_rate"),
  lastPolledAt: timestamp("last_polled_at", { withTimezone: true }),
  status: varchar("status").notNull().default("pending"),
  // pending | published | polling | synced | failed
  publishError: text("publish_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => ({
  // Postiz poller filters by status and orders by lastPolledAt; UI lists
  // by simulationId. These indexes keep the autoscaled poller cheap.
  bySimulation: index("published_variants_sim_idx").on(t.simulationId),
  byUserStatus: index("published_variants_user_status_idx").on(t.userId, t.status),
}));

export type PublishedVariant = typeof publishedVariantsTable.$inferSelect;
export type InsertPublishedVariant = typeof publishedVariantsTable.$inferInsert;

// Per-user calibration profile — aggregated delta history
export const userCalibrationTable = pgTable("user_calibration", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique(),
  dataPointCount: integer("data_point_count").notNull().default(0),
  scoreOffset: text("score_offset").default("0"),
  ctrOffset: text("ctr_offset").default("0"),
  shareProbOffset: text("share_prob_offset").default("0"),
  viralityVelocityOffset: text("virality_velocity_offset").default("0"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type UserCalibration = typeof userCalibrationTable.$inferSelect;
export type InsertUserCalibration = typeof userCalibrationTable.$inferInsert;

// Generated video variants — Veo 3 generated variants per AutoResearch suggestion
export const generatedVariantsTable = pgTable("generated_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  simulationId: varchar("simulation_id").notNull(),
  userId: varchar("user_id").notNull(),
  suggestionIndex: integer("suggestion_index").notNull(),
  variantIndex: integer("variant_index").notNull(),
  prompt: text("prompt").notNull(),
  status: varchar("status").notNull().default("queued"),
  videoUrl: text("video_url"),
  thumbnailUrl: text("thumbnail_url"),
  predictedScore: integer("predicted_score"),
  originalScore: integer("original_score"),
  durationSeconds: integer("duration_seconds"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => ({
  // Sim detail / variant grid loads filter by simulationId. The user-status
  // index supports the in-progress lock check (per-user queued/running).
  bySimulation: index("generated_variants_sim_idx").on(t.simulationId),
  byUserStatus: index("generated_variants_user_status_idx").on(t.userId, t.status),
}));

export type GeneratedVariant = typeof generatedVariantsTable.$inferSelect;
export type InsertGeneratedVariant = typeof generatedVariantsTable.$inferInsert;

// Winning Ads Fingerprint — aggregated brain-region activations from a user's
// Winner-marked simulations. Cosine similarity vs new sims → personalised score.
// One row per user, updated incrementally (incremental mean over `sampleCount`).
export const winningFingerprintsTable = pgTable("winning_fingerprints", {
  userId: varchar("user_id").primaryKey(),
  // Canonical region order matches BRAIN_REGIONS in lib/brainRegions.ts.
  // Stored as JSON array of {name, score (0-100)}.
  regionVector: jsonb("region_vector").notNull(),
  // Optional niche/objective keying — when set, lets us segment fingerprints
  // (e.g. "fitness/awareness" vs "saas/conversion") in future. Nullable for
  // back-compat: existing rows are treated as the user's global fingerprint.
  nicheKey: varchar("niche_key"),
  objectiveKey: varchar("objective_key"),
  // Per-second cortical activation curve over the winning ad — JSON of shape
  // { duration_s: number, regions: { [regionName]: number[] } } (one sample
  // per second). Optional; UI hides time-series view when absent.
  activationCurve: jsonb("activation_curve"),
  // Aggregated content-side signals (avg over winners) — used for downstream prompt biasing.
  avgNeuralViralityScore: integer("avg_neural_virality_score").notNull().default(0),
  sampleCount: integer("sample_count").notNull().default(0),
  lastWinnerSimulationId: varchar("last_winner_simulation_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type WinningFingerprint = typeof winningFingerprintsTable.$inferSelect;
export type InsertWinningFingerprint = typeof winningFingerprintsTable.$inferInsert;

// Stripe webhook idempotency: every event.id we have already processed is
// inserted here. The Stripe dispatcher inserts with onConflictDoNothing —
// if the row already existed (returningId is empty) the handler skips
// processing so retries cannot double-credit users.
export const stripeProcessedEventsTable = pgTable("stripe_processed_events", {
  eventId: varchar("event_id").primaryKey(),
  eventType: varchar("event_type").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
});

export type StripeProcessedEvent = typeof stripeProcessedEventsTable.$inferSelect;

// A/B tests — bind a control + 1..N challenger variants to a Postiz publish
// with explicit budget/duration/min-sample controls and a winner verdict.
export const abTestsTable = pgTable("ab_tests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  simulationId: varchar("simulation_id").notNull(),
  // New canonical fields — control + N challengers.
  controlVariantId: varchar("control_variant_id").notNull(),
  challengerIds: jsonb("challenger_ids").notNull(), // string[] of generated_variants.id
  // Legacy 2-up fields kept nullable for back-compat reads of older rows.
  variantAId: varchar("variant_a_id"),
  variantBId: varchar("variant_b_id"),
  // Winner-decision configuration
  metric: varchar("metric").notNull().default("engagement_rate"),
  // engagement_rate | ctr | share_rate | reach
  thresholdPct: integer("threshold_pct").notNull().default(20), // % lift required
  minSamples: integer("min_samples").notNull().default(100),    // min impressions per side
  budgetUsd: integer("budget_usd").notNull().default(0),        // ad-spend cap in whole USD
  durationHours: integer("duration_hours").notNull().default(72), // hard stop window
  status: varchar("status").notNull().default("running"),
  // running | decided | inconclusive | failed
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  channelIds: jsonb("channel_ids"), // array of Postiz channel ids used
  postizPostIds: jsonb("postiz_post_ids"), // {variantId: postizPostId} map (Postiz launch result)
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => ({
  // The decisions poller scans running tests; the dashboard lists by user.
  byStatus: index("ab_tests_status_idx").on(t.status),
  byUserCreated: index("ab_tests_user_created_idx").on(t.userId, t.createdAt),
}));

export type AbTest = typeof abTestsTable.$inferSelect;
export type InsertAbTest = typeof abTestsTable.$inferInsert;

// Winner decisions — one row per A/B-test verdict; immutable audit log.
export const winnerDecisionsTable = pgTable("winner_decisions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  abTestId: varchar("ab_test_id").notNull(),
  userId: varchar("user_id").notNull(),
  simulationId: varchar("simulation_id").notNull(),
  winningVariantId: varchar("winning_variant_id"),
  // null = inconclusive
  winningSide: varchar("winning_side"),
  // "A" | "B" | null
  metric: varchar("metric").notNull(),
  variantAValue: text("variant_a_value"),
  variantBValue: text("variant_b_value"),
  liftPct: text("lift_pct"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type WinnerDecision = typeof winnerDecisionsTable.$inferSelect;
export type InsertWinnerDecision = typeof winnerDecisionsTable.$inferInsert;

// Cross-instance rate limit events. Each call to a rate-limited endpoint
// inserts one row; the limiter counts rows in the configured time window.
// Old rows are pruned opportunistically by the limiter itself.
export const rateLimitEventsTable = pgTable("rate_limit_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  action: varchar("action").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  // The limiter counts rows for (userId, action) within a time window —
  // without this, every rate-limited request scans the table.
  byUserAction: index("rate_limit_events_user_action_created_idx").on(t.userId, t.action, t.createdAt),
}));

export type RateLimitEvent = typeof rateLimitEventsTable.$inferSelect;
