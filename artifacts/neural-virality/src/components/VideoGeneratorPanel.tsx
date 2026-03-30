import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Video, Sparkles, Play, Pause, Send, X, Edit2, Check,
  RefreshCw, Lock, ChevronDown, ChevronUp, TrendingUp, TrendingDown, Minus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { VideoActionButtons } from "@/components/VideoActionButtons";
import { buildCaption } from "@/lib/videoActions";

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

interface GeneratedVariant {
  id: string;
  variantIndex: number;
  status: "queued" | "generating" | "ready" | "failed";
  videoUrl?: string;
  predictedScore?: number;
  originalScore?: number;
  scoreDelta?: number;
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
  errorMessage?: string | null;
}

// ─── Lightbox ──────────────────────────────────────────────────────────────

export function VideoLightbox({ url, label, onClose, mediaType = "video" }: { url: string; label: string; onClose: () => void; mediaType?: "video" | "image" }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (mediaType === "video") videoRef.current?.play().catch(() => {});
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, mediaType]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative w-full max-w-4xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <span className="text-white font-semibold text-sm">{label}</span>
          <button
            onClick={onClose}
            className="text-white/70 hover:text-white transition-colors p-1 rounded-full hover:bg-white/10"
            aria-label="Close"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
        {mediaType === "image" ? (
          <img
            src={url}
            alt={label}
            className="w-full max-h-[80vh] rounded-xl object-contain bg-black"
          />
        ) : (
          <video
            ref={videoRef}
            src={url}
            controls
            autoPlay
            playsInline
            className="w-full max-h-[80vh] rounded-xl object-contain bg-black"
          />
        )}
      </div>
    </div>
  );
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

function VideoPlayer({ url, label }: { url: string; label: string }) {
  const [playing, setPlaying] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!videoRef.current) return;
    if (playing) {
      videoRef.current.pause();
      setPlaying(false);
    } else {
      setLightboxOpen(true);
    }
  };

  return (
    <>
      {lightboxOpen && (
        <VideoLightbox
          url={url}
          label={label}
          onClose={() => { setLightboxOpen(false); setPlaying(false); }}
        />
      )}
      <div
        className="relative rounded-xl overflow-hidden bg-black/40 border border-white/10 aspect-video cursor-pointer group"
        onClick={() => setLightboxOpen(true)}
        title="Click to play fullscreen"
      >
        <video
          ref={videoRef}
          src={url}
          className="w-full h-full object-cover"
          onEnded={() => setPlaying(false)}
          onPause={() => setPlaying(false)}
          playsInline
          preload="metadata"
        />
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-12 h-12 rounded-full bg-black/60 flex items-center justify-center transition-opacity group-hover:bg-black/80">
            <Play className="w-5 h-5 text-white ml-0.5" />
          </div>
        </div>
        <div className="absolute bottom-2 left-2 right-2 flex items-center gap-2">
          <Badge className="bg-black/70 text-white border-0 text-xs">{label}</Badge>
        </div>
      </div>
    </>
  );
}

// ─── Main Panel ────────────────────────────────────────────────────────────

interface VideoGeneratorPanelProps {
  suggestion: ContentVariant;
  suggestionIndex: number;
  simulationId: string;
  isPro: boolean;
  onOpenPublisher: (variant: { description: string; score: number; improvements: string[]; videoUrl?: string }) => void;
  existingVariants?: StoredVariant[];
}

export function VideoGeneratorPanel({
  suggestion,
  suggestionIndex,
  simulationId,
  isPro,
  onOpenPublisher,
  existingVariants = [],
}: VideoGeneratorPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [prompts, setPrompts] = useState<Veo3Prompt[] | null>(null);
  const [editedPrompts, setEditedPrompts] = useState<string[]>([]);
  const [isLoadingPrompts, setIsLoadingPrompts] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showEditPrompts, setShowEditPrompts] = useState(false);
  const [generatedVariants, setGeneratedVariants] = useState<GeneratedVariant[]>([]);
  const isGeneratingRef = useRef(false);
  const refreshedVariantIdsRef = useRef<Set<string>>(new Set());
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const sseRef = useRef<EventSource | null>(null);

  const hasExistingReady = generatedVariants.some((v) => v.status === "ready");

  const loadPrompts = useCallback(async () => {
    setIsLoadingPrompts(true);
    try {
      const res = await fetch(
        `${BASE}/api/simulations/${simulationId}/generate-variants/prompts?suggestionIndex=${suggestionIndex}`,
        { credentials: "include" },
      );
      if (!res.ok) throw new Error("Failed to load prompts");
      const data = await res.json() as { prompts: Veo3Prompt[] };
      setPrompts(data.prompts);
      setEditedPrompts(data.prompts.map((p) => p.prompt));
    } catch (err) {
      toast({ title: "Failed to load prompts", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
    } finally {
      setIsLoadingPrompts(false);
    }
  }, [simulationId, suggestionIndex, toast]);

  const handleOpen = async () => {
    setIsOpen(true);
    if (!prompts && !hasExistingReady) {
      await loadPrompts();
    }
  };

  const handleGenerate = async () => {
    setIsGenerating(true);
    setGeneratedVariants([
      { id: `queued-0`, variantIndex: 0, status: "queued", prompt: editedPrompts[0] ?? "" },
      { id: `queued-1`, variantIndex: 1, status: "queued", prompt: editedPrompts[1] ?? "" },
      { id: `queued-2`, variantIndex: 2, status: "queued", prompt: editedPrompts[2] ?? "" },
    ]);

    try {
      const body: { suggestionIndex: number; prompts?: string[] } = { suggestionIndex };
      if (showEditPrompts && editedPrompts.every((p) => p.trim())) {
        body.prompts = editedPrompts;
      }

      const eventSource = new EventSource(
        `${BASE}/api/simulations/${simulationId}/generate-variants`,
      );
      sseRef.current = eventSource;

      await fetch(`${BASE}/api/simulations/${simulationId}/generate-variants`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).then(async (res) => {
        if (!res.ok) {
          const errData = await res.json() as { error?: string; code?: string };
          if (errData.code === "PRO_REQUIRED") {
            toast({ title: "Pro plan required", description: "Upgrade to Pro to generate videos.", variant: "destructive" });
          } else {
            toast({ title: "Generation failed", description: errData.error ?? "Unknown error", variant: "destructive" });
          }
          setIsGenerating(false);
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) { setIsGenerating(false); return; }

        const decoder = new TextDecoder();
        let buffer = "";

        const processStream = async () => {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";

            for (const line of lines) {
              if (!line.startsWith("data: ")) continue;
              try {
                const event = JSON.parse(line.slice(6)) as {
                  type: string;
                  variantIndex?: number;
                  variantId?: string;
                  status?: string;
                  videoUrl?: string;
                  predictedScore?: number;
                  originalScore?: number;
                  scoreDelta?: number;
                  error?: string;
                  variantIds?: string[];
                };

                if (event.type === "started" && event.variantIds) {
                  setGeneratedVariants((prev) =>
                    prev.map((v, i) => ({ ...v, id: event.variantIds![i] ?? v.id })),
                  );
                } else if (event.type === "progress" && event.variantIndex != null) {
                  setGeneratedVariants((prev) =>
                    prev.map((v) =>
                      v.variantIndex === event.variantIndex
                        ? {
                            ...v,
                            status: (event.status as GeneratedVariant["status"]) ?? v.status,
                            videoUrl: event.videoUrl ?? v.videoUrl,
                            predictedScore: event.predictedScore ?? v.predictedScore,
                            originalScore: event.originalScore ?? v.originalScore,
                            scoreDelta: event.scoreDelta ?? v.scoreDelta,
                            errorMessage: event.error,
                          }
                        : v,
                    ),
                  );
                } else if (event.type === "done") {
                  setIsGenerating(false);
                  toast({ title: "Videos generated!", description: "3 video variants are ready." });
                } else if (event.type === "error") {
                  setIsGenerating(false);
                  toast({ title: "Generation error", description: event.error ?? "Unknown error", variant: "destructive" });
                }
              } catch {
                // ignore parse errors
              }
            }
          }
          setIsGenerating(false);
        };

        processStream().catch(() => setIsGenerating(false));
      });
    } catch (err) {
      console.error("Generate error:", err);
      toast({ title: "Failed to start generation", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    if (isGeneratingRef.current) return;
    const byIndex = new Map<number, StoredVariant>();
    existingVariants
      .filter((v) => v.suggestionIndex === suggestionIndex)
      .forEach((v) => byIndex.set(v.variantIndex, v));

    if (byIndex.size === 0) {
      setGeneratedVariants([]);
      return;
    }

    const mapped: GeneratedVariant[] = Array.from(byIndex.values()).map((v) => ({
      id: v.id,
      variantIndex: v.variantIndex,
      status: (v.status as GeneratedVariant["status"]),
      videoUrl: v.videoUrl ?? undefined,
      predictedScore: v.predictedScore ?? undefined,
      originalScore: v.originalScore ?? undefined,
      scoreDelta: v.predictedScore != null && v.originalScore != null ? v.predictedScore - v.originalScore : undefined,
      prompt: v.prompt,
    }));
    setGeneratedVariants(mapped);

    const now = Date.now();
    const ONE_DAY_MS = 24 * 60 * 60 * 1000;
    const readyNeedingRefresh = Array.from(byIndex.values()).filter((v) => {
      if (v.status !== "ready" || !v.videoUrl) return false;
      if (refreshedVariantIdsRef.current.has(v.id)) return false;
      try {
        const urlObj = new URL(v.videoUrl);

        const googDate = urlObj.searchParams.get("X-Goog-Date");
        const googExpires = urlObj.searchParams.get("X-Goog-Expires");
        if (googDate && googExpires) {
          const normalized = googDate.replace(
            /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
            "$1-$2-$3T$4:$5:$6Z",
          );
          const createdMs = new Date(normalized).getTime();
          const durationMs = Number(googExpires) * 1000;
          if (!isNaN(createdMs) && !isNaN(durationMs)) {
            const expiresAt = createdMs + durationMs;
            return expiresAt - now < ONE_DAY_MS;
          }
          return true;
        }

        const epochExpires = urlObj.searchParams.get("Expires");
        if (epochExpires) {
          const expiresMs = Number(epochExpires) * 1000;
          if (!isNaN(expiresMs) && expiresMs > 1_000_000_000_000) {
            return expiresMs - now < ONE_DAY_MS;
          }
        }

        const seParam = urlObj.searchParams.get("se");
        if (seParam) {
          const expiresMs = new Date(seParam).getTime();
          if (!isNaN(expiresMs)) {
            return expiresMs - now < ONE_DAY_MS;
          }
        }

        return false;
      } catch {
        return false;
      }
    });

    if (readyNeedingRefresh.length > 0) {
      Promise.all(
        readyNeedingRefresh.map(async (v) => {
          try {
            const res = await fetch(
              `${BASE}/api/simulations/${simulationId}/generated-variants/${v.id}/refresh-url`,
              { method: "POST", credentials: "include" },
            );
            if (!res.ok) return null;
            const data = await res.json() as { videoUrl: string };
            return { id: v.id, variantIndex: v.variantIndex, videoUrl: data.videoUrl };
          } catch {
            return null;
          }
        }),
      ).then((results) => {
        const updates = results.filter((r): r is { variantIndex: number; videoUrl: string; id: string } => r !== null);
        if (updates.length > 0) {
          setGeneratedVariants((prev) =>
            prev.map((v) => {
              const update = updates.find((u) => u.variantIndex === v.variantIndex);
              return update ? { ...v, videoUrl: update.videoUrl } : v;
            }),
          );
          void queryClient.invalidateQueries({ queryKey: ["generated-variants", simulationId] });
          updates.forEach((u) => {
            refreshedVariantIdsRef.current.add(u.id);
          });
        }
      }).catch(() => {});
    }
  }, [existingVariants, suggestionIndex, simulationId, queryClient]);

  useEffect(() => {
    isGeneratingRef.current = isGenerating;
  }, [isGenerating]);

  useEffect(() => {
    return () => {
      sseRef.current?.close();
    };
  }, []);

  const statusColors: Record<string, string> = {
    queued: "text-muted-foreground",
    generating: "text-yellow-400",
    ready: "text-green-400",
    failed: "text-red-400",
  };

  const statusLabels: Record<string, string> = {
    queued: "Queued",
    generating: "Generating…",
    ready: "Ready",
    failed: "Failed",
  };

  return (
    <div className="mt-4 pt-4 border-t border-white/10">
      {!isOpen ? (
        <div className="flex gap-2">
          {isPro ? (
            <Button
              size="sm"
              variant="outline"
              className="border-purple-400/40 text-purple-400 hover:bg-purple-400/10 gap-1.5 w-full"
              onClick={handleOpen}
            >
              <Video className="w-3.5 h-3.5" />
              {hasExistingReady ? "View Generated Videos" : "Generate 3 Videos"}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="border-white/20 text-muted-foreground cursor-not-allowed opacity-60 w-full gap-1.5"
              disabled
              title="Upgrade to Pro to generate videos"
            >
              <Lock className="w-3.5 h-3.5" />
              Generate 3 Videos (Pro)
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Video className="w-4 h-4 text-purple-400" />
              <span className="text-sm font-semibold text-white">Veo 3 Video Generation</span>
              {isGenerating && <RefreshCw className="w-3.5 h-3.5 text-purple-400 animate-spin" />}
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="text-muted-foreground hover:text-white transition-colors"
              aria-label="Collapse"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
          </div>

          {/* Prompt preview / edit */}
          {prompts && !hasExistingReady && !isGenerating && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Veo 3 Prompts (3 variants)
                </p>
                <button
                  onClick={() => setShowEditPrompts(!showEditPrompts)}
                  className="flex items-center gap-1 text-xs text-purple-400 hover:text-purple-300 transition-colors"
                >
                  <Edit2 className="w-3 h-3" />
                  {showEditPrompts ? "Hide" : "Edit Prompts"}
                </button>
              </div>

              {showEditPrompts ? (
                <div className="space-y-3">
                  {prompts.map((p, i) => (
                    <div key={i} className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground">Variant {i + 1}</label>
                      <Textarea
                        value={editedPrompts[i] ?? p.prompt}
                        onChange={(e) => setEditedPrompts((prev) => {
                          const next = [...prev];
                          next[i] = e.target.value;
                          return next;
                        })}
                        rows={4}
                        className="bg-white/5 border-white/20 text-white text-xs resize-none"
                        placeholder="Edit Veo 3 prompt…"
                      />
                      <div className="flex flex-wrap gap-1">
                        {[p.cameraShot, p.setting, p.audioSfx].filter(Boolean).map((tag, j) => (
                          <span key={j} className="text-[10px] px-1.5 py-0.5 bg-white/10 rounded text-muted-foreground">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {prompts.map((p, i) => (
                    <div key={i} className="bg-white/5 border border-white/10 rounded-lg p-3">
                      <div className="flex items-start gap-2">
                        <span className="text-xs font-bold text-purple-400 shrink-0 mt-0.5">V{i + 1}</span>
                        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
                          {editedPrompts[i] ?? p.prompt}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <Button
                className="w-full gap-2 bg-purple-600 hover:bg-purple-700 text-white"
                onClick={handleGenerate}
                disabled={isGenerating || isLoadingPrompts}
              >
                <Sparkles className="w-4 h-4" />
                Generate 3 Videos with Veo 3
              </Button>
            </div>
          )}

          {/* Loading prompts */}
          {isLoadingPrompts && (
            <div className="flex items-center justify-center py-6 gap-3">
              <RefreshCw className="w-4 h-4 text-purple-400 animate-spin" />
              <span className="text-sm text-muted-foreground">Building Veo 3 prompts…</span>
            </div>
          )}

          {/* Generation progress */}
          {(isGenerating || generatedVariants.length > 0) && (
            <div className="space-y-3">
              {/* Per-variant status */}
              <div className="grid grid-cols-3 gap-2">
                {generatedVariants.map((v) => (
                  <div
                    key={v.id}
                    className={`border rounded-lg p-3 ${
                      v.status === "ready"
                        ? "border-green-500/30 bg-green-500/5"
                        : v.status === "failed"
                        ? "border-red-500/30 bg-red-500/5"
                        : v.status === "generating"
                        ? "border-yellow-500/30 bg-yellow-500/5"
                        : "border-white/10 bg-white/5"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-white">V{v.variantIndex + 1}</span>
                      {v.status === "generating" && (
                        <RefreshCw className="w-3 h-3 text-yellow-400 animate-spin" />
                      )}
                      {v.status === "ready" && (
                        <Check className="w-3 h-3 text-green-400" />
                      )}
                    </div>
                    <span className={`text-[10px] font-medium ${statusColors[v.status] ?? "text-muted-foreground"}`}>
                      {statusLabels[v.status] ?? v.status}
                    </span>
                    {v.predictedScore != null && v.scoreDelta != null && (
                      <div className="mt-1">
                        <span className="text-xs font-bold text-white">{v.predictedScore}</span>
                        <span className="text-[10px] text-muted-foreground ml-1">NVS</span>
                        <div className="mt-0.5">
                          <ScoreDelta delta={v.scoreDelta} />
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Video cards when ready */}
              {generatedVariants.some((v) => v.status === "ready") && (
                <div className="space-y-4">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Generated Videos</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {generatedVariants
                      .filter((v) => v.status === "ready" && v.videoUrl)
                      .map((v) => (
                        <div key={v.id} className="space-y-3">
                          <VideoPlayer
                            url={v.videoUrl!}
                            label={`Variant ${v.variantIndex + 1}`}
                          />

                          {/* Score display */}
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-sm font-bold text-white">{v.predictedScore}</span>
                              <span className="text-xs text-muted-foreground ml-1">NVS</span>
                            </div>
                            {v.scoreDelta != null && <ScoreDelta delta={v.scoreDelta} />}
                          </div>

                          {/* Download / Copy Caption / Share */}
                          <VideoActionButtons
                            videoUrl={v.videoUrl!}
                            caption={buildCaption(suggestion.description, suggestion.improvements)}
                            filename={`variant-${v.variantIndex + 1}.mp4`}
                          />

                          {/* Post to Social button */}
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-blue-400/40 text-blue-400 hover:bg-blue-400/10 gap-1.5 w-full"
                            onClick={() =>
                              onOpenPublisher({
                                description: suggestion.description,
                                score: v.predictedScore ?? suggestion.score,
                                improvements: suggestion.improvements,
                                videoUrl: v.videoUrl,
                              })
                            }
                          >
                            <Send className="w-3.5 h-3.5" />
                            Post to Social
                          </Button>
                        </div>
                      ))}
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
        </div>
      )}
    </div>
  );
}
