import { Router, type Request, type Response } from "express";
import {
  db,
  abTestsTable,
  winnerDecisionsTable,
  generatedVariantsTable,
  publishedVariantsTable,
  simulationsTable,
  postizConnectionsTable,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";
import Postiz from "@postiz/node";
import { debitCredits, creditCredits } from "./credits";

export const abTestsRouter = Router();

// A/B test launch is a paid action — debited up front and refunded if launch
// fails before any side effects. Cost intentionally scales with the size of
// the matchup so a 5-way test costs more than a 2-way one.
const AB_TEST_BASE_COST = 3; // control + first challenger
const AB_TEST_PER_CHALLENGER_COST = 2;
function abTestCreditCost(challengerCount: number): number {
  return AB_TEST_BASE_COST + Math.max(0, challengerCount - 1) * AB_TEST_PER_CHALLENGER_COST;
}

type Metric = "engagement_rate" | "ctr" | "share_rate" | "reach";
const VALID_METRICS: Metric[] = ["engagement_rate", "ctr", "share_rate", "reach"];

// POST /api/ab-tests — create an A/B test from a control + 1..N challenger
// variants. Optionally launches each variant via Postiz on the chosen channels.
abTestsRouter.post("/ab-tests", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }

  const body = req.body as {
    simulationId?: string;
    controlVariantId?: string;
    challengerIds?: string[];
    // Legacy 2-up shape (still accepted for back-compat)
    variantAId?: string;
    variantBId?: string;
    metric?: Metric;
    thresholdPct?: number;
    minSamples?: number;
    budgetUsd?: number;
    durationHours?: number;
    channelIds?: string[];
  };

  const simulationId = body.simulationId;
  // Normalise shapes — prefer control + challengers, fall back to A/B.
  const controlId = body.controlVariantId ?? body.variantAId;
  const challengerIds: string[] = Array.isArray(body.challengerIds) && body.challengerIds.length > 0
    ? body.challengerIds.filter((v): v is string => typeof v === "string")
    : body.variantBId
      ? [body.variantBId]
      : [];

  if (!simulationId || !controlId || challengerIds.length === 0) {
    res
      .status(400)
      .json({ error: "simulationId, controlVariantId and at least one challengerId are required" });
    return;
  }
  if (challengerIds.includes(controlId)) {
    res.status(400).json({ error: "controlVariantId must not be in challengerIds" });
    return;
  }

  const safeMetric: Metric = VALID_METRICS.includes(body.metric as Metric) ? (body.metric as Metric) : "engagement_rate";
  const safeThreshold = Math.max(1, Math.min(200, Number(body.thresholdPct ?? 20) | 0));
  const safeMinSamples = Math.max(10, Math.min(1_000_000, Number(body.minSamples ?? 100) | 0));
  const safeBudget = Math.max(0, Math.min(100_000, Number(body.budgetUsd ?? 0) | 0));
  const safeDuration = Math.max(1, Math.min(24 * 30, Number(body.durationHours ?? 72) | 0));

  // Ownership: every variant must belong to this user + simulation.
  const variants = await db
    .select()
    .from(generatedVariantsTable)
    .where(eq(generatedVariantsTable.simulationId, simulationId));

  const allIds = [controlId, ...challengerIds];
  for (const id of allIds) {
    const v = variants.find((x) => x.id === id);
    if (!v) {
      res.status(404).json({ error: `Variant ${id} not found in this simulation` });
      return;
    }
    if (v.userId !== req.user.id) {
      res.status(403).json({ error: `You do not own variant ${id}` });
      return;
    }
  }

  // Charge credits up-front (atomic) BEFORE any external Postiz side-effects
  // so a user without a sufficient balance can't trigger publishing. The
  // debit itself is atomic via a conditional UPDATE — concurrent requests
  // cannot overdraw. If anything past this point fails before the abTest
  // row is persisted, we refund in the catch handler below.
  const cost = abTestCreditCost(challengerIds.length);
  const balance = await debitCredits(req.user!.id, cost);
  if (balance === null) {
    res.status(402).json({
      error: `A/B test launch costs ${cost} credits. Buy a credit pack to continue.`,
    });
    return;
  }

  // Optionally launch through Postiz so the test actually serves traffic.
  // Failures here are non-fatal — the test record is still created and the
  // poller can be retried later by syncing manually.
  const postizPostIds: Record<string, string> = {};
  const channelIds = body.channelIds ?? [];
  if (channelIds.length > 0) {
    const [conn] = await db
      .select()
      .from(postizConnectionsTable)
      .where(eq(postizConnectionsTable.userId, req.user.id));
    if (conn) {
      const client = new Postiz(conn.apiKey);
      for (const id of allIds) {
        const v = variants.find((x) => x.id === id);
        if (!v) continue;
        const mediaUrl = v.videoUrl ?? null;
        const caption = v.prompt ?? "NeuralViral A/B variant";
        try {
          // Each variant is published as its own Postiz post so analytics map 1:1.
          // SDK shape is intentionally permissive — Postiz exposes posts.create
          // with a list of platform-specific items keyed by integration id.
          // Cast through unknown because @postiz/node's typings are loose.
          const result = (await (client as unknown as {
            posts: {
              create: (input: {
                type: string;
                shortLink: boolean;
                date: string;
                tags: string[];
                posts: Array<{
                  integration: { id: string };
                  value: Array<{ content: string; image?: Array<{ path: string }> }>;
                }>;
              }) => Promise<{ id?: string }>;
            };
          }).posts.create({
            type: "now",
            shortLink: false,
            date: new Date().toISOString(),
            tags: ["neural-viral", "ab-test", id],
            posts: channelIds.map((channelId) => ({
              integration: { id: channelId },
              value: [{
                content: caption,
                image: mediaUrl ? [{ path: mediaUrl }] : undefined,
              }],
            })),
          })) as { id?: string };
          if (result?.id) postizPostIds[id] = String(result.id);
        } catch (err) {
          console.error(`[abTests] Postiz launch failed for variant ${id}:`, err);
        }
      }
    } else {
      console.warn(`[abTests] User ${req.user.id} requested channels but has no Postiz connection`);
    }
  }

  let created;
  try {
    [created] = await db
      .insert(abTestsTable)
      .values({
        userId: req.user.id,
        simulationId,
        controlVariantId: controlId,
        challengerIds,
        // Legacy mirrors so existing 2-up readers (poller fallback, UI lists) still work.
        variantAId: controlId,
        variantBId: challengerIds[0],
        metric: safeMetric,
        thresholdPct: safeThreshold,
        minSamples: safeMinSamples,
        budgetUsd: safeBudget,
        durationHours: safeDuration,
        channelIds: channelIds.length > 0 ? channelIds : null,
        postizPostIds: Object.keys(postizPostIds).length > 0 ? postizPostIds : null,
      })
      .returning();
  } catch (err) {
    // Persist failed — refund the credits we already debited so the user
    // isn't billed for a row that doesn't exist.
    try { await creditCredits(req.user!.id, cost); } catch (refundErr) {
      console.error("[abTests] Refund-on-create-failure failed:", refundErr);
    }
    throw err;
  }

  res.json({ abTest: created, creditsCharged: cost, creditsRemaining: balance });
});

// GET /api/ab-tests/:id — single A/B test with current state + decision (if any).
// Decision payload uses the frontend-facing shape: winnerVariantId / deltaPct / reason.
abTestsRouter.get("/ab-tests/:id", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Login required" });
    return;
  }
  const id = String(req.params.id);
  const [test] = await db.select().from(abTestsTable).where(eq(abTestsTable.id, id));
  if (!test) {
    res.status(404).json({ error: "A/B test not found" });
    return;
  }
  if (test.userId !== req.user.id) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const [decision] = await db
    .select()
    .from(winnerDecisionsTable)
    .where(eq(winnerDecisionsTable.abTestId, id));
  res.json({
    abTest: test,
    decision: decision
      ? {
          winnerVariantId: decision.winningVariantId,
          deltaPct: decision.liftPct != null ? Number(decision.liftPct) : 0,
          reason: decision.notes ?? "",
          metric: decision.metric,
          // Raw values for downstream display
          variantAValue: decision.variantAValue != null ? Number(decision.variantAValue) : null,
          variantBValue: decision.variantBValue != null ? Number(decision.variantBValue) : null,
        }
      : null,
  });
});

// GET /api/simulations/:id/ab-tests — all A/B tests for a simulation (owner only).
abTestsRouter.get("/simulations/:id/ab-tests", async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.json({ abTests: [] });
    return;
  }
  const simId = String(req.params.id);
  const [sim] = await db.select().from(simulationsTable).where(eq(simulationsTable.id, simId));
  if (!sim || sim.userId !== req.user.id) {
    res.json({ abTests: [] });
    return;
  }
  const tests = await db
    .select()
    .from(abTestsTable)
    .where(and(eq(abTestsTable.simulationId, simId), eq(abTestsTable.userId, req.user.id)));
  res.json({ abTests: tests });
});

// ─── Background winner-decision poller ───────────────────────────────────────
// Runs every 10 min. For each `running` test, looks up published_variants for
// every participant, applies the min-sample gate, then picks the challenger
// that beats control by the configured threshold. After durationHours expires,
// closes the test as `inconclusive` if no winner emerged.

function metricFor(metric: string, pv: typeof publishedVariantsTable.$inferSelect | undefined): number | null {
  if (!pv) return null;
  switch (metric) {
    case "engagement_rate":
      return pv.realEngagementRate != null ? parseFloat(pv.realEngagementRate) : null;
    case "ctr":
      return pv.realCtr != null ? parseFloat(pv.realCtr) : null;
    case "share_rate":
      if (pv.realImpressions && pv.realShares != null && pv.realImpressions > 0) {
        return pv.realShares / pv.realImpressions;
      }
      return null;
    case "reach":
      return pv.realReach != null ? pv.realReach : null;
    default:
      return null;
  }
}

export async function pollAbTestDecisions(): Promise<void> {
  const running = await db.select().from(abTestsTable).where(eq(abTestsTable.status, "running"));
  if (running.length === 0) return;

  for (const test of running) {
    try {
      const variantPubs = await db
        .select()
        .from(publishedVariantsTable)
        .where(eq(publishedVariantsTable.simulationId, test.simulationId));

      const controlId = test.controlVariantId ?? test.variantAId;
      const challengerIds: string[] = Array.isArray(test.challengerIds)
        ? (test.challengerIds as string[])
        : test.variantBId
          ? [test.variantBId]
          : [];
      if (!controlId || challengerIds.length === 0) {
        console.warn(`[abTests] test ${test.id} has no control or challengers — skipping`);
        continue;
      }

      const ageMs = Date.now() - new Date(test.startedAt).getTime();
      const ageHours = ageMs / (1000 * 60 * 60);
      const hardStop = ageHours >= test.durationHours;

      const controlPub = variantPubs.find((p) => p.generatedVariantId === controlId);
      const controlVal = metricFor(test.metric, controlPub);
      const controlSamples = controlPub?.realImpressions ?? 0;

      let bestChallengerId: string | null = null;
      let bestChallengerVal: number | null = null;
      let bestLift: number = 0;
      let anyChallengerHasData = false;
      let allChallengersMetSamples = true;

      for (const cid of challengerIds) {
        const pub = variantPubs.find((p) => p.generatedVariantId === cid);
        const val = metricFor(test.metric, pub);
        const samples = pub?.realImpressions ?? 0;
        if (val == null || controlVal == null) {
          allChallengersMetSamples = false;
          continue;
        }
        anyChallengerHasData = true;
        if (samples < test.minSamples || controlSamples < test.minSamples) {
          allChallengersMetSamples = false;
          continue;
        }
        const lift = controlVal === 0
          ? (val > 0 ? 100 : 0)
          : ((val - controlVal) / Math.max(controlVal, 1e-9)) * 100;
        if (bestChallengerId == null || lift > bestLift) {
          bestChallengerId = cid;
          bestChallengerVal = val;
          bestLift = lift;
        }
      }

      // No data yet from any side — keep waiting unless we've hit durationHours.
      if (controlVal == null || !anyChallengerHasData) {
        if (hardStop) {
          await db
            .update(abTestsTable)
            .set({ status: "inconclusive", decidedAt: new Date() })
            .where(eq(abTestsTable.id, test.id));
          await db.insert(winnerDecisionsTable).values({
            abTestId: test.id,
            userId: test.userId,
            simulationId: test.simulationId,
            winningVariantId: null,
            winningSide: null,
            metric: test.metric,
            variantAValue: controlVal != null ? String(controlVal) : null,
            variantBValue: null,
            liftPct: null,
            notes: `No analytics arrived from Postiz within ${test.durationHours}h.`,
          });
        }
        continue;
      }

      // Decide if we have a winner that exceeds threshold AND meets min samples.
      if (
        bestChallengerId != null &&
        bestChallengerVal != null &&
        bestLift >= test.thresholdPct &&
        allChallengersMetSamples
      ) {
        await db
          .update(abTestsTable)
          .set({ status: "decided", decidedAt: new Date() })
          .where(eq(abTestsTable.id, test.id));
        await db.insert(winnerDecisionsTable).values({
          abTestId: test.id,
          userId: test.userId,
          simulationId: test.simulationId,
          winningVariantId: bestChallengerId,
          winningSide: "B",
          metric: test.metric,
          variantAValue: String(controlVal),
          variantBValue: String(bestChallengerVal),
          liftPct: String(Math.round(bestLift * 100) / 100),
          notes: `Challenger beat control by ${bestLift.toFixed(1)}% on ${test.metric} (≥ ${test.thresholdPct}% threshold, ≥ ${test.minSamples} samples per side).`,
        });
      } else if (hardStop) {
        // Duration window elapsed without a clear winner.
        await db
          .update(abTestsTable)
          .set({ status: "inconclusive", decidedAt: new Date() })
          .where(eq(abTestsTable.id, test.id));
        await db.insert(winnerDecisionsTable).values({
          abTestId: test.id,
          userId: test.userId,
          simulationId: test.simulationId,
          winningVariantId: null,
          winningSide: null,
          metric: test.metric,
          variantAValue: String(controlVal),
          variantBValue: bestChallengerVal != null ? String(bestChallengerVal) : null,
          liftPct: bestChallengerVal != null ? String(Math.round(bestLift * 100) / 100) : null,
          notes: `No challenger met both the ${test.thresholdPct}% lift threshold and ${test.minSamples}-sample floor within ${test.durationHours}h.`,
        });
      }
    } catch (err) {
      console.error(`[abTests] poll error for ${test.id}:`, err);
    }
  }
}
