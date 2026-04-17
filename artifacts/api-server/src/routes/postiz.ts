import { Router, type Request, type Response } from "express";
import Postiz from "@postiz/node";
import {
  db,
  postizConnectionsTable,
  publishedVariantsTable,
  userCalibrationTable,
  simulationsTable,
  generatedVariantsTable,
} from "@workspace/db";
import { eq, and, or, asc } from "drizzle-orm";

const REPLIT_SIDECAR = "http://127.0.0.1:1106";

export const postizRouter = Router();

// ─── Postiz SDK factory ───────────────────────────────────────────────────────

function makeClient(apiKey: string): Postiz {
  return new Postiz(apiKey);
}

interface PostizChannel {
  id: string;
  name: string;
  type: string;
  picture?: string;
}

export interface ChannelPublishResult {
  channelId: string;
  success: boolean;
  postizPostId?: string | null;
  error?: string;
}

interface PostizPostEntry {
  integration: { id: string };
  value: Array<{ content: string; id: string; image: Array<{ path: string; id: string }> }>;
  group: string;
  settings: { __type: "facebook" };
}

/**
 * Submit one Postiz post per channel and collect per-channel results.
 * Each channel is attempted independently so a single failing channel does
 * not block the others.
 */
async function postPerChannel(
  client: Postiz,
  channelIds: string[],
  scheduledAt: string | undefined,
  buildPost: (channelId: string) => PostizPostEntry,
): Promise<ChannelPublishResult[]> {
  const postDate = scheduledAt ? new Date(scheduledAt).toISOString() : new Date().toISOString();
  const postType = scheduledAt ? "schedule" as const : "now" as const;

  const results = await Promise.all(channelIds.map(async (channelId) => {
    try {
      const postPayload = {
        type: postType,
        shortLink: false,
        date: postDate,
        tags: [],
        posts: [buildPost(channelId)],
      };
      const postResult = await client.post(postPayload) as { id?: string; posts?: Array<{ id?: string }> } | unknown;
      let postizPostId: string | null = null;
      if (postResult && typeof postResult === "object") {
        const pr = postResult as { id?: string; posts?: Array<{ id?: string }> };
        postizPostId = pr.id ?? pr.posts?.[0]?.id ?? null;
      }
      return { channelId, success: true, postizPostId } satisfies ChannelPublishResult;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[Postiz] Channel ${channelId} publish failed:`, msg);
      return { channelId, success: false, error: msg } satisfies ChannelPublishResult;
    }
  }));

  return results;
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
    const client = makeClient(apiKey.trim());
    const rawChannels = await client.integrations() as { id?: string; name?: string; type?: string; picture?: string }[] | { integrations?: { id?: string; name?: string; type?: string; picture?: string }[] } | unknown;

    // Normalize channel list from whatever structure Postiz returns
    let channels: PostizChannel[] = [];
    if (Array.isArray(rawChannels)) {
      channels = rawChannels.map((c) => ({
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

    // Use Postiz SDK to create the post — submit each channel separately so
    // the UI can show per-channel success / error rather than a single
    // aggregated state.
    const client = makeClient(conn.apiKey);
    const channelResults = await postPerChannel(client, channelIds, scheduledAt, (channelId) => ({
      integration: { id: channelId },
      value: [{ content, id: crypto.randomUUID(), image: [] }],
      group: crypto.randomUUID(),
      settings: { __type: "facebook" as const } as { __type: "facebook" },
    }));

    const successResults = channelResults.filter((r) => r.success);
    const successCount = successResults.length;
    const postizPostId = successResults.find((r) => r.postizPostId)?.postizPostId ?? null;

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

    if (successCount === 0) {
      // All channels failed — return per-channel detail so UI can show errors.
      res.status(502).json({
        success: false,
        error: "All channels failed to publish",
        channelResults,
      });
      return;
    }

    const failureMsg = channelResults
      .filter((r) => !r.success && r.error)
      .map((r) => `${r.channelId}: ${r.error}`)
      .join("; ") || null;

    const [published] = await db
      .insert(publishedVariantsTable)
      .values({
        userId: req.user!.id,
        simulationId,
        variantIndex,
        postizPostId,
        channelIds: successResults.map((r) => r.channelId),
        channelResultsJson: channelResults,
        scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
        publishedAt: scheduledAt ? null : new Date(),
        predictedScore,
        predictedCtr,
        predictedShareProbability: predictedShareProb,
        predictedViralityVelocity,
        status: scheduledAt ? "pending" : "published",
        publishError: failureMsg,
      })
      .returning();

    res.json({
      success: true,
      publishedVariantId: published.id,
      postizPostId,
      channelResults,
    });
  } catch (err) {
    console.error("Publish error:", err);
    const msg = err instanceof Error ? err.message : "Failed to publish post";
    res.status(500).json({ error: msg });
  }
});

// POST /api/publish/video — publish a video to Postiz.
//
// Supports two modes:
//  1. Simulation-generated video: provide `generatedVariantId` (looks up variant in DB, re-signs URL)
//  2. Direct video URL: provide `videoUrl` directly (for marketing videos or externally-hosted content)
//
// In both modes, `channelIds` and `caption` are required.
postizRouter.post("/publish/video", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }

  const {
    generatedVariantId,
    videoUrl: directVideoUrl,
    channelIds,
    caption,
    scheduledAt,
  } = req.body as {
    generatedVariantId?: string;
    videoUrl?: string;
    channelIds?: string[];
    caption?: string;
    scheduledAt?: string;
  };

  if (!channelIds?.length || !caption) {
    res.status(400).json({ error: "channelIds and caption are required" });
    return;
  }

  if (!generatedVariantId && !directVideoUrl) {
    res.status(400).json({ error: "Either generatedVariantId or videoUrl is required" });
    return;
  }

  try {
    let videoSignedUrl: string;
    let simulationId: string | null = null;
    let variantIndex = 0;
    let predictedScore: number | null = null;
    let predictedCtr: string | null = null;
    let predictedShareProb: string | null = null;
    let predictedViralityVelocity: string | null = null;

    if (generatedVariantId) {
      // Mode 1: Simulation-generated video (Veo 3 output)
      const [variant] = await db
        .select()
        .from(generatedVariantsTable)
        .where(and(
          eq(generatedVariantsTable.id, generatedVariantId),
          eq(generatedVariantsTable.userId, req.user!.id),
        ));

      if (!variant) {
        res.status(404).json({ error: "Generated variant not found" });
        return;
      }

      if (variant.status !== "ready" || !variant.videoUrl) {
        res.status(400).json({ error: "Video is not ready yet" });
        return;
      }

      // Always generate a fresh signed URL for the video.
      // The stored videoUrl may be an expired signed URL, so we re-sign from the
      // canonical object path derived from the variant ID.
      const privateObjectDir = process.env.PRIVATE_OBJECT_DIR;
      if (!privateObjectDir) {
        res.status(500).json({ error: "Object storage not configured" });
        return;
      }

      const trimmed = privateObjectDir.startsWith("/") ? privateObjectDir.slice(1) : privateObjectDir;
      const storageParts = trimmed.split("/");
      const bucketName = storageParts[0];
      const dirPrefix = storageParts.slice(1).join("/");
      const objectName = dirPrefix
        ? `${dirPrefix}/generated-videos/${generatedVariantId}.mp4`
        : `generated-videos/${generatedVariantId}.mp4`;

      const sigResp = await fetch(`${REPLIT_SIDECAR}/object-storage/signed-object-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bucket_name: bucketName,
          object_name: objectName,
          method: "GET",
          expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
        }),
        signal: AbortSignal.timeout(30_000),
      });

      videoSignedUrl = variant.videoUrl;
      if (sigResp.ok) {
        const sigData = await sigResp.json() as { signed_url?: string };
        if (sigData.signed_url) videoSignedUrl = sigData.signed_url;
      }

      simulationId = variant.simulationId;
      variantIndex = variant.variantIndex;
      predictedScore = variant.predictedScore ?? null;

      // Fetch simulation for predicted metrics snapshot
      const [sim] = await db
        .select()
        .from(simulationsTable)
        .where(and(
          eq(simulationsTable.id, variant.simulationId),
          eq(simulationsTable.userId, req.user!.id),
        ));

      const simResult = sim?.result as Record<string, unknown> | null;
      predictedCtr = typeof simResult?.predictedCtr === "number" ? String(simResult.predictedCtr) : null;
      predictedShareProb = typeof simResult?.shareProbability === "number" ? String(simResult.shareProbability) : null;
      predictedViralityVelocity = typeof simResult?.viralityVelocity === "number" ? String(simResult.viralityVelocity) : null;
    } else {
      // Mode 2: Direct video URL (marketing videos, externally-hosted content)
      videoSignedUrl = directVideoUrl!;
    }

    // Get user's Postiz API key
    const [conn] = await db
      .select()
      .from(postizConnectionsTable)
      .where(eq(postizConnectionsTable.userId, req.user!.id));

    if (!conn) {
      res.status(400).json({ error: "Postiz account not connected. Connect it in Settings." });
      return;
    }

    // Use Postiz SDK to create the post with the video URL — submit each
    // channel separately so the UI can show per-channel success / error.
    const client = makeClient(conn.apiKey);
    const channelResults = await postPerChannel(client, channelIds, scheduledAt, (channelId) => ({
      integration: { id: channelId },
      value: [{ content: caption, id: crypto.randomUUID(), image: [{ path: videoSignedUrl, id: crypto.randomUUID() }] }],
      group: crypto.randomUUID(),
      settings: { __type: "facebook" as const } as { __type: "facebook" },
    }));

    const successResults = channelResults.filter((r) => r.success);
    const successCount = successResults.length;
    const postizPostId = successResults.find((r) => r.postizPostId)?.postizPostId ?? null;

    if (successCount === 0) {
      res.status(502).json({
        success: false,
        error: "All channels failed to publish",
        channelResults,
      });
      return;
    }

    const failureMsg = channelResults
      .filter((r) => !r.success && r.error)
      .map((r) => `${r.channelId}: ${r.error}`)
      .join("; ") || null;

    const [published] = await db
      .insert(publishedVariantsTable)
      .values({
        userId: req.user!.id,
        simulationId: simulationId ?? "marketing-video",
        variantIndex,
        generatedVariantId: generatedVariantId ?? null,
        postizPostId,
        channelIds: successResults.map((r) => r.channelId),
        channelResultsJson: channelResults,
        scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
        publishedAt: scheduledAt ? null : new Date(),
        predictedScore,
        predictedCtr,
        predictedShareProbability: predictedShareProb,
        predictedViralityVelocity,
        status: scheduledAt ? "pending" : "published",
        publishError: failureMsg,
      })
      .returning();

    res.json({
      success: true,
      publishedVariantId: published.id,
      postizPostId,
      scheduledAt: scheduledAt ?? null,
      channelResults,
    });
  } catch (err) {
    console.error("Publish video error:", err);
    const msg = err instanceof Error ? err.message : "Failed to publish video";
    res.status(500).json({ error: msg });
  }
});

// POST /api/publish/:variantId/sync — manually trigger analytics sync
postizRouter.post("/publish/:variantId/sync", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }

  const variantId = String(req.params.variantId);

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

    // Use Postiz SDK to retrieve post analytics
    const client = makeClient(conn.apiKey);
    const analytics = await fetchAnalyticsFromPostiz(client, variant.postizPostId);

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

  const simulationId = String(req.params.simulationId);

  try {
    const variants = await db
      .select()
      .from(publishedVariantsTable)
      .where(and(
        eq(publishedVariantsTable.simulationId, simulationId),
        eq(publishedVariantsTable.userId, req.user!.id),
      ))
      .orderBy(asc(publishedVariantsTable.createdAt));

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

async function fetchAnalyticsFromPostiz(client: Postiz, postId: string): Promise<PostAnalytics | null> {
  try {
    // Use postList to find the post and extract its analytics
    // Postiz SDK provides postList which lists posts in a date range
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const posts = await client.postList({
      startDate: thirtyDaysAgo.toISOString(),
      endDate: now.toISOString(),
      customer: postId,
    }) as Array<{ id?: string; analytics?: { impressions?: number; shares?: number; clicks?: number; reach?: number; engagementRate?: number } }> | { posts?: unknown[] } | unknown;

    let analytics: PostAnalytics | null = null;

    if (Array.isArray(posts)) {
      const found = posts.find((p) => p.id === postId);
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

      const client = makeClient(conn.apiKey);
      const userVariants = variants.filter((v) => v.userId === userId && v.postizPostId);

      for (const variant of userVariants) {
        if (!variant.postizPostId) continue;

        const analytics = await fetchAnalyticsFromPostiz(client, variant.postizPostId);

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
