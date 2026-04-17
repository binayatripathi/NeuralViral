import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Video, Sparkles, Play, Send, Edit2, Check,
  RefreshCw, Lock, ChevronUp, TrendingUp, TrendingDown, Minus, Clock,
  CheckCircle2, Calendar,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";

// ─── Types ─────────────────────────────────────────────────────────────────

export interface ContentVariant {
  rank: number;
  description: string;
  score: number;
  improvements: string[];
}

interface Veo3Prompt {
  prompt: string;
  cameraShot: string;
  subject: string;
  action: string;
  setting: string;
  styleLighting: string;
  audioSfx: string;
}

type GenerationStage = "hook" | "core" | "cta" | "stitching" | "ready" | "failed";

interface GeneratedVariant {
  id: string;
  variantIndex: number;
  status: "queued" | "generating" | "ready" | "failed";
  stage?: GenerationStage;
  queuePosition?: number;
  queueLength?: number;
  videoUrl?: string;
  predictedScore?: number;
  originalScore?: number;
  scoreDelta?: number;
  durationSeconds?: number;
  errorMessage?: string;
  prompt: string;
}

interface StoredVariant {
  id: string;
  simulationId: string;
  userId: string;
  suggestionIndex: number;
  variantIndex: number;
  prompt: string;
  status: string;
  videoUrl?: string | null;
  thumbnailUrl?: string | null;
  predictedScore?: number | null;
  originalScore?: number | null;
  durationSeconds?: number | null;
  errorMessage?: string | null;
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function ScoreDelta({ delta }: { delta: number }) {
  const abs = Math.abs(delta);
  if (delta > 0) return (
    <span className="flex items-center gap-1 text-green-400 font-bold text-sm">
      <TrendingUp className="w-3.5 h-3.5" />
      +{abs} pts
    </span>
  );
  if (delta < 0) return (
    <span className="flex items-center gap-1 text-red-400 font-bold text-sm">
      <TrendingDown className="w-3.5 h-3.5" />
      {delta} pts
    </span>
  );
  return (
    <span className="flex items-center gap-1 text-muted-foreground font-bold text-sm">
      <Minus className="w-3.5 h-3.5" />
      0 pts
    </span>
  );
}

function VideoThumbnail({ url, label, durationSeconds, onClick }: { url: string; label: string; durationSeconds?: number; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="relative rounded-xl overflow-hidden bg-black/40 border border-white/10 aspect-video w-full group focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
      aria-label={`Open ${label} in full-screen player`}
    >
      <video
        src={url}
        className="w-full h-full object-cover pointer-events-none"
        playsInline
        preload="metadata"
        muted
      />
      <div className="absolute inset-0 bg-black/30 group-hover:bg-black/20 transition-colors" />
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="w-12 h-12 rounded-full bg-black/60 border border-white/20 flex items-center justify-center group-hover:scale-110 transition-transform">
          <Play className="w-5 h-5 text-white ml-0.5" />
        </div>
      </div>
      <div className="absolute bottom-2 left-2 right-2 flex items-center gap-2">
        <Badge className="bg-black/70 text-white border-0 text-xs">{label}</Badge>
        {durationSeconds != null && (
          <Badge className="bg-black/70 text-white border-0 text-xs flex items-center gap-1">
            <Clock className="w-2.5 h-2.5" />
            ~{durationSeconds}s
          </Badge>
        )}
      </div>
    </button>
  );
}

// ─── Stage progress labels ──────────────────────────────────────────────────

const STAGE_LABELS: Record<GenerationStage, string> = {
  hook: "Generating hook…",
  core: "Generating main scene…",
  cta: "Generating CTA…",
  stitching: "Stitching scenes…",
  ready: "Ready",
  failed: "Failed",
};

function StageProgress({ stage }: { stage: GenerationStage }) {
  const steps: GenerationStage[] = ["hook", "core", "cta", "stitching"];
  const currentIdx = steps.indexOf(stage);

  return (
    <div className="space-y-1.5 mt-2">
      <p className="text-[10px] font-medium text-yellow-400 animate-pulse">
        {STAGE_LABELS[stage]}
      </p>
      <div className="flex gap-1">
        {steps.map((s, idx) => (
          <div
            key={s}
            className={`flex-1 h-1 rounded-full transition-all ${
              idx < currentIdx
                ? "bg-green-500"
                : idx === currentIdx
                ? "bg-yellow-400"
                : "bg-white/10"
            }`}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Main Panel ────────────────────────────────────────────────────────────

interface VideoGeneratorPanelProps {
  suggestion: ContentVariant;
  suggestionIndex: number;
  simulationId: string;
  creditsBalance: number;
  onOpenPublisher: (variant: { description: string; score: number; improvements: string[]; videoUrl?: string }) => void;
  existingVariants?: StoredVariant[];
}

export function VideoGeneratorPanel({
  suggestion,
  suggestionIndex,
  simulationId,
  creditsBalance,
  onOpenPublisher,
  existingVariants = [],
}: VideoGeneratorPanelProps) {
  const canGenerate = creditsBalance >= 2;
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [prompts, setPrompts] = useState<{ variants: Veo3Prompt[] } | null>(null);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const [generatedVariants, setGeneratedVariants] = useState<GeneratedVariant[]>([]);
  const [modalVideo, setModalVideo] = useState<{ url: string; title?: string; subtitle?: string } | null>(null);
  const [publishModal, setPublishModal] = useState<{ variantId: string; variantLabel: string; videoUrl: string } | null>(null);
  const [publishedVariants, setPublishedVariants] = useState<Record<string, { postizPostId: string | null; scheduledAt: string | null; publishedVariantId?: string }>>({});
  const abortRef = useRef<AbortController | null>(null);

  // Load existing variants from DB on mount
  useEffect(() => {
    if (existingVariants.length > 0) {
      const mapped: GeneratedVariant[] = existingVariants.map((sv) => ({
        id: sv.id,
        variantIndex: sv.variantIndex,
        status: sv.status === "ready" ? "ready" : sv.status === "failed" ? "failed" : "queued",
        videoUrl: sv.videoUrl ?? undefined,
        predictedScore: sv.predictedScore ?? undefined,
        originalScore: sv.originalScore ?? undefined,
        scoreDelta: sv.predictedScore != null && sv.originalScore != null
          ? sv.predictedScore - sv.originalScore
          : undefined,
        durationSeconds: sv.durationSeconds ?? undefined,
        errorMessage: sv.errorMessage ?? undefined,
        prompt: sv.prompt,
      }));
      setGeneratedVariants(mapped);
    }
  }, []);

  const loadPrompts = useCallback(async () => {
    try {
      const res = await fetch(
        `${BASE}/api/simulations/${simulationId}/generate-variants/prompts?suggestionIndex=${suggestionIndex}`,
        { method: "GET" },
      );
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      setPrompts({ variants: data.prompts });
    } catch (err) {
      toast({ title: "Failed to load prompts", description: String(err), variant: "destructive" });
    }
  }, [simulationId, suggestionIndex, suggestion]);

  const startGeneration = useCallback(async () => {
    if (isGenerating) return;
    setIsGenerating(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    // Initialize 2 variant slots
    const initial: GeneratedVariant[] = [0, 1].map((i) => ({
      id: `pending-${i}`,
      variantIndex: i,
      status: "queued",
      prompt: prompts?.variants[i]?.prompt ?? suggestion.description,
    }));
    setGeneratedVariants(initial);

    try {
      const res = await fetch(`${BASE}/api/simulations/${simulationId}/generate-variants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          suggestionIndex,
          prompts: prompts?.variants.map((p) => p.prompt),
        }),
      });

      if (!res.ok) throw new Error(await res.text());
      if (!res.body) throw new Error("No response body");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const event = JSON.parse(line.slice(6));
            handleSSEEvent(event);
          } catch {
            // ignore parse errors
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        toast({ title: "Generation failed", description: String(err), variant: "destructive" });
        setGeneratedVariants((prev) =>
          prev.map((v) => v.status === "queued" || v.status === "generating"
            ? { ...v, status: "failed", errorMessage: String(err) }
            : v
          )
        );
      }
    } finally {
      setIsGenerating(false);
      abortRef.current = null;
    }
  }, [isGenerating, simulationId, suggestionIndex, suggestion, prompts]);

  function handleSSEEvent(event: Record<string, unknown>) {
    const type = event.type as string;
    const variantIndex = event.variantIndex as number | undefined;

    if (type === "queued") {
      const variantId = event.variantId as string | undefined;
      const queuePosition = event.queuePosition as number | undefined;
      const queueLength = event.queueLength as number | undefined;
      setGeneratedVariants((prev) =>
        prev.map((v) =>
          v.variantIndex === variantIndex
            ? { ...v, status: "queued", id: variantId ?? v.id, queuePosition, queueLength }
            : v
        )
      );
    } else if (type === "progress") {
      const variantId = event.variantId as string | undefined;
      const stage = event.stage as GenerationStage | undefined;
      setGeneratedVariants((prev) =>
        prev.map((v) =>
          v.variantIndex === variantIndex
            ? {
                ...v,
                status: "generating",
                stage,
                id: variantId ?? v.id,
                queuePosition: undefined,
                queueLength: undefined,
              }
            : v
        )
      );
    } else if (type === "variant_ready") {
      const variantId = event.variantId as string;
      const videoUrl = event.videoUrl as string;
      const predictedScore = event.predictedScore as number | undefined;
      const originalScore = event.originalScore as number | undefined;
      const durationSeconds = event.durationSeconds as number | undefined;
      setGeneratedVariants((prev) =>
        prev.map((v) =>
          v.variantIndex === variantIndex
            ? {
                ...v,
                id: variantId,
                status: "ready",
                stage: "ready",
                videoUrl,
                predictedScore,
                originalScore,
                scoreDelta: predictedScore != null && originalScore != null
                  ? predictedScore - originalScore
                  : undefined,
                durationSeconds,
              }
            : v
        )
      );
    } else if (type === "variant_failed") {
      const errorMessage = event.errorMessage as string | undefined;
      setGeneratedVariants((prev) =>
        prev.map((v) =>
          v.variantIndex === variantIndex
            ? { ...v, status: "failed", stage: "failed", errorMessage }
            : v
        )
      );
    }
  }

  const handleOpen = async () => {
    setIsOpen(true);
    if (!prompts) await loadPrompts();
  };

  // If already have generated variants, open directly
  const hasExistingVideos = generatedVariants.some((v) => v.status === "ready");

  return (
    <div className="mt-3 border border-white/10 rounded-xl overflow-hidden">
      {/* Header toggle */}
      <button
        onClick={() => (isOpen ? setIsOpen(false) : handleOpen())}
        className="w-full flex items-center justify-between px-4 py-3 bg-white/5 hover:bg-white/8 transition-colors group"
      >
        <div className="flex items-center gap-2">
          <Video className="w-4 h-4 text-purple-400" />
          <span className="text-sm font-semibold text-white">Generate Social Videos</span>
          <Badge className="bg-purple-500/20 text-purple-300 border-purple-400/30 text-[10px] px-1.5 py-0">
            2 variants · ~24s each
          </Badge>
          {!canGenerate && (
            <Badge className="bg-amber-500/20 text-amber-300 border-amber-400/30 text-[10px] px-1.5 py-0 flex items-center gap-1">
              <Lock className="w-2.5 h-2.5" />
              2 credits
            </Badge>
          )}
        </div>
        <ChevronUp className={`w-4 h-4 text-muted-foreground transition-transform ${isOpen ? "" : "rotate-180"}`} />
      </button>

      {isOpen && (
        <div className="px-4 pb-4 pt-3 space-y-4">
          {/* Prompts section */}
          {prompts && (
            <div className="space-y-2">
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Scene Prompts</p>
              {prompts.variants.map((p, idx) => (
                <div key={idx} className="rounded-lg bg-white/5 border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-semibold text-purple-400">
                        {idx === 0 ? "Swarm Amplifier" : "Friction Breaker"}
                      </span>
                      <Badge className="text-[9px] px-1 py-0 bg-white/5 border-white/10 text-muted-foreground">
                        Hook · Core · CTA
                      </Badge>
                    </div>
                    {editingIdx === idx ? (
                      <button
                        onClick={() => {
                          setPrompts((prev) => {
                            if (!prev) return prev;
                            const updated = [...prev.variants];
                            updated[idx] = { ...updated[idx], prompt: editValue };
                            return { variants: updated };
                          });
                          setEditingIdx(null);
                        }}
                        className="text-green-400 hover:text-green-300"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setEditingIdx(idx);
                          setEditValue(p.prompt);
                        }}
                        className="text-muted-foreground hover:text-white"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {editingIdx === idx ? (
                    <Textarea
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      className="text-xs bg-white/5 border-white/10 text-white min-h-[80px] resize-none"
                    />
                  ) : (
                    <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-3">{p.prompt}</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Generation status cards */}
          {generatedVariants.length > 0 && (
            <div className="space-y-3">
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Generation Status</p>
              <div className="grid grid-cols-2 gap-2">
                {generatedVariants.map((v) => {
                  const variantLabels = ["Swarm Amplifier", "Friction Breaker"];
                  const variantLabel = variantLabels[v.variantIndex] ?? `Variant ${v.variantIndex + 1}`;
                  return (
                  <div
                    key={v.id}
                    className={`rounded-lg border p-3 text-xs transition-all ${
                      v.status === "ready"
                        ? "border-green-500/30 bg-green-500/5"
                        : v.status === "failed"
                        ? "border-red-500/30 bg-red-500/5"
                        : v.status === "generating"
                        ? "border-yellow-400/30 bg-yellow-400/5"
                        : "border-white/10 bg-white/5"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-white text-[11px]">{variantLabel}</span>
                      <span className={`text-[10px] font-medium ${
                        v.status === "ready" ? "text-green-400"
                        : v.status === "failed" ? "text-red-400"
                        : v.status === "generating" ? "text-yellow-400"
                        : "text-muted-foreground"
                      }`}>
                        {v.status === "generating" && v.stage
                          ? STAGE_LABELS[v.stage].replace("…", "")
                          : v.status === "queued" && v.queuePosition != null
                            ? v.queueLength != null
                              ? `Queued · position ${v.queuePosition} of ${v.queueLength}`
                              : v.queuePosition === 1
                                ? "Queued · next up"
                                : `Queued · position ${v.queuePosition}`
                            : v.status}
                      </span>
                    </div>
                    {v.status === "generating" && v.stage && <StageProgress stage={v.stage} />}
                    {v.status === "failed" && v.errorMessage && (
                      <p className="text-red-400 text-[10px] mt-1 line-clamp-2">{v.errorMessage}</p>
                    )}
                    {v.status === "ready" && v.predictedScore != null && (
                      <div className="mt-1">
                        <span className="text-xs font-bold text-white">{v.predictedScore}</span>
                        <span className="text-[10px] text-muted-foreground ml-1">NVS</span>
                        {v.durationSeconds != null && (
                          <span className="text-[10px] text-blue-400 ml-2 flex items-center gap-0.5 inline-flex">
                            <Clock className="w-2.5 h-2.5" />
                            ~{v.durationSeconds}s
                          </span>
                        )}
                        <div className="mt-0.5">
                          <ScoreDelta delta={v.scoreDelta ?? 0} />
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>

              {/* Video cards when ready */}
              {generatedVariants.some((v) => v.status === "ready") && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Generated Videos</p>
                    <span className="text-[10px] text-purple-400 bg-purple-400/10 border border-purple-400/20 rounded px-1.5 py-0.5">MiroFish swarm-informed</span>
                    <span className="text-[10px] text-blue-400 bg-blue-400/10 border border-blue-400/20 rounded px-1.5 py-0.5 flex items-center gap-1">
                      <Clock className="w-2.5 h-2.5" />
                      3-scene · 15-20s
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {generatedVariants
                      .filter((v) => v.status === "ready" && v.videoUrl)
                      .map((v) => {
                        const variantLabels = ["Swarm Amplifier", "Friction Breaker"];
                        const variantLabel = variantLabels[v.variantIndex] ?? `Variant ${v.variantIndex + 1}`;
                        const variantDescriptions = [
                          "Optimized for highest-converting personas",
                          "Crafted to convert skeptical audiences",
                        ];
                        const variantDesc = variantDescriptions[v.variantIndex] ?? "";
                        return (
                        <div key={v.id} className="space-y-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <p className="text-xs font-semibold text-purple-400">{variantLabel}</p>
                              {v.durationSeconds != null && (
                                <Badge className="bg-blue-500/20 text-blue-300 border-blue-400/30 text-[10px] px-1.5 py-0 flex items-center gap-1">
                                  <Clock className="w-2.5 h-2.5" />
                                  ~{v.durationSeconds}s
                                </Badge>
                              )}
                            </div>
                            <p className="text-[10px] text-muted-foreground">{variantDesc}</p>
                          </div>
                          <VideoThumbnail
                            url={v.videoUrl!}
                            label={variantLabel}
                            durationSeconds={v.durationSeconds}
                            onClick={() =>
                              setModalVideo({
                                url: v.videoUrl!,
                                title: variantLabel,
                                subtitle: [variantDesc, v.predictedScore != null ? `${v.predictedScore} NVS` : null].filter(Boolean).join(" · "),
                              })
                            }
                          />

                          {/* Score display */}
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-sm font-bold text-white">{v.predictedScore}</span>
                              <span className="text-xs text-muted-foreground ml-1">NVS</span>
                            </div>
                            {v.scoreDelta != null && <ScoreDelta delta={v.scoreDelta} />}
                          </div>

                          {/* Post to Social button / published badge */}
                          {publishedVariants[v.id] ? (
                            <div className="w-full rounded-lg border border-green-500/30 bg-green-500/10 px-3 py-2 flex items-center gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-green-400 shrink-0" />
                              <span className="text-xs font-medium text-green-300 flex-1">
                                {publishedVariants[v.id].scheduledAt
                                  ? `Scheduled · ${new Date(publishedVariants[v.id].scheduledAt!).toLocaleDateString()}`
                                  : "Posted to Postiz"}
                              </span>
                              {publishedVariants[v.id].scheduledAt
                                ? <Calendar className="w-3 h-3 text-green-400 shrink-0" />
                                : publishedVariants[v.id].postizPostId && (
                                    <a
                                      href={`https://postiz.com/posts/${publishedVariants[v.id].postizPostId}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-green-400 hover:text-green-300 underline text-[10px] shrink-0"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      View
                                    </a>
                                  )
                              }
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-blue-400/40 text-blue-400 hover:bg-blue-400/10 gap-1.5 w-full"
                              onClick={() => {
                                setPublishModal({
                                  variantId: v.id,
                                  variantLabel: variantLabel,
                                  videoUrl: v.videoUrl!,
                                });
                                onOpenPublisher({
                                  description: variantLabel,
                                  score: v.predictedScore ?? suggestion.score,
                                  improvements: suggestion.improvements,
                                  videoUrl: v.videoUrl!,
                                });
                              }}
                            >
                              <Send className="w-3.5 h-3.5" />
                              Post to Social
                            </Button>
                          )}
                        </div>
                        );
                      })}
                  </div>

                  {/* Re-generate button */}
                  {!isGenerating && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-purple-400/40 text-purple-400 hover:bg-purple-400/10 gap-1.5"
                      onClick={async () => {
                        setGeneratedVariants([]);
                        if (!prompts) await loadPrompts();
                      }}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Regenerate
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Generate / Start button */}
          {!isGenerating && !hasExistingVideos && (
            <Button
              size="sm"
              className="w-full bg-purple-600 hover:bg-purple-700 text-white gap-2"
              disabled={!canGenerate}
              onClick={async () => {
                if (!prompts) await loadPrompts();
                startGeneration();
              }}
            >
              <Sparkles className="w-4 h-4" />
              {canGenerate
                ? `Generate 2 Videos · 2 credits (you have ${creditsBalance})`
                : `Need 2 credits — you have ${creditsBalance}`}
            </Button>
          )}

          {isGenerating && (
            <Button
              size="sm"
              variant="outline"
              className="w-full border-red-400/40 text-red-400 hover:bg-red-400/10 gap-2"
              onClick={() => {
                abortRef.current?.abort();
                setIsGenerating(false);
              }}
            >
              <RefreshCw className="w-4 h-4 animate-spin" />
              Cancel Generation
            </Button>
          )}
        </div>
      )}

      {modalVideo && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setModalVideo(null)}
        >
          <div className="max-w-4xl w-full" onClick={(e) => e.stopPropagation()}>
            <video src={modalVideo.url} controls autoPlay className="w-full rounded-xl" />
            {modalVideo.title && (
              <p className="text-white text-sm mt-3 font-medium">{modalVideo.title}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
