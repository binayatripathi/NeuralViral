import React, { useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, RefreshCw, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getFriendlyFailure, type FailureReason } from "@/lib/failureMessages";

/**
 * Calm, branded failure card. Replaces the previous red error block under
 * the Simulate form and the empty Result page when a simulation ends in
 * status=failed. The raw axios/Modal/HTTP message is *not* shown by default
 * — it lives behind a "Show technical details" toggle for power users and
 * support.
 *
 * The parent owns the retry click (so it can call POST /simulations/:id/retry,
 * stream into the new sim id, etc.) — this component is intentionally dumb.
 */
export function FailureCard({
  failureReason,
  rawMessage,
  onRetry,
  retrying,
  retryDisabledReason,
  secondaryActions,
}: {
  failureReason: FailureReason | string | null | undefined;
  rawMessage?: string | null;
  onRetry: () => void;
  retrying?: boolean;
  /** When set, disables the retry button and shows this reason underneath. */
  retryDisabledReason?: string | null;
  /** Optional extra buttons (e.g. "Choose a different file") rendered next to Try Again. */
  secondaryActions?: React.ReactNode;
}) {
  const friendly = getFriendlyFailure(failureReason);
  const [showDetails, setShowDetails] = useState(false);
  const hasRawMessage = !!rawMessage && rawMessage.trim().length > 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-xl mx-auto text-center"
      data-testid="failure-card"
    >
      <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-amber-500/10 border border-amber-400/30 flex items-center justify-center">
        <AlertTriangle className="w-8 h-8 text-amber-300" />
      </div>
      <h2 className="text-2xl font-bold text-white mb-3" data-testid="failure-headline">
        {friendly.headline}
      </h2>
      <p className="text-muted-foreground mb-6">{friendly.body}</p>

      <div className="flex flex-col sm:flex-row gap-3 justify-center mb-4">
        <Button
          size="lg"
          onClick={onRetry}
          disabled={retrying || !!retryDisabledReason}
          className="h-12 px-6 rounded-xl bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 text-white border-0"
          data-testid="failure-retry-button"
        >
          <RefreshCw className={`mr-2 w-4 h-4 ${retrying ? "animate-spin" : ""}`} />
          {retrying ? "Retrying…" : friendly.retryLabel}
        </Button>
        {secondaryActions}
      </div>

      {retryDisabledReason && (
        <p className="text-xs text-amber-300/80 mb-4">{retryDisabledReason}</p>
      )}

      {hasRawMessage && (
        <div className="mt-2 text-left max-w-md mx-auto">
          <button
            type="button"
            onClick={() => setShowDetails((s) => !s)}
            className="text-xs text-muted-foreground hover:text-white inline-flex items-center gap-1 transition-colors"
            data-testid="failure-details-toggle"
          >
            {showDetails ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            {showDetails ? "Hide technical details" : "Show technical details"}
          </button>
          {showDetails && (
            <div
              className="mt-2 bg-black/40 border border-white/10 rounded-lg p-3 text-left"
              data-testid="failure-details-body"
            >
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
                Raw error
              </p>
              <pre className="text-xs text-white/80 break-words whitespace-pre-wrap font-mono">
                {rawMessage}
              </pre>
              {failureReason && (
                <p className="text-[10px] text-muted-foreground mt-2">
                  Code: <span className="font-mono">{failureReason}</span>
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
