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

// Postiz API key connections per user
export const postizConnectionsTable = pgTable("postiz_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique(),
  apiKey: text("api_key").notNull(),
  channelsJson: jsonb("channels_json"), // cached channel list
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
  variantIndex: integer("variant_index").notNull(), // which contentVariants[n] was published
  generatedVariantId: text("generated_variant_id"), // reference to generated_variants.id for video posts
  postizPostId: text("postiz_post_id"), // Postiz post ID after creation
  channelIds: jsonb("channel_ids"), // array of selected channel IDs
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  // Frozen snapshot of predicted metrics at publish time
  predictedScore: integer("predicted_score"),
  predictedCtr: text("predicted_ctr"),
  predictedShareProbability: text("predicted_share_probability"),
  predictedViralityVelocity: text("predicted_virality_velocity"),
  // Real engagement data from Postiz (populated after polling)
  realImpressions: integer("real_impressions"),
  realShares: integer("real_shares"),
  realCtr: text("real_ctr"),
  realReach: integer("real_reach"),
  realEngagementRate: text("real_engagement_rate"),
  lastPolledAt: timestamp("last_polled_at", { withTimezone: true }),
  status: varchar("status").notNull().default("pending"), // pending | published | polling | synced | failed
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type PublishedVariant = typeof publishedVariantsTable.$inferSelect;
export type InsertPublishedVariant = typeof publishedVariantsTable.$inferInsert;

// Per-user calibration profile — aggregated delta history
export const userCalibrationTable = pgTable("user_calibration", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique(),
  dataPointCount: integer("data_point_count").notNull().default(0),
  // Average delta (predicted - actual), positive = overpredict, negative = underpredict
  scoreOffset: text("score_offset").default("0"),
  ctrOffset: text("ctr_offset").default("0"),
  shareProbOffset: text("share_prob_offset").default("0"),
  viralityVelocityOffset: text("virality_velocity_offset").default("0"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type UserCalibration = typeof userCalibrationTable.$inferSelect;
export type InsertUserCalibration = typeof userCalibrationTable.$inferInsert;

// Comparison sessions — links multiple simulations for side-by-side analysis
export const comparisonSessionsTable = pgTable("comparison_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"),
  simulationIds: jsonb("simulation_ids").notNull(), // string[]
  labels: jsonb("labels"), // optional user-provided labels for each video
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ComparisonSession = typeof comparisonSessionsTable.$inferSelect;
export type InsertComparisonSession = typeof comparisonSessionsTable.$inferInsert;

// Generated video variants — Veo 3 generated variants per AutoResearch suggestion
export const generatedVariantsTable = pgTable("generated_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  simulationId: varchar("simulation_id").notNull(),
  userId: varchar("user_id").notNull(),
  suggestionIndex: integer("suggestion_index").notNull(), // which contentVariants[n] suggestion
  variantIndex: integer("variant_index").notNull(), // 0, 1, or 2 (one of the 3 video variants)
  prompt: text("prompt").notNull(), // the Veo 3 prompt used for generation
  status: varchar("status").notNull().default("queued"), // queued | generating | ready | failed
  videoUrl: text("video_url"), // object storage path or external URL when ready
  thumbnailUrl: text("thumbnail_url"),
  predictedScore: integer("predicted_score"),
  originalScore: integer("original_score"), // the original suggestion score for delta display
  durationSeconds: integer("duration_seconds"), // total stitched video duration in seconds
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type GeneratedVariant = typeof generatedVariantsTable.$inferSelect;
export type InsertGeneratedVariant = typeof generatedVariantsTable.$inferInsert;

// Marketing videos table — stores metadata for rendered NeuralVirality promo MP4s
export const marketingVideosTable = pgTable("marketing_videos", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: varchar("title").notNull(),
  description: text("description"),
  aesthetic: varchar("aesthetic").notNull(),
  videoUrl: text("video_url"),
  thumbnailUrl: text("thumbnail_url"),
  durationSeconds: integer("duration_seconds").notNull().default(30),
  renderedAt: timestamp("rendered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type MarketingVideo = typeof marketingVideosTable.$inferSelect;
export type InsertMarketingVideo = typeof marketingVideosTable.$inferInsert;
