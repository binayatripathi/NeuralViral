import { Router, type Request, type Response } from "express";
import {
  db,
  postizConnectionsTable,
  publishedVariantsTable,
  userCalibrationTable,
  simulationsTable,
} from "@workspace/db";
import { eq, and, or } from "drizzle-orm";

export const postizRouter = Router();

// ─── Postiz REST API helpers ──────────────────────────────────────────────────

const POSTIZ_BASE_URL = "https://api.postiz.com/public/v1";

async function postizFetch(apiKey: string, path: string, options: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`${POSTIZ_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Authorization": apiKey,
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });

  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }

  if (!response.ok) {
    console.error(`[Postiz] ${options.method ?? "GET"} ${path} → ${response.status}`, JSON.stringify(body));
    const msg = body && typeof body === "object" && "message" in (body as object)
      ? (body as { message: string }).message
      : `Postiz API error ${response.status}: ${typeof body === "string" ? body : JSON.stringify(body)}`;
    throw new Error(String(msg));
  }

  return body;
}

interface PostizChannel {
  id: string;
  name: string;
  type: string;
  picture?: string;
}

// ─── Routes ──────────────────────────────────────────────────────────────────

// GET /api/postiz/connection — get current connection status + channels
postizRouter.get("/postiz/connection", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }
  try {
    const [conn] = await db
      .select({ connected: postizConnectionsTable.userId, channels: postizConnectionsTable.channelsJson, lastValidatedAt: postizConnectionsTable.lastValidatedAt })
      .from(postizConnectionsTable)
      .where(eq(postizConnectionsTable.userId, req.user!.id));

    if (!conn) {
      res.json({ connected: false, channels: [] });
      return;
    }
    res.json({
      connected: true,
      channels: (conn.channels as PostizChannel[]) ?? [],
      lastValidatedAt: conn.lastValidatedAt,
    });
  } catch (err) {
    console.error("Get postiz connection error:", err);
    res.status(500).json({ error: "Failed to get connection status" });
  }
});

// POST /api/postiz/connection — save API key and validate
postizRouter.post("/postiz/connection", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }
  const { apiKey } = req.body as { apiKey?: string };
  if (!apiKey || typeof apiKey !== "string" || apiKey.trim().length < 10) {
    res.status(400).json({ error: "A valid Postiz API key is required" });
    return;
  }

  try {
    const rawChannels = await postizFetch(apiKey.trim(), "/integrations");

    // Normalize channel list from whatever structure Postiz returns
    let channels: PostizChannel[] = [];
    if (Array.isArray(rawChannels)) {
      channels = (rawChannels as { id?: string; name?: string; type?: string; picture?: string }[]).map((c) => ({
        id: c.id ?? "",
        name: c.name ?? "Unknown",
        type: c.type ?? "unknown",
        picture: c.picture,
      })).filter((c) => c.id);
    } else if (rawChannels && typeof rawChannels === "object") {
      const obj = rawChannels as { integrations?: unknown[] };
      if (Array.isArray(obj.integrations)) {
        channels = obj.integrations.map((c: unknown) => {
          const ch = c as { id?: string; name?: string; type?: string; picture?: string };
          return { id: ch.id ?? "", name: ch.name ?? "Unknown", type: ch.type ?? "unknown", picture: ch.picture };
        }).filter((c) => c.id);
      }
    }

    // Note: API keys are stored per-row in the DB. They are user-provided secrets
    // bound to a specific user row. Keys are never returned in API responses —
    // only metadata (channels, lastValidatedAt) is returned.
    await db
      .insert(postizConnectionsTable)
      .values({
        userId: req.user!.id,
        apiKey: apiKey.trim(),
        channelsJson: channels,
        lastValidatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: postizConnectionsTable.userId,
        set: {
          apiKey: apiKey.trim(),
          channelsJson: channels,
          lastValidatedAt: new Date(),
          updatedAt: new Date(),
        },
      });

    res.json({ connected: true, channels });
  } catch (err) {
    console.error("Save postiz connection error:", err);
    const msg = err instanceof Error ? err.message : "Failed to connect to Postiz";
    res.status(400).json({ error: msg });
  }
});

// DELETE /api/postiz/connection — remove connection
postizRouter.delete("/postiz/connection", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }
  try {
    await db
      .delete(postizConnectionsTable)
      .where(eq(postizConnectionsTable.userId, req.user!.id));
    res.json({ connected: false });
  } catch (err) {
    console.error("Delete postiz connection error:", err);
    res.status(500).json({ error: "Failed to remove connection" });
  }
});

// POST /api/publish — publish a content variant via Postiz SDK
postizRouter.post("/publish", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }

  const {
    simulationId,
    variantIndex,
    channelIds,
    scheduledAt,
    content,
  } = req.body as {
    simulationId?: string;
    variantIndex?: number;
    channelIds?: string[];
    scheduledAt?: string;
    content?: string;
  };

  if (!simulationId || typeof variantIndex !== "number" || !channelIds?.length || !content) {
    res.status(400).json({ error: "simulationId, variantIndex, channelIds, and content are required" });
    return;
  }

  try {
    // Fetch the simulation to get predicted metrics
    const [sim] = await db
      .select()
      .from(simulationsTable)
      .where(and(
        eq(simulationsTable.id, simulationId),
        eq(simulationsTable.userId, req.user!.id),
      ));

    if (!sim) {
      res.status(404).json({ error: "Simulation not found" });
      return;
    }

    const simResult = sim.result as Record<string, unknown> | null;

    // Get user's Postiz API key
    const [conn] = await db
      .select()
      .from(postizConnectionsTable)
      .where(eq(postizConnectionsTable.userId, req.user!.id));

    if (!conn) {
      res.status(400).json({ error: "Postiz account not connected. Connect it in Settings." });
      return;
    }

    // Use Postiz REST API to create the post
    const postDate = scheduledAt ? new Date(scheduledAt).toISOString() : new Date().toISOString();
    const postType = scheduledAt ? "schedule" : "now";

    // Build a lookup map from channel ID → type using stored channel metadata
    const storedChannels = (conn.channelsJson as PostizChannel[] | null) ?? [];
    const channelTypeMap = new Map<string, string>(
      storedChannels.map((ch) => [ch.id, ch.type]),
    );

    // Validate all requested channels have a known type
    const missingType = channelIds.find((id) => !channelTypeMap.has(id));
    if (missingType) {
      res.status(400).json({ error: `Channel ${missingType} not found in stored channel metadata. Please reconnect your Postiz account in Settings.` });
      return;
    }

    const postPayload = {
      type: postType,
      shortLink: false,
      date: postDate,
      tags: [],
      posts: channelIds.map((channelId) => ({
        integration: { id: channelId },
        value: [{ content, id: crypto.randomUUID(), image: [] }],
        group: crypto.randomUUID(),
        settings: { __type: channelTypeMap.get(channelId) as string },
      })),
    };

    const postResult = await postizFetch(conn.apiKey, "/posts", {
      method: "POST",
      body: JSON.stringify(postPayload),
    });

    // Extract post ID from result
    let postizPostId: string | null = null;
    if (postResult && typeof postResult === "object") {
      const pr = postResult as { id?: string; posts?: Array<{ id?: string }> };
      postizPostId = pr.id ?? pr.posts?.[0]?.id ?? null;
    }

    // Freeze predicted metrics snapshot
    const predictedScore = typeof simResult?.neuralViralityScore === "number"
      ? simResult.neuralViralityScore
      : null;
    const predictedCtr = typeof simResult?.predictedCtr === "number"
      ? String(simResult.predictedCtr)
      : null;
    const predictedShareProb = typeof simResult?.shareProbability === "number"
      ? String(simResult.shareProbability)
      : null;
    const predictedViralityVelocity = typeof simResult?.viralityVelocity === "number"
      ? String(simResult.viralityVelocity)
      : null;

    const [published] = await db
      .insert(publishedVariantsTable)
      .values({
        userId: req.user!.id,
        simulationId,
        variantIndex,
        postizPostId,
        channelIds,
        scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
        publishedAt: scheduledAt ? null : new Date(),
        predictedScore,
        predictedCtr,
        predictedShareProbability: predictedShareProb,
        predictedViralityVelocity,
        status: scheduledAt ? "pending" : "published",
      })
      .returning();

    res.json({ success: true, publishedVariantId: published.id, postizPostId });
  } catch (err) {
    console.error("Publish error:", err);
    const msg = err instanceof Error ? err.message : "Failed to publish post";
    res.status(500).json({ error: msg });
  }
});

// POST /api/publish/:variantId/sync — manually trigger analytics sync
postizRouter.post("/publish/:variantId/sync", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }

  const { variantId } = req.params;

  try {
    const [variant] = await db
      .select()
      .from(publishedVariantsTable)
      .where(and(
        eq(publishedVariantsTable.id, variantId),
        eq(publishedVariantsTable.userId, req.user!.id),
      ));

    if (!variant) {
      res.status(404).json({ error: "Published variant not found" });
      return;
    }

    if (!variant.postizPostId) {
      res.json({ synced: false, message: "No Postiz post ID associated with this variant" });
      return;
    }

    const [conn] = await db
      .select()
      .from(postizConnectionsTable)
      .where(eq(postizConnectionsTable.userId, req.user!.id));

    if (!conn) {
      res.status(400).json({ error: "Postiz account not connected" });
      return;
    }

    // Use Postiz REST API to retrieve post analytics
    const analytics = await fetchAnalyticsFromPostiz(conn.apiKey, variant.postizPostId);

    if (!analytics) {
      res.json({ synced: false, message: "Analytics not yet available — post may still be processing" });
      return;
    }

    await db
      .update(publishedVariantsTable)
      .set({
        realImpressions: analytics.impressions ?? null,
        realShares: analytics.shares ?? null,
        realCtr: analytics.ctr != null ? String(analytics.ctr) : null,
        realReach: analytics.reach ?? null,
        realEngagementRate: analytics.engagementRate != null ? String(analytics.engagementRate) : null,
        lastPolledAt: new Date(),
        status: "synced",
        updatedAt: new Date(),
      })
      .where(eq(publishedVariantsTable.id, variantId));

    // Rebuild calibration profile for this user
    await updateCalibrationProfile(req.user!.id);

    res.json({ synced: true, analytics });
  } catch (err) {
    console.error("Sync error:", err);
    res.status(500).json({ error: "Failed to sync analytics" });
  }
});

// GET /api/publish/simulation/:simulationId — get all published variants for a simulation
postizRouter.get("/publish/simulation/:simulationId", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ publishedVariants: [] });
    return;
  }

  const { simulationId } = req.params;

  try {
    const variants = await db
      .select()
      .from(publishedVariantsTable)
      .where(and(
        eq(publishedVariantsTable.simulationId, simulationId),
        eq(publishedVariantsTable.userId, req.user!.id),
      ));

    res.json({ publishedVariants: variants });
  } catch (err) {
    console.error("Get published variants error:", err);
    res.status(500).json({ error: "Failed to get published variants" });
  }
});

// GET /api/calibration — get user's calibration profile
postizRouter.get("/calibration", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.json({ calibration: null });
    return;
  }

  try {
    const [cal] = await db
      .select()
      .from(userCalibrationTable)
      .where(eq(userCalibrationTable.userId, req.user!.id));

    res.json({ calibration: cal ?? null });
  } catch (err) {
    console.error("Get calibration error:", err);
    res.status(500).json({ error: "Failed to get calibration" });
  }
});

// ─── Postiz analytics helper ─────────────────────────────────────────────────

interface PostAnalytics {
  impressions?: number;
  shares?: number;
  ctr?: number;
  reach?: number;
  engagementRate?: number;
}

async function fetchAnalyticsFromPostiz(apiKey: string, postId: string): Promise<PostAnalytics | null> {
  try {
    // Fetch posts from Postiz REST API with a date range covering the last 30 days
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const params = new URLSearchParams({
      startDate: thirtyDaysAgo.toISOString(),
      endDate: now.toISOString(),
      customer: postId,
    });
    const posts = await postizFetch(apiKey, `/posts?${params.toString()}`);

    let analytics: PostAnalytics | null = null;

    if (Array.isArray(posts)) {
      const found = (posts as Array<{ id?: string; analytics?: { impressions?: number; shares?: number; clicks?: number; reach?: number; engagementRate?: number } }>).find((p) => p.id === postId);
      if (found?.analytics) {
        analytics = {
          impressions: found.analytics.impressions,
          shares: found.analytics.shares,
          ctr: found.analytics.clicks,
          reach: found.analytics.reach,
          engagementRate: found.analytics.engagementRate,
        };
      }
    } else if (posts && typeof posts === "object") {
      const obj = posts as { analytics?: PostAnalytics; impressions?: number; shares?: number };
      if (obj.analytics || obj.impressions != null || obj.shares != null) {
        analytics = {
          impressions: obj.analytics?.impressions ?? (obj as PostAnalytics).impressions,
          shares: obj.analytics?.shares ?? (obj as PostAnalytics).shares,
          ctr: obj.analytics?.ctr,
          reach: obj.analytics?.reach,
          engagementRate: obj.analytics?.engagementRate,
        };
      }
    }

    return analytics;
  } catch {
    return null;
  }
}

// ─── Calibration helpers ─────────────────────────────────────────────────────

export async function updateCalibrationProfile(userId: string): Promise<void> {
  // Fetch all synced variants for this user
  const variants = await db
    .select()
    .from(publishedVariantsTable)
    .where(and(
      eq(publishedVariantsTable.userId, userId),
      eq(publishedVariantsTable.status, "synced"),
    ));

  if (variants.length === 0) return;

  const dataPoints = variants.filter(
    (v) => v.predictedScore != null || v.predictedCtr != null,
  );

  if (dataPoints.length === 0) return;

  const n = dataPoints.length;

  // Score calibration: use engagementRate * 100 as proxy for "real" score
  const avgScoreOffset =
    dataPoints.reduce((sum, v) => {
      const predicted = v.predictedScore ?? 0;
      const real = v.realEngagementRate != null
        ? parseFloat(v.realEngagementRate) * 100
        : predicted;
      return sum + (predicted - real);
    }, 0) / n;

  // CTR calibration
  const ctrPoints = dataPoints.filter((v) => v.predictedCtr != null && v.realCtr != null);
  const avgCtrOffset = ctrPoints.length > 0
    ? ctrPoints.reduce((sum, v) => {
        const predicted = parseFloat(v.predictedCtr!);
        const real = parseFloat(v.realCtr!);
        return sum + (predicted - real);
      }, 0) / ctrPoints.length
    : 0;

  // Share probability calibration: shares/impressions as proxy
  const shareProbPoints = dataPoints.filter((v) => v.predictedShareProbability != null && v.realImpressions != null);
  const avgShareProbOffset = shareProbPoints.length > 0
    ? shareProbPoints.reduce((sum, v) => {
        const predicted = parseFloat(v.predictedShareProbability!);
        const realShares = v.realShares ?? 0;
        const realImpressions = v.realImpressions ?? 1;
        const realShareProb = realImpressions > 0 ? realShares / realImpressions : predicted;
        return sum + (predicted - realShareProb);
      }, 0) / shareProbPoints.length
    : 0;

  // Virality velocity calibration: (shares/impressions * 10) as proxy
  const velocityPoints = dataPoints.filter((v) => v.predictedViralityVelocity != null && v.realImpressions != null);
  const avgVelocityOffset = velocityPoints.length > 0
    ? velocityPoints.reduce((sum, v) => {
        const predicted = parseFloat(v.predictedViralityVelocity!);
        const realShares = v.realShares ?? 0;
        const realImpressions = v.realImpressions ?? 1;
        const realVelocity = realImpressions > 0 ? (realShares / realImpressions) * 10 : predicted;
        return sum + (predicted - realVelocity);
      }, 0) / velocityPoints.length
    : 0;

  await db
    .insert(userCalibrationTable)
    .values({
      userId,
      dataPointCount: n,
      scoreOffset: String(Math.round(avgScoreOffset * 100) / 100),
      ctrOffset: String(Math.round(avgCtrOffset * 100) / 100),
      shareProbOffset: String(Math.round(avgShareProbOffset * 10000) / 10000),
      viralityVelocityOffset: String(Math.round(avgVelocityOffset * 100) / 100),
    })
    .onConflictDoUpdate({
      target: userCalibrationTable.userId,
      set: {
        dataPointCount: n,
        scoreOffset: String(Math.round(avgScoreOffset * 100) / 100),
        ctrOffset: String(Math.round(avgCtrOffset * 100) / 100),
        shareProbOffset: String(Math.round(avgShareProbOffset * 10000) / 10000),
        viralityVelocityOffset: String(Math.round(avgVelocityOffset * 100) / 100),
        updatedAt: new Date(),
      },
    });
}

// ─── Background poller ───────────────────────────────────────────────────────
// Called from server startup on a 15-minute interval to poll Postiz for analytics.
// Polls BOTH "published" (immediate posts) AND "pending" (scheduled posts that may have gone live).

export async function pollPublishedPosts(): Promise<void> {
  try {
    // Find all published/pending variants that have a postizPostId and haven't been synced yet
    const variants = await db
      .select()
      .from(publishedVariantsTable)
      .where(
        or(
          eq(publishedVariantsTable.status, "published"),
          eq(publishedVariantsTable.status, "pending"),
        ),
      );

    if (variants.length === 0) return;

    // Group by userId to minimize API key lookups
    const userIds = [...new Set(variants.map((v) => v.userId))];

    for (const userId of userIds) {
      const [conn] = await db
        .select()
        .from(postizConnectionsTable)
        .where(eq(postizConnectionsTable.userId, userId));

      if (!conn) continue;

      const userVariants = variants.filter((v) => v.userId === userId && v.postizPostId);

      for (const variant of userVariants) {
        if (!variant.postizPostId) continue;

        const analytics = await fetchAnalyticsFromPostiz(conn.apiKey, variant.postizPostId);

        if (analytics && (analytics.impressions != null || analytics.shares != null || analytics.reach != null)) {
          await db
            .update(publishedVariantsTable)
            .set({
              realImpressions: analytics.impressions ?? null,
              realShares: analytics.shares ?? null,
              realCtr: analytics.ctr != null ? String(analytics.ctr) : null,
              realReach: analytics.reach ?? null,
              realEngagementRate: analytics.engagementRate != null ? String(analytics.engagementRate) : null,
              lastPolledAt: new Date(),
              status: "synced",
              updatedAt: new Date(),
            })
            .where(eq(publishedVariantsTable.id, variant.id));
        } else {
          // For scheduled posts, check if they've gone live by transitioning to published
          if (variant.status === "pending" && variant.scheduledAt) {
            const scheduledTime = new Date(variant.scheduledAt).getTime();
            if (Date.now() > scheduledTime) {
              // Post should have gone live — mark as published so next poll will try to get analytics
              await db
                .update(publishedVariantsTable)
                .set({
                  status: "published",
                  publishedAt: new Date(scheduledTime),
                  updatedAt: new Date(),
                })
                .where(eq(publishedVariantsTable.id, variant.id));
            }
          }
          await db
            .update(publishedVariantsTable)
            .set({ lastPolledAt: new Date() })
            .where(eq(publishedVariantsTable.id, variant.id));
        }
      }

      // Update calibration profile for this user after processing their variants
      await updateCalibrationProfile(userId);
    }
  } catch (err) {
    console.error("[Postiz Poller] Error:", err);
  }
}
