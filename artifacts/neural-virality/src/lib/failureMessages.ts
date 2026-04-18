// Friendly, user-facing messages for the failure card on the Simulate /
// Result pages. Keep the keys in sync with the FailureReason union exported
// from artifacts/api-server/src/routes/simulate.ts (classifyFailureReason)
// and the documented values on simulationsTable.failureReason.
//
// The raw underlying message (axios / Modal / yt-dlp text) is *not* rendered
// at the top of the card — it lives behind a "Show technical details" toggle.

export type FailureReason =
  | "gpu_cold_start"
  | "gpu_unavailable"
  | "upload_invalid"
  | "unknown";

export interface FriendlyFailure {
  headline: string;
  body: string;
  /** Short button label for the primary retry action. */
  retryLabel: string;
}

const FALLBACK: FriendlyFailure = {
  headline: "Something interrupted your review",
  body: "We hit an unexpected hiccup while running your neural review. Trying again usually clears it.",
  retryLabel: "Try again",
};

const FRIENDLY_FAILURE_MESSAGES: Record<FailureReason, FriendlyFailure> = {
  gpu_cold_start: {
    headline: "Our brain-prediction GPUs are warming up",
    body: "This usually clears in under a minute. We'll re-run your review against the same upload — no need to re-paste anything.",
    retryLabel: "Try again",
  },
  gpu_unavailable: {
    headline: "Our prediction GPUs are momentarily unavailable",
    body: "The neural inference service didn't respond in time. It's almost always back within a minute or two — give it another go.",
    retryLabel: "Try again",
  },
  upload_invalid: {
    headline: "We couldn't process that upload",
    body: "The link or file we tried to fetch didn't come through cleanly. You can retry as-is, or swap in a different upload.",
    retryLabel: "Try again",
  },
  unknown: FALLBACK,
};

export function getFriendlyFailure(reason?: string | null): FriendlyFailure {
  if (!reason) return FALLBACK;
  return (
    FRIENDLY_FAILURE_MESSAGES[reason as FailureReason] ?? FALLBACK
  );
}

/**
 * Transient codes the Simulate page silently auto-retries once before
 * surfacing a failure card to the user. Keep this list narrow — only
 * include reasons where a second identical request has a real chance of
 * succeeding without user intervention.
 */
export function isTransientFailure(reason?: string | null): boolean {
  return reason === "gpu_cold_start";
}
