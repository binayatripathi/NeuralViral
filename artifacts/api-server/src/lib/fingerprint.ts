// Winning Ads Fingerprint helpers — TRIBE brain-region vectors per user.
// Cosine similarity = personalised "this looks like one of your winners" score.

import { db, winningFingerprintsTable, simulationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

export const CANONICAL_REGIONS = [
  "V1/V2 Visual",
  "Fusiform Gyrus",
  "Amygdala",
  "Nucleus Accumbens",
  "Prefrontal Cortex",
  "Hippocampus",
  "Superior Temporal",
  "Insula",
];

type RegionEntry = { name: string; score: number; category?: string };

export function vectorize(regions: RegionEntry[] | null | undefined): number[] {
  const map = new Map<string, number>();
  for (const r of regions ?? []) {
    if (r && typeof r.name === "string") map.set(r.name, Number(r.score) || 0);
  }
  return CANONICAL_REGIONS.map((n) => map.get(n) ?? 0);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export async function getUserFingerprint(userId: string) {
  const [fp] = await db
    .select()
    .from(winningFingerprintsTable)
    .where(eq(winningFingerprintsTable.userId, userId));
  return fp ?? null;
}

/**
 * Compute similarity vs the user's current fingerprint. Returns null if the
 * user has no fingerprint yet (UI will hide the badge).
 */
export async function computeFingerprintSimilarity(
  userId: string | null | undefined,
  brainRegions: RegionEntry[] | null | undefined,
): Promise<number | null> {
  if (!userId) return null;
  const fp = await getUserFingerprint(userId);
  if (!fp || (fp.sampleCount ?? 0) === 0) return null;
  const fpVec = Array.isArray(fp.regionVector)
    ? (fp.regionVector as Array<{ name: string; score: number }>).map((r) => Number(r.score) || 0)
    : [];
  const simVec = vectorize(brainRegions);
  if (fpVec.length === 0) return null;
  return Math.round(cosineSimilarity(fpVec, simVec) * 100) / 100;
}

/**
 * Mark a simulation as a Winner. Updates `simulations.is_winner` and folds the
 * sim's brain-region vector into the user's running mean fingerprint.
 */
export async function markSimulationAsWinner(
  userId: string,
  simulationId: string,
): Promise<{ ok: boolean; fingerprint?: unknown; error?: string }> {
  const [sim] = await db
    .select()
    .from(simulationsTable)
    .where(eq(simulationsTable.id, simulationId));

  if (!sim) return { ok: false, error: "Simulation not found" };
  if (sim.userId !== userId) return { ok: false, error: "Forbidden" };
  if (sim.status !== "completed") return { ok: false, error: "Simulation must be completed" };

  // Idempotent: if this sim was already marked, return current fingerprint
  // unchanged (no double-counting into the running mean).
  if (sim.isWinner) {
    const current = await getUserFingerprint(userId);
    return {
      ok: true,
      fingerprint: current ?? { userId, regionVector: [], avgNeuralViralityScore: 0, sampleCount: 0 },
    };
  }

  const result = (sim.result ?? {}) as Record<string, unknown>;
  const regions = (result.brainRegions as RegionEntry[]) ?? [];
  const score = Number(result.neuralViralityScore ?? 0);

  const newVec = vectorize(regions);

  // Per-second cortical activation curve. The TRIBE Modal service emits
  // `activationCurve: { duration_s, regions: { [name]: number[] } }` when
  // available; carry it through to the user's fingerprint so future winners
  // can be averaged against it. Absent on older sims — stays null.
  const newCurve =
    result.activationCurve && typeof result.activationCurve === "object"
      ? (result.activationCurve as { duration_s?: number; regions?: Record<string, number[]> })
      : null;

  const existing = await getUserFingerprint(userId);

  let regionVector: Array<{ name: string; score: number }>;
  let avgScore: number;
  let sampleCount: number;

  if (!existing) {
    regionVector = CANONICAL_REGIONS.map((name, i) => ({ name, score: newVec[i] }));
    avgScore = score;
    sampleCount = 1;
  } else {
    const oldVec = Array.isArray(existing.regionVector)
      ? (existing.regionVector as Array<{ name: string; score: number }>).map((r) => Number(r.score) || 0)
      : new Array(CANONICAL_REGIONS.length).fill(0);
    const n = (existing.sampleCount ?? 0) + 1;
    regionVector = CANONICAL_REGIONS.map((name, i) => ({
      name,
      score: Math.round(((oldVec[i] ?? 0) * (n - 1) + newVec[i]) / n),
    }));
    avgScore = Math.round(((existing.avgNeuralViralityScore ?? 0) * (n - 1) + score) / n);
    sampleCount = n;
  }

  // Aggregate activation curves: average each region's per-second series with
  // the existing curve (truncating/padding to the shorter duration).
  let mergedCurve: { duration_s: number; regions: Record<string, number[]> } | null = null;
  const existingCurve = (existing?.activationCurve ?? null) as
    | { duration_s?: number; regions?: Record<string, number[]> }
    | null;
  if (newCurve?.regions) {
    const dur = Math.min(
      Number(newCurve.duration_s ?? 0) || 0,
      Number(existingCurve?.duration_s ?? newCurve.duration_s ?? 0) || 0,
    ) || Number(newCurve.duration_s ?? 0);
    const out: Record<string, number[]> = {};
    const n = sampleCount;
    for (const [name, series] of Object.entries(newCurve.regions)) {
      const oldSeries = existingCurve?.regions?.[name] ?? [];
      const len = dur > 0 ? Math.min(dur, series.length) : series.length;
      out[name] = new Array(len).fill(0).map((_, t) => {
        const oldVal = oldSeries[t] ?? 0;
        const newVal = series[t] ?? 0;
        return Math.round(((oldVal * (n - 1)) + newVal) / n);
      });
    }
    const fallbackLen = Math.max(0, ...Object.values(out).map((s) => s.length));
    mergedCurve = { duration_s: dur || fallbackLen, regions: out };
  } else if (existingCurve) {
    mergedCurve = existingCurve as { duration_s: number; regions: Record<string, number[]> };
  }

  // Wrap both writes in a single transaction so a crash between the
  // fingerprint upsert and the simulation flip can never leave the user's
  // running mean updated for a sim that isn't recorded as a winner (which
  // would let the same sim be marked twice and double-counted).
  await db.transaction(async (tx) => {
    await tx
      .insert(winningFingerprintsTable)
      .values({
        userId,
        regionVector,
        avgNeuralViralityScore: avgScore,
        sampleCount,
        lastWinnerSimulationId: simulationId,
        activationCurve: mergedCurve,
      })
      .onConflictDoUpdate({
        target: winningFingerprintsTable.userId,
        set: {
          regionVector,
          avgNeuralViralityScore: avgScore,
          sampleCount,
          lastWinnerSimulationId: simulationId,
          activationCurve: mergedCurve,
          updatedAt: new Date(),
        },
      });

    await tx
      .update(simulationsTable)
      .set({ isWinner: true })
      .where(eq(simulationsTable.id, simulationId));
  });

  return {
    ok: true,
    fingerprint: { userId, regionVector, avgNeuralViralityScore: avgScore, sampleCount },
  };
}
