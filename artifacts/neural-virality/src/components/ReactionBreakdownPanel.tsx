import React from "react";
import { motion } from "framer-motion";

export type ReactionType = "like" | "comment" | "intent_to_buy" | "question" | "anger" | "share" | "wow" | "scroll_past";

const REACTION_CONFIG: Record<ReactionType, { color: string; emoji: string; label: string }> = {
  like:          { color: "#4ade80", emoji: "❤️",  label: "Like" },
  comment:       { color: "#60a5fa", emoji: "💬",  label: "Comment" },
  intent_to_buy: { color: "#fbbf24", emoji: "💰",  label: "Intent to Buy" },
  question:      { color: "#38bdf8", emoji: "❓",  label: "Question" },
  anger:         { color: "#f87171", emoji: "😡",  label: "Anger" },
  share:         { color: "#c084fc", emoji: "🔄",  label: "Share" },
  wow:           { color: "#22d3ee", emoji: "😮",  label: "Wow" },
  scroll_past:   { color: "#94a3b8", emoji: "👻",  label: "Scroll Past" },
};

interface SwarmPersona {
  name: string;
  age: number;
  archetype: string;
  shareProb: number;
  reaction: string;
  reactionType?: ReactionType;
}

interface ReactionBreakdownPanelProps {
  breakdown: Partial<Record<ReactionType, number>>;
  personas: SwarmPersona[];
}

export function ReactionBreakdownPanel({ breakdown, personas }: ReactionBreakdownPanelProps) {
  const total = Object.values(breakdown).reduce((s, v) => s + (v ?? 0), 0) || 1;

  const sorted = (Object.entries(breakdown) as [ReactionType, number][])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  const intentToBuyPersonas = personas
    .filter((p) => p.reactionType === "intent_to_buy")
    .slice(0, 2);

  const questionPersonas = personas
    .filter((p) => p.reactionType === "question")
    .slice(0, 2);

  return (
    <div className="space-y-4">
      {/* Bar breakdown */}
      <div className="space-y-2.5">
        {sorted.map(([type, count], i) => {
          const cfg = REACTION_CONFIG[type];
          const pct = (count / total) * 100;
          return (
            <motion.div
              key={type}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.04 }}
              className="flex items-center gap-3"
            >
              <span className="text-base w-6 text-center">{cfg.emoji}</span>
              <span className="text-xs text-muted-foreground w-24 shrink-0">{cfg.label}</span>
              <div className="flex-1 bg-white/5 rounded-full h-2 overflow-hidden">
                <motion.div
                  className="h-full rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.8, delay: i * 0.05, ease: "easeOut" }}
                  style={{ backgroundColor: cfg.color }}
                />
              </div>
              <span className="text-xs font-bold text-white w-6 text-right">{count}</span>
            </motion.div>
          );
        })}
      </div>

      {/* Callout cards */}
      {(intentToBuyPersonas.length > 0 || questionPersonas.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
          {intentToBuyPersonas.length > 0 && (
            <div className="rounded-xl border border-yellow-400/20 bg-yellow-400/5 p-4">
              <p className="text-xs font-semibold text-yellow-400 mb-2 flex items-center gap-1.5">
                💰 Top Purchase Intent
              </p>
              <div className="space-y-2">
                {intentToBuyPersonas.map((p, i) => (
                  <div key={i} className="text-xs">
                    <span className="text-yellow-300 font-medium">{p.archetype}</span>
                    <p className="text-gray-300 italic mt-0.5">"{p.reaction}"</p>
                  </div>
                ))}
              </div>
            </div>
          )}
          {questionPersonas.length > 0 && (
            <div className="rounded-xl border border-sky-400/20 bg-sky-400/5 p-4">
              <p className="text-xs font-semibold text-sky-400 mb-2 flex items-center gap-1.5">
                ❓ Top Questions
              </p>
              <div className="space-y-2">
                {questionPersonas.map((p, i) => (
                  <div key={i} className="text-xs">
                    <span className="text-sky-300 font-medium">{p.archetype}</span>
                    <p className="text-gray-300 italic mt-0.5">"{p.reaction}"</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AudienceReactionsInline({ breakdown }: { breakdown: Partial<Record<ReactionType, number>> }) {
  const entries = (Object.entries(breakdown) as [ReactionType, number][])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  const intentCount = breakdown["intent_to_buy"] ?? 0;
  const angerCount = breakdown["anger"] ?? 0;

  const insight = (() => {
    if (intentCount >= 3) return `${intentCount} agents signalled purchase intent — consider adding a CTA.`;
    if (angerCount >= 3) return `${angerCount} agents reacted with anger — review messaging tone.`;
    if (intentCount >= 1 && angerCount >= 1) return `Mixed signals: purchase intent and anger both present.`;
    const topEntry = entries[0];
    if (topEntry) return `Most common reaction: ${REACTION_CONFIG[topEntry[0]]?.label ?? topEntry[0]} (${topEntry[1]} agents).`;
    return null;
  })();

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-2">
        {entries.map(([type, count]) => {
          const cfg = REACTION_CONFIG[type];
          return (
            <span
              key={type}
              className="flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium"
              style={{ backgroundColor: `${cfg.color}18`, color: cfg.color, border: `1px solid ${cfg.color}30` }}
            >
              {cfg.emoji} {cfg.label} <span className="font-bold ml-0.5">{count}</span>
            </span>
          );
        })}
      </div>
      {insight && (
        <p className="text-xs text-muted-foreground italic">{insight}</p>
      )}
    </div>
  );
}
