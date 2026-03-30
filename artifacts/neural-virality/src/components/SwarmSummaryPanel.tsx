import React from "react";
import { motion } from "framer-motion";

export type ReactionType = "like" | "comment" | "intent_to_buy" | "question" | "anger" | "share" | "wow" | "scroll_past";

export interface SwarmPersona {
  name: string;
  age: number;
  archetype: string;
  shareProb: number;
  reaction: string;
  reactionType?: ReactionType;
}

const REACTION_CONFIG: Record<ReactionType, { color: string; emoji: string; label: string }> = {
  like:          { color: "#4ade80", emoji: "❤️",  label: "Likes" },
  comment:       { color: "#60a5fa", emoji: "💬",  label: "Comments" },
  intent_to_buy: { color: "#fbbf24", emoji: "💰",  label: "Intent to Buy" },
  question:      { color: "#38bdf8", emoji: "❓",  label: "Questions" },
  anger:         { color: "#f87171", emoji: "😡",  label: "Anger" },
  share:         { color: "#c084fc", emoji: "🔄",  label: "Shares" },
  wow:           { color: "#22d3ee", emoji: "😮",  label: "Wow" },
  scroll_past:   { color: "#94a3b8", emoji: "👻",  label: "Scroll Past" },
};

const POSITIVE_TYPES: ReactionType[] = ["like", "intent_to_buy", "share", "wow", "comment"];

interface SwarmSummaryPanelProps {
  personas: SwarmPersona[];
}

export function SwarmSummaryPanel({ personas }: SwarmSummaryPanelProps) {
  if (!personas.length) return null;

  const total = personas.length;

  const counts: Record<ReactionType, number> = {
    like: 0, comment: 0, intent_to_buy: 0, question: 0,
    anger: 0, share: 0, wow: 0, scroll_past: 0,
  };
  for (const p of personas) {
    const rt = (p.reactionType ?? "scroll_past") as ReactionType;
    counts[rt]++;
  }

  const positiveCount = POSITIVE_TYPES.reduce((s, rt) => s + counts[rt], 0);
  const negativeCount = counts.anger + counts.scroll_past;
  const positiveRatio = positiveCount / total;

  const topCommentQuotes = personas
    .filter((p) => p.reactionType === "comment" && p.reaction && p.reaction !== "Analyzing…")
    .slice(0, 3);

  const topQuestions = personas
    .filter((p) => p.reactionType === "question" && p.reaction && p.reaction !== "Analyzing…")
    .slice(0, 3);

  const intentPersonas = personas.filter((p) => p.reactionType === "intent_to_buy");

  const verdict = (() => {
    if (positiveRatio >= 0.75) return { text: `${positiveCount} of ${total} agents reacted positively — strong viral potential`, color: "#4ade80", emoji: "🚀" };
    if (positiveRatio >= 0.5) return { text: `${positiveCount} of ${total} agents reacted positively — moderate viral potential`, color: "#fbbf24", emoji: "📈" };
    if (counts.anger >= 4) return { text: `${counts.anger} agents reacted with anger — review tone and messaging`, color: "#f87171", emoji: "⚠️" };
    return { text: `${positiveCount} of ${total} positive — mixed reception, refine targeting`, color: "#94a3b8", emoji: "🔍" };
  })();

  const sorted = (Object.entries(counts) as [ReactionType, number][])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-white/10 bg-gradient-to-b from-white/5 to-transparent p-6 space-y-6"
    >
      <div className="flex items-center gap-3">
        <span className="text-2xl">{verdict.emoji}</span>
        <div>
          <h3 className="text-base font-bold text-white">Swarm Verdict</h3>
          <p className="text-sm mt-0.5 font-medium" style={{ color: verdict.color }}>{verdict.text}</p>
        </div>
      </div>

      {/* Aggregate reaction bars */}
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Aggregate Reactions</p>
        <div className="space-y-2">
          {sorted.map(([rt, count], i) => {
            const cfg = REACTION_CONFIG[rt];
            const pct = (count / total) * 100;
            return (
              <motion.div
                key={rt}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.05 }}
                className="flex items-center gap-3"
              >
                <span className="text-sm w-5 text-center">{cfg.emoji}</span>
                <span className="text-xs text-muted-foreground w-28 shrink-0">{cfg.label}</span>
                <div className="flex-1 bg-white/5 rounded-full h-2 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full"
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.8, delay: i * 0.06, ease: "easeOut" }}
                    style={{ backgroundColor: cfg.color }}
                  />
                </div>
                <span className="text-xs font-bold text-white w-4 text-right">{count}</span>
              </motion.div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Top comment quotes */}
        {topCommentQuotes.length > 0 && (
          <div className="rounded-xl border border-blue-400/15 bg-blue-400/5 p-4">
            <p className="text-xs font-semibold text-blue-400 mb-3">💬 Top Agent Quotes</p>
            <div className="space-y-3">
              {topCommentQuotes.map((p, i) => (
                <div key={i} className="text-xs">
                  <span className="text-blue-300 font-medium">{p.name}</span>
                  <span className="text-muted-foreground ml-1">({p.archetype})</span>
                  <p className="text-gray-300 italic mt-0.5">"{p.reaction}"</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Top questions asked */}
        {topQuestions.length > 0 && (
          <div className="rounded-xl border border-sky-400/15 bg-sky-400/5 p-4">
            <p className="text-xs font-semibold text-sky-400 mb-3">❓ Top Questions Asked</p>
            <div className="space-y-3">
              {topQuestions.map((p, i) => (
                <div key={i} className="text-xs">
                  <span className="text-sky-300 font-medium">{p.name}</span>
                  <span className="text-muted-foreground ml-1">({p.archetype})</span>
                  <p className="text-gray-300 italic mt-0.5">"{p.reaction}"</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Intent to buy */}
        {intentPersonas.length > 0 && (
          <div className="rounded-xl border border-yellow-400/15 bg-yellow-400/5 p-4">
            <p className="text-xs font-semibold text-yellow-400 mb-3">💰 Purchase Intent Signals</p>
            <p className="text-sm font-bold text-yellow-300 mb-2">{intentPersonas.length} agent{intentPersonas.length !== 1 ? "s" : ""} showed purchase intent</p>
            <div className="space-y-1">
              {intentPersonas.slice(0, 4).map((p, i) => (
                <p key={i} className="text-xs text-muted-foreground">
                  <span className="text-yellow-300 font-medium">{p.name}</span>
                  <span className="ml-1">({p.archetype})</span>
                </p>
              ))}
              {intentPersonas.length > 4 && (
                <p className="text-xs text-muted-foreground">+ {intentPersonas.length - 4} more</p>
              )}
            </div>
          </div>
        )}

        {/* Anger / negative */}
        {counts.anger > 0 && (
          <div className="rounded-xl border border-red-400/15 bg-red-400/5 p-4">
            <p className="text-xs font-semibold text-red-400 mb-3">😡 Negative Reactions</p>
            <p className="text-sm font-bold text-red-300 mb-2">{counts.anger} anger · {counts.scroll_past} scroll past</p>
            <div className="space-y-2">
              {personas
                .filter((p) => p.reactionType === "anger" && p.reaction !== "Analyzing…")
                .slice(0, 2)
                .map((p, i) => (
                  <div key={i} className="text-xs">
                    <span className="text-red-300 font-medium">{p.name}</span>
                    <p className="text-gray-300 italic mt-0.5">"{p.reaction}"</p>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* Share distribution */}
        <div className="rounded-xl border border-purple-400/15 bg-purple-400/5 p-4">
          <p className="text-xs font-semibold text-purple-400 mb-3">🔄 Share Probability</p>
          <div className="space-y-2">
            {[
              { label: "High (≥70%)", count: personas.filter((p) => p.shareProb >= 0.7).length, color: "#c084fc" },
              { label: "Medium (40-69%)", count: personas.filter((p) => p.shareProb >= 0.4 && p.shareProb < 0.7).length, color: "#a78bfa" },
              { label: "Low (<40%)", count: personas.filter((p) => p.shareProb < 0.4).length, color: "#6d28d9" },
            ].map((tier) => (
              <div key={tier.label} className="flex items-center gap-2 text-xs">
                <span className="w-24 text-muted-foreground shrink-0">{tier.label}</span>
                <div className="flex-1 bg-white/5 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${(tier.count / total) * 100}%`, backgroundColor: tier.color }}
                  />
                </div>
                <span className="font-bold text-white w-4 text-right">{tier.count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function extractAgentInsights(personas: SwarmPersona[]) {
  const commentQuotes = personas
    .filter((p) => (p.reactionType === "comment" || p.reactionType === "question") && p.reaction && p.reaction !== "Analyzing…")
    .slice(0, 5)
    .map((p) => ({ name: p.name, archetype: p.archetype, reaction: p.reaction, reactionType: p.reactionType as ReactionType }));

  const intentPersonas = personas
    .filter((p) => p.reactionType === "intent_to_buy")
    .map((p) => p.name);

  const angerPersonas = personas
    .filter((p) => p.reactionType === "anger" && p.reaction && p.reaction !== "Analyzing…")
    .slice(0, 2)
    .map((p) => ({ name: p.name, reaction: p.reaction }));

  const questionPersonas = personas
    .filter((p) => p.reactionType === "question" && p.reaction && p.reaction !== "Analyzing…")
    .slice(0, 3)
    .map((p) => ({ name: p.name, reaction: p.reaction }));

  return { commentQuotes, intentPersonas, angerPersonas, questionPersonas };
}
