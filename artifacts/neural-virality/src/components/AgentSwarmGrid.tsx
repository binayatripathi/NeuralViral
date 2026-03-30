import React from "react";
import { motion, AnimatePresence } from "framer-motion";

export type ReactionType = "like" | "comment" | "intent_to_buy" | "question" | "anger" | "share" | "wow" | "scroll_past";

export interface SwarmPersona {
  name: string;
  age: number;
  archetype: string;
  shareProb: number;
  reaction: string;
  reactionType?: ReactionType;
}

const REACTION_CONFIG: Record<ReactionType, { color: string; bg: string; border: string; emoji: string; label: string }> = {
  like:          { color: "#4ade80", bg: "rgba(74,222,128,0.08)",   border: "rgba(74,222,128,0.25)",   emoji: "❤️",  label: "Like" },
  comment:       { color: "#60a5fa", bg: "rgba(96,165,250,0.08)",   border: "rgba(96,165,250,0.25)",   emoji: "💬",  label: "Comment" },
  intent_to_buy: { color: "#fbbf24", bg: "rgba(251,191,36,0.08)",   border: "rgba(251,191,36,0.25)",   emoji: "💰",  label: "Intent to Buy" },
  question:      { color: "#38bdf8", bg: "rgba(56,189,248,0.08)",   border: "rgba(56,189,248,0.25)",   emoji: "❓",  label: "Question" },
  anger:         { color: "#f87171", bg: "rgba(248,113,113,0.08)",  border: "rgba(248,113,113,0.25)",  emoji: "😡",  label: "Anger" },
  share:         { color: "#c084fc", bg: "rgba(192,132,252,0.08)",  border: "rgba(192,132,252,0.25)",  emoji: "🔄",  label: "Share" },
  wow:           { color: "#22d3ee", bg: "rgba(34,211,238,0.08)",   border: "rgba(34,211,238,0.25)",   emoji: "😮",  label: "Wow" },
  scroll_past:   { color: "#94a3b8", bg: "rgba(148,163,184,0.05)",  border: "rgba(148,163,184,0.15)",  emoji: "👻",  label: "Scroll Past" },
};

function getActivityTags(persona: SwarmPersona): string[] {
  const tags: string[] = [];
  const rt = (persona.reactionType ?? "scroll_past") as ReactionType;

  if (rt === "comment" || rt === "question") tags.push("Commented");
  if (rt === "share") tags.push("Shared");
  if (rt === "intent_to_buy") tags.push("Interested");
  if (rt === "anger") tags.push("Flagged Concern");
  if (rt === "like") tags.push("Liked");
  if (rt === "wow") tags.push("Amazed");
  if (rt === "scroll_past") tags.push("Scrolled Past");
  if (persona.shareProb >= 0.7) tags.push("High Share Prob");

  return tags;
}

interface AgentCardProps {
  persona: SwarmPersona;
  index: number;
}

function AgentCard({ persona, index }: AgentCardProps) {
  const rt = (persona.reactionType ?? "scroll_past") as ReactionType;
  const cfg = REACTION_CONFIG[rt];
  const activityTags = getActivityTags(persona);
  const hasComment = rt === "comment" || rt === "question";
  const isAnalyzing = persona.reaction === "Analyzing…";

  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, delay: index * 0.04, ease: [0.22, 1, 0.36, 1] }}
      className="relative rounded-xl border p-4 flex flex-col gap-2 min-h-[160px]"
      style={{
        background: cfg.bg,
        borderColor: cfg.border,
      }}
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-white truncate">{persona.name}</p>
          <p className="text-xs text-muted-foreground truncate">
            Age {persona.age} · {persona.archetype}
          </p>
        </div>
        {/* Reaction badge */}
        <div
          className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold shrink-0"
          style={{
            backgroundColor: cfg.bg,
            color: cfg.color,
            border: `1px solid ${cfg.border}`,
          }}
        >
          <span>{cfg.emoji}</span>
          <span>{cfg.label}</span>
        </div>
      </div>

      {/* Comment / reaction text */}
      {!isAnalyzing && (
        <p className="text-xs text-gray-300 italic leading-relaxed line-clamp-3">
          {hasComment ? `"${persona.reaction}"` : persona.reaction}
        </p>
      )}
      {isAnalyzing && (
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full border-2 border-white/20 border-t-white/60 animate-spin" />
          <span className="text-xs text-muted-foreground">Analyzing…</span>
        </div>
      )}

      {/* Activity tags */}
      {!isAnalyzing && activityTags.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-auto pt-1">
          {activityTags.map((tag) => (
            <span
              key={tag}
              className="text-[10px] font-medium px-1.5 py-0.5 rounded"
              style={{ backgroundColor: "rgba(255,255,255,0.06)", color: cfg.color }}
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Share probability mini bar */}
      {!isAnalyzing && (
        <div className="flex items-center gap-1.5 mt-0.5">
          <span className="text-[10px] text-muted-foreground shrink-0">Share</span>
          <div className="flex-1 bg-white/5 rounded-full h-1 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{ width: `${persona.shareProb * 100}%`, backgroundColor: cfg.color, opacity: 0.7 }}
            />
          </div>
          <span className="text-[10px] text-muted-foreground shrink-0">{Math.round(persona.shareProb * 100)}%</span>
        </div>
      )}
    </motion.div>
  );
}

interface AgentSwarmGridProps {
  personas: SwarmPersona[];
  visibleCount?: number;
  isLoading?: boolean;
}

export function AgentSwarmGrid({ personas, visibleCount, isLoading = false }: AgentSwarmGridProps) {
  const displayed = visibleCount !== undefined ? visibleCount : personas.length;
  const visiblePersonas = personas.slice(0, displayed);

  return (
    <div className="space-y-4">
      {/* Loading progress bar */}
      {isLoading && (
        <div className="flex items-center gap-3">
          <div className="flex-1 bg-white/5 rounded-full h-1.5 overflow-hidden">
            <motion.div
              className="h-full bg-accent rounded-full"
              animate={{ width: `${(displayed / 20) * 100}%` }}
              transition={{ duration: 0.3 }}
            />
          </div>
          <span className="text-xs text-muted-foreground shrink-0">
            {displayed} / 20 agents
          </span>
        </div>
      )}

      {/* Agent grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        <AnimatePresence>
          {visiblePersonas.map((persona, i) => (
            <AgentCard key={persona.name + i} persona={persona} index={i} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
