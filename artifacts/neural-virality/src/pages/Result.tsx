import React, { useState, useEffect, useRef } from "react";
import { useParams, Link, useLocation } from "wouter";
import {
  Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer, Tooltip as RechartsTooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Cell,
} from "recharts";
import { CorticalBrainMap } from "@/components/CorticalBrainMap";
import {
  ArrowLeft, Brain, Users, Zap, TrendingUp, Sparkles, Share2, MessageSquare, Target,
  Download, Check, RefreshCw, Lock, Send, X, Calendar, BarChart2, TrendingDown, Minus,
  Award, ChevronDown, ChevronUp, FileText, Tv2, Mic, Hash, Clock, MonitorPlay, CheckCircle2, XCircle, Info,
  Heart, MessageCircle, ArrowRightCircle, ThumbsDown, Repeat2, MessagesSquare, Lightbulb, UserPlus,
  Play, Pause, Youtube, Instagram, Music2, Globe, Twitter, Facebook, Linkedin,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Gauge } from "@/components/ui/Gauge";
import { useGetSimulationResult, useGetUsage } from "@/hooks/use-api-facade";
import { useAuth } from "@workspace/replit-auth-web";
import { useToast } from "@/hooks/use-toast";
import { motion, type Variants } from "framer-motion";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { VideoGeneratorPanel } from "@/components/VideoGeneratorPanel";
import { FailureCard } from "@/components/FailureCard";
import { csrfFetch } from "@/lib/csrfFetch";

const BRAIN_CATEGORY_COLORS: Record<string, string> = {
  visual: "#818cf8",
  auditory: "#34d399",
  emotional: "#fb7185",
  memory: "#fbbf24",
  attention: "#38bdf8",
  reward: "#a78bfa",
  default: "#94a3b8",
};

const BRAIN_REGION_TOOLTIPS: Record<string, { what: string; high: string; low: string }> = {
  "V1/V2 Visual": {
    what: "Primary visual cortex — processes raw visual input like edges, motion, and contrast.",
    high: "Strong visual processing engagement. Your content's imagery is visually stimulating and hard to ignore.",
    low: "Weak visual stimulation. The imagery may be too plain or low-contrast to capture attention.",
  },
  "Fusiform Gyrus": {
    what: "Processes faces, text, and complex visual patterns. Crucial for brand and product recognition.",
    high: "High recognition engagement. Faces, logos, or text are registering strongly — great for brand recall.",
    low: "Low object recognition activation. The content may lack recognizable faces or prominent branding.",
  },
  "Amygdala": {
    what: "The brain's emotional core — processes fear, excitement, desire, and emotional salience.",
    high: "Strong emotional response. Your content is triggering genuine feelings — a key driver of sharing.",
    low: "Weak emotional resonance. Content feels neutral — harder to convert viewers into sharers.",
  },
  "Nucleus Accumbens": {
    what: "The brain's reward center — drives dopamine release, pleasure, and desire for more.",
    high: "High reward anticipation. Viewers feel compelled and rewarded — strong predictor of click-throughs.",
    low: "Low reward signal. The content isn't triggering enough desire or curiosity to motivate action.",
  },
  "Prefrontal Cortex": {
    what: "Controls conscious attention, decision-making, and evaluating whether content is worth sharing.",
    high: "High cognitive engagement. Viewers are actively processing and considering your content's message.",
    low: "Low intentional attention. Viewers may be mentally disengaging or find the content too complex.",
  },
  "Hippocampus": {
    what: "Memory formation hub — determines whether content is encoded into long-term memory.",
    high: "Strong memory encoding. Your content is likely to be remembered hours and days later — key for recall.",
    low: "Weak memory encoding. The content may not leave a lasting impression or be remembered post-view.",
  },
  "Superior Temporal": {
    what: "Processes speech, music, and complex audio patterns. Drives language comprehension and audio branding.",
    high: "Strong audio engagement. Voice, music, or sound design is amplifying the content's impact.",
    low: "Low audio engagement. The audio track may not be reinforcing the visual message effectively.",
  },
  "Insula": {
    what: "Governs empathy, disgust, social belonging, and gut-feel reactions.",
    high: "Strong visceral response. Viewers feel connected, empathetic, or have a strong gut reaction.",
    low: "Low social-emotional resonance. The content may feel too detached or impersonal for the target audience.",
  },
};

// ─── Types ────────────────────────────────────────────────────────────────────

interface PostizChannel {
  id: string;
  name: string;
  type: string;
  picture?: string;
}

interface PublishedVariant {
  id: string;
  variantIndex: number;
  postizPostId?: string;
  channelIds?: string[];
  scheduledAt?: string;
  publishedAt?: string;
  predictedScore?: number;
  predictedCtr?: string;
  predictedShareProbability?: string;
  predictedViralityVelocity?: string;
  realImpressions?: number;
  realShares?: number;
  realCtr?: string;
  realReach?: number;
  realEngagementRate?: string;
  lastPolledAt?: string;
  status: string;
  channelResultsJson?: ChannelPublishResult[];
  publishError?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";

// Maps the hostname of a content URL to a human-readable platform name. Kept
// permissive: anything we don't recognize falls through to `null` so the UI
// renders a generic "Web" label.
function inferPlatformFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    if (h.includes("tiktok.com")) return "TikTok";
    if (h.includes("instagram.com")) return "Instagram";
    if (h.includes("youtube.com") || h.includes("youtu.be")) return "YouTube";
    if (h.includes("twitter.com") || h.includes("x.com")) return "X";
    if (h.includes("facebook.com") || h.includes("fb.watch")) return "Facebook";
    if (h.includes("linkedin.com")) return "LinkedIn";
    return null;
  } catch {
    return null;
  }
}

// Best-effort short label for the source — usually the URL path's last segment
// with separators normalized. Falls back to the bare hostname so the row never
// renders blank when the URL is opaque (e.g. a bare home page).
function sourceTitleFromUrl(url: string | null | undefined): string {
  if (!url) return "Original content";
  try {
    const u = new URL(url);
    const seg = u.pathname.split("/").filter(Boolean).pop();
    if (seg) {
      return decodeURIComponent(seg).replace(/[-_]+/g, " ").slice(0, 80);
    }
    return u.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function platformIconFor(platform: string | null) {
  switch (platform) {
    case "YouTube": return Youtube;
    case "Instagram": return Instagram;
    case "TikTok": return Music2;
    case "X": return Twitter;
    case "Facebook": return Facebook;
    case "LinkedIn": return Linkedin;
    default: return Globe;
  }
}

async function fetchPostizConnection() {
  const res = await fetch(`${BASE}/api/postiz/connection`, { credentials: "include" });
  if (!res.ok) return { connected: false, channels: [] as PostizChannel[] };
  return res.json() as Promise<{ connected: boolean; channels: PostizChannel[] }>;
}

async function fetchPublishedVariants(simulationId: string): Promise<PublishedVariant[]> {
  const res = await fetch(`${BASE}/api/publish/simulation/${simulationId}`, { credentials: "include" });
  if (!res.ok) return [];
  const data = await res.json() as { publishedVariants?: PublishedVariant[] };
  return data.publishedVariants ?? [];
}

interface ChannelPublishResult {
  channelId: string;
  success: boolean;
  postizPostId?: string | null;
  error?: string;
}

interface PublishResponse {
  success: boolean;
  publishedVariantId?: string;
  postizPostId?: string | null;
  channelResults?: ChannelPublishResult[];
  error?: string;
}

async function publishVariant(payload: {
  simulationId: string;
  variantIndex: number;
  channelIds: string[];
  content: string;
  scheduledAt?: string;
}): Promise<PublishResponse> {
  const res = await fetch(`${BASE}/api/publish`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as PublishResponse;
  if (!res.ok && !data.channelResults) {
    throw new Error(data.error ?? "Failed to publish");
  }
  if (!res.ok) {
    // All channels failed — surface a structured error so caller can render
    // per-channel detail.
    const err = new Error(data.error ?? "Failed to publish") as Error & { channelResults?: ChannelPublishResult[] };
    err.channelResults = data.channelResults;
    throw err;
  }
  return data;
}

async function syncVariant(variantId: string) {
  const res = await fetch(`${BASE}/api/publish/${variantId}/sync`, {
    method: "POST",
    credentials: "include",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Sync failed");
  return data;
}

// ─── Delta display helpers ────────────────────────────────────────────────────

function Delta({ predicted, actual, unit = "", higherIsBetter = true }: {
  predicted: number;
  actual: number;
  unit?: string;
  higherIsBetter?: boolean;
}) {
  const delta = actual - predicted;
  const pct = predicted !== 0 ? Math.abs(delta / predicted) * 100 : 0;
  const isGood = higherIsBetter ? delta >= 0 : delta <= 0;
  const colorClass = isGood ? "text-green-400" : "text-red-400";
  const Icon = delta > 0 ? ChevronUp : delta < 0 ? ChevronDown : Minus;

  return (
    <div className={`flex items-center gap-1 text-sm font-medium ${colorClass}`}>
      <Icon className="w-3.5 h-3.5" />
      <span>{Math.abs(delta).toFixed(1)}{unit} ({pct.toFixed(0)}%)</span>
    </div>
  );
}

function verdict(metricName: string, predicted: number, actual: number, higherIsBetter = true): string {
  const delta = actual - predicted;
  const pct = predicted !== 0 ? Math.abs(delta / predicted) * 100 : 0;
  const dir = delta > 0 ? "higher" : "lower";
  const sentiment = (higherIsBetter ? delta >= 0 : delta <= 0)
    ? "outperformed"
    : "underperformed";
  return `${metricName} was ${pct.toFixed(0)}% ${dir} than predicted (${sentiment} expectations).`;
}

// ─── Publisher Panel ──────────────────────────────────────────────────────────

function PublisherPanel({
  variant,
  variantIndex,
  simulationId,
  simulationResult,
  initialChannelResults,
  onClose,
  onPublished,
}: {
  variant: { description: string; score: number; improvements: string[]; videoUrl?: string };
  variantIndex: number;
  simulationId: string;
  simulationResult: Record<string, unknown>;
  initialChannelResults?: ChannelPublishResult[];
  onClose: () => void;
  onPublished: () => void;
}) {
  const [content, setContent] = useState(
    `${variant.description}\n\n${variant.improvements.slice(0, 2).join(" | ")}`,
  );
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [scheduledAt, setScheduledAt] = useState("");
  const [channelResults, setChannelResults] = useState<ChannelPublishResult[] | null>(
    initialChannelResults && initialChannelResults.length > 0 ? initialChannelResults : null,
  );
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: postizConn } = useQuery({
    queryKey: ["postiz-connection"],
    queryFn: fetchPostizConnection,
  });

  const publishMutation = useMutation({
    mutationFn: publishVariant,
    onSuccess: (data) => {
      const results = data.channelResults ?? [];
      setChannelResults(results);
      const failed = results.filter((r) => !r.success);
      const succeeded = results.filter((r) => r.success);
      if (failed.length === 0) {
        toast({ title: "Published!", description: `Sent to ${succeeded.length} channel(s) on Postiz.` });
      } else {
        toast({
          title: `Partially published`,
          description: `${succeeded.length} succeeded · ${failed.length} failed. See per-channel detail.`,
          variant: "destructive",
        });
      }
      queryClient.invalidateQueries({ queryKey: ["published-variants", simulationId] });
      onPublished();
    },
    onError: (err: Error & { channelResults?: ChannelPublishResult[] }) => {
      if (err.channelResults?.length) {
        setChannelResults(err.channelResults);
        toast({
          title: "Publish failed",
          description: "All channels failed — see per-channel detail.",
          variant: "destructive",
        });
      } else {
        toast({ title: "Publish failed", description: err.message, variant: "destructive" });
      }
    },
  });

  const channelLookup = React.useMemo(() => {
    const map = new Map<string, PostizChannel>();
    for (const ch of postizConn?.channels ?? []) map.set(ch.id, ch);
    return map;
  }, [postizConn?.channels]);

  const allSucceeded = channelResults != null && channelResults.every((r) => r.success);

  const toggleChannel = (id: string) => {
    setSelectedChannels((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id],
    );
  };

  const nvs = typeof simulationResult.neuralViralityScore === "number" ? simulationResult.neuralViralityScore : 0;
  const ctr = typeof simulationResult.predictedCtr === "number" ? simulationResult.predictedCtr : 0;
  const shareProb = typeof simulationResult.shareProbability === "number" ? simulationResult.shareProbability : 0;
  const velocity = typeof simulationResult.viralityVelocity === "number" ? simulationResult.viralityVelocity : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bg-[hsl(var(--card))] border border-white/10 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between p-6 border-b border-white/10">
          <div>
            <h3 className="font-bold text-white text-lg">Launch to Social</h3>
            <p className="text-sm text-muted-foreground mt-0.5 pr-8">{variant.description}</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Video attachment indicator */}
          {variant.videoUrl && (
            <div className="flex items-center gap-2 p-3 bg-purple-500/10 border border-purple-500/20 rounded-lg">
              <span className="text-purple-400 text-sm">🎬</span>
              <span className="text-sm text-purple-300 font-medium">Veo 3 generated video attached</span>
              <Badge className="bg-purple-500/20 text-purple-300 border-purple-500/30 text-xs ml-auto">Video</Badge>
            </div>
          )}

          {/* Predicted metrics snapshot */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Predicted Performance</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "NeuralViral Score", value: `${nvs}`, icon: "🧠" },
                { label: "Predicted CTR", value: `${ctr.toFixed(1)}%`, icon: "🎯" },
                { label: "Share Probability", value: `${(shareProb * 100).toFixed(0)}%`, icon: "📤" },
                { label: "Virality Velocity", value: `${velocity.toFixed(2)}x`, icon: "⚡" },
              ].map((m) => (
                <div key={m.label} className="bg-white/5 border border-white/10 rounded-lg p-3">
                  <p className="text-xs text-muted-foreground">{m.icon} {m.label}</p>
                  <p className="text-lg font-bold text-white mt-0.5">{m.value}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Content editor */}
          <div>
            <Label className="text-white mb-1.5 block">Post Content</Label>
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={4}
              className="bg-white/5 border-white/20 text-white resize-none"
              placeholder="Write your post content..."
            />
          </div>

          {/* Channel selection */}
          <div>
            <Label className="text-white mb-1.5 block">Select Channels</Label>
            {!postizConn?.connected ? (
              <div className="p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-lg text-sm text-yellow-300">
                Connect your Postiz account in{" "}
                <a href="/settings" className="underline hover:text-yellow-200">Settings</a>{" "}
                to select channels.
              </div>
            ) : postizConn.channels.length === 0 ? (
              <div className="p-3 bg-white/5 border border-white/10 rounded-lg text-sm text-muted-foreground">
                No channels found. Add social accounts in Postiz first.
              </div>
            ) : (
              <div className="space-y-2">
                {postizConn.channels.map((ch) => (
                  <button
                    key={ch.id}
                    onClick={() => toggleChannel(ch.id)}
                    className={`w-full flex items-center gap-3 p-3 rounded-lg border transition-all text-left ${
                      selectedChannels.includes(ch.id)
                        ? "bg-primary/10 border-primary/40 text-white"
                        : "bg-white/5 border-white/10 text-muted-foreground hover:border-white/20 hover:text-white"
                    }`}
                  >
                    {ch.picture ? (
                      <img src={ch.picture} alt={ch.name} className="w-7 h-7 rounded-full" />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-xs font-bold">
                        {ch.name.charAt(0)}
                      </div>
                    )}
                    <span className="flex-1 font-medium text-sm">{ch.name}</span>
                    <span className="text-xs capitalize text-muted-foreground">{ch.type}</span>
                    {selectedChannels.includes(ch.id) && (
                      <Check className="w-4 h-4 text-primary shrink-0" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Optional schedule */}
          <div>
            <Label className="text-white mb-1.5 flex items-center gap-2 block">
              <Calendar className="w-4 h-4 text-muted-foreground" />
              Schedule (optional)
            </Label>
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="w-full bg-white/5 border border-white/20 text-white rounded-md px-3 py-2 text-sm focus:outline-none focus:border-primary/60"
            />
            <p className="text-xs text-muted-foreground mt-1">Leave blank to post immediately.</p>
          </div>
        </div>

        {/* Per-channel publish results */}
        {channelResults && channelResults.length > 0 && (
          <div className="px-6 pb-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
              Per-channel result
            </p>
            <div className="space-y-1.5">
              {channelResults.map((r) => {
                const ch = channelLookup.get(r.channelId);
                const name = ch?.name ?? r.channelId;
                const type = ch?.type ?? "channel";
                return (
                  <div
                    key={r.channelId}
                    className={`flex items-start gap-3 p-3 rounded-lg border text-sm ${
                      r.success
                        ? "bg-green-500/10 border-green-500/30 text-green-200"
                        : "bg-red-500/10 border-red-500/30 text-red-200"
                    }`}
                  >
                    {r.success ? (
                      <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-white truncate">{name}</span>
                        <span className="text-[10px] uppercase text-muted-foreground">{type}</span>
                      </div>
                      {r.success ? (
                        <p className="text-xs text-green-300/80 mt-0.5">
                          {scheduledAt ? "Scheduled" : "Published"}
                          {r.postizPostId ? ` · ${r.postizPostId.slice(0, 8)}…` : ""}
                        </p>
                      ) : (
                        <p className="text-xs text-red-300/90 mt-0.5 break-words">{r.error ?? "Failed"}</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex gap-3 p-6 border-t border-white/10">
          <Button variant="outline" onClick={onClose} className="flex-1 border-white/20 text-white">
            {channelResults ? "Close" : "Cancel"}
          </Button>
          {!allSucceeded && (
            <Button
              className="flex-1 gap-2"
              disabled={
                !content.trim() ||
                (channelResults
                  ? channelResults.every((r) => r.success)
                  : selectedChannels.length === 0) ||
                publishMutation.isPending
              }
              onClick={() => {
                // If retrying, only retry channels that failed previously
                const idsToPost = channelResults
                  ? channelResults.filter((r) => !r.success).map((r) => r.channelId)
                  : selectedChannels;
                publishMutation.mutate({
                  simulationId,
                  variantIndex,
                  channelIds: idsToPost,
                  content: content.trim(),
                  scheduledAt: scheduledAt || undefined,
                });
              }}
            >
              {publishMutation.isPending ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {channelResults
                ? `Retry ${channelResults.filter((r) => !r.success).length} failed`
                : scheduledAt
                  ? "Schedule Post"
                  : "Publish Now"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Social Video Frame Strip ────────────────────────────────────────────────
//
// For TikTok / Instagram Reels / YouTube links we can't embed a <video> player
// (DRM, login walls, X-Frame-Options), but the simulation pipeline extracts
// 8-12 evenly-spaced JPEG thumbnails via ffmpeg and stores them on the result.
// This component renders that filmstrip and owns a unified clock that drives
// both the brain map (`currentTime` prop) and the highlighted thumbnail —
// giving social-link results the same "watch the brain react" experience as
// uploaded videos.
interface SocialVideoFrame {
  t: number;
  /** Public URL served by /api/storage/public-objects. */
  url?: string;
  /** Legacy: inline JPEG data URI from older simulation results. */
  dataUri?: string;
}

function SocialVideoFrameStrip({
  frames,
  durationSec,
  time,
  playing,
  onSeek,
  onPlayPauseToggle,
}: {
  frames: SocialVideoFrame[];
  durationSec: number;
  time: number;
  // Optional — when omitted, the bottom transport controls (play/pause +
  // scrubber) are hidden. Used when the strip is paired with a directly-
  // playable <video> element that already provides its own controls.
  playing?: boolean;
  onSeek: (t: number) => void;
  onPlayPauseToggle?: () => void;
}) {
  // Closest frame to the current playhead — drives the highlight ring.
  let activeIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < frames.length; i++) {
    const d = Math.abs(frames[i].t - time);
    if (d < bestDist) { bestDist = d; activeIdx = i; }
  }
  return (
    <div className="rounded-xl border border-white/10 bg-gradient-to-b from-black/60 to-black/30 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
          Frame strip · {frames.length} samples
        </p>
        <span className="text-[10px] font-mono text-muted-foreground">
          {time.toFixed(1)}s / {durationSec.toFixed(1)}s
        </span>
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
        {frames.map((f, i) => {
          const isActive = i === activeIdx;
          return (
            <button
              key={i}
              type="button"
              onClick={() => onSeek(f.t)}
              className={`relative shrink-0 rounded-md overflow-hidden border-2 transition-all duration-150 focus:outline-none ${
                isActive
                  ? "border-primary shadow-[0_0_0_2px_rgba(168,85,247,0.35)]"
                  : "border-white/10 hover:border-white/30 opacity-70 hover:opacity-100"
              }`}
              title={`Seek to ${f.t.toFixed(1)}s`}
              aria-label={`Frame at ${f.t.toFixed(1)} seconds`}
            >
              <img
                src={f.url ?? f.dataUri}
                alt=""
                className="h-14 w-auto block"
                draggable={false}
                loading="lazy"
              />
              <span className="absolute bottom-0 right-0 text-[9px] bg-black/75 text-white px-1 rounded-tl">
                {f.t.toFixed(1)}s
              </span>
            </button>
          );
        })}
      </div>
      {onPlayPauseToggle && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPlayPauseToggle}
            className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors"
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0.001, durationSec)}
            step={0.05}
            value={Math.min(time, durationSec)}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="flex-1 accent-primary cursor-pointer"
            aria-label="Seek"
          />
        </div>
      )}
    </div>
  );
}

// ─── Real-World Performance section ──────────────────────────────────────────

function RealWorldPerformance({ pv, onSync }: { pv: PublishedVariant; onSync: () => void }) {
  const { toast } = useToast();
  const syncMutation = useMutation({
    mutationFn: () => syncVariant(pv.id),
    onSuccess: (data) => {
      if (data.synced) {
        toast({ title: "Synced!", description: "Real engagement data updated." });
        onSync();
      } else {
        toast({ title: "Not yet available", description: data.message, variant: "destructive" });
      }
    },
    onError: (err: Error) => {
      toast({ title: "Sync failed", description: err.message, variant: "destructive" });
    },
  });

  const hasRealData = pv.realImpressions != null || pv.realShares != null || pv.realCtr != null;

  if (!hasRealData) {
    return (
      <div className="mt-4 p-4 bg-blue-500/5 border border-blue-500/20 rounded-xl">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-blue-400" />
            <span className="text-sm font-medium text-white">Real-World Performance</span>
            <Badge variant="outline" className="border-blue-500/30 text-blue-400 text-xs">Pending</Badge>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="border-blue-500/30 text-blue-400 hover:bg-blue-500/10 gap-1.5 text-xs"
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isPending}
          >
            {syncMutation.isPending ? <RefreshCw className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            Fetch Analytics
          </Button>
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          Published {pv.publishedAt ? new Date(pv.publishedAt).toLocaleString() : "recently"}. Analytics will be available after the post goes live.
        </p>
      </div>
    );
  }

  const metrics = [
    {
      label: "CTR",
      predicted: pv.predictedCtr ? parseFloat(pv.predictedCtr) : null,
      actual: pv.realCtr ? parseFloat(pv.realCtr) : null,
      unit: "%",
      higherIsBetter: true,
    },
    {
      label: "Impressions",
      predicted: null,
      actual: pv.realImpressions ?? null,
      unit: "",
      higherIsBetter: true,
      noPredict: true,
    },
    {
      label: "Shares",
      predicted: null,
      actual: pv.realShares ?? null,
      unit: "",
      higherIsBetter: true,
      noPredict: true,
    },
    {
      label: "Reach",
      predicted: null,
      actual: pv.realReach ?? null,
      unit: "",
      higherIsBetter: true,
      noPredict: true,
    },
  ].filter((m) => m.actual != null);

  // Real shares / impressions ratio used as share prob proxy when direct data unavailable
  const realShareProb = pv.realImpressions && pv.realImpressions > 0 && pv.realShares != null
    ? pv.realShares / pv.realImpressions
    : null;

  // Virality velocity proxy: (shares/impressions) * 10
  const realVelocity = pv.realImpressions && pv.realImpressions > 0 && pv.realShares != null
    ? (pv.realShares / pv.realImpressions) * 10
    : null;

  const predictableMetrics = [
    {
      label: "NeuralViral Score",
      predicted: pv.predictedScore,
      actual: pv.realEngagementRate ? parseFloat(pv.realEngagementRate) * 100 : null,
      unit: "",
      higherIsBetter: true,
    },
    {
      label: "CTR",
      predicted: pv.predictedCtr ? parseFloat(pv.predictedCtr) : null,
      actual: pv.realCtr ? parseFloat(pv.realCtr) : null,
      unit: "%",
      higherIsBetter: true,
    },
    {
      label: "Share Probability",
      predicted: pv.predictedShareProbability ? parseFloat(pv.predictedShareProbability) * 100 : null,
      actual: realShareProb != null ? realShareProb * 100 : null,
      unit: "%",
      higherIsBetter: true,
    },
    {
      label: "Virality Velocity",
      predicted: pv.predictedViralityVelocity ? parseFloat(pv.predictedViralityVelocity) : null,
      actual: realVelocity,
      unit: "x",
      higherIsBetter: true,
    },
  ].filter((m) => m.predicted != null && m.actual != null);

  return (
    <div className="mt-4 p-4 bg-purple-500/5 border border-purple-500/20 rounded-xl space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <BarChart2 className="w-4 h-4 text-purple-400" />
          <span className="text-sm font-medium text-white">Real-World Performance</span>
          <Badge variant="outline" className="border-purple-500/30 text-purple-400 text-xs">
            {pv.status === "synced" ? "Synced" : "Live"}
          </Badge>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="border-purple-500/30 text-purple-400 hover:bg-purple-500/10 gap-1.5 text-xs"
          onClick={() => syncMutation.mutate()}
          disabled={syncMutation.isPending}
        >
          {syncMutation.isPending ? <RefreshCw className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
          Refresh
        </Button>
      </div>

      {/* Metrics grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {metrics.map((m) => (
          <div key={m.label} className="bg-white/5 border border-white/10 rounded-lg p-3">
            <p className="text-xs text-muted-foreground">{m.label}</p>
            <p className="text-lg font-bold text-white mt-0.5">
              {m.actual != null ? (Number.isInteger(m.actual) ? m.actual.toLocaleString() : m.actual.toFixed(1)) : "—"}{m.unit}
            </p>
          </div>
        ))}
      </div>

      {/* Predicted vs actual comparison */}
      {predictableMetrics.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Predicted vs. Actual</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="text-left pb-2 font-medium">Metric</th>
                  <th className="text-right pb-2 font-medium">Predicted</th>
                  <th className="text-right pb-2 font-medium">Actual</th>
                  <th className="text-right pb-2 font-medium">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {predictableMetrics.map((m) => (
                  <tr key={m.label}>
                    <td className="py-2 font-medium text-white">{m.label}</td>
                    <td className="py-2 text-right text-muted-foreground">
                      {m.predicted != null ? m.predicted.toFixed(1) : "—"}{m.unit}
                    </td>
                    <td className="py-2 text-right text-white">
                      {m.actual != null ? m.actual.toFixed(1) : "—"}{m.unit}
                    </td>
                    <td className="py-2 text-right">
                      {m.predicted != null && m.actual != null && (
                        <Delta
                          predicted={m.predicted}
                          actual={m.actual}
                          unit={m.unit}
                          higherIsBetter={m.higherIsBetter}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Plain-language verdicts */}
          <div className="mt-3 space-y-1">
            {predictableMetrics.map((m) =>
              m.predicted != null && m.actual != null ? (
                <p key={m.label} className="text-xs text-muted-foreground">
                  • {verdict(m.label, m.predicted, m.actual, m.higherIsBetter)}
                </p>
              ) : null,
            )}
          </div>
        </div>
      )}

      {pv.lastPolledAt && (
        <p className="text-xs text-muted-foreground">
          Last synced {new Date(pv.lastPolledAt).toLocaleString()}
        </p>
      )}
    </div>
  );
}

// ─── Main Result Component ────────────────────────────────────────────────────

export default function Result() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const shareToken = typeof window !== "undefined"
    ? (new URLSearchParams(window.location.search)).get("token") ?? undefined
    : undefined;
  const { data, isLoading, error } = useGetSimulationResult(params.id || "", shareToken ? { token: shareToken } : undefined);
  const [retryingFailed, setRetryingFailed] = useState(false);
  const { isAuthenticated } = useAuth();
  const { data: usageData } = useGetUsage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [localVariants, setLocalVariants] = useState<Array<{ rank: number; description: string; score: number; improvements: string[]; scoreDelta?: number }> | null>(null);
  const [publisherPanel, setPublisherPanel] = useState<{ variantIndex: number; variant: { description: string; score: number; improvements: string[]; videoUrl?: string }; initialChannelResults?: ChannelPublishResult[] } | null>(null);
  // Drives the time-synced cortical brain map. When a directly-playable video
  // is available we mirror the <video> element's currentTime here; for social
  // links (TikTok / IG / YouTube) we drive it from the SocialVideoFrameStrip's
  // scrubber/playhead. Otherwise CorticalBrainMap renders its own scrubber.
  const [brainMapTime, setBrainMapTime] = useState<number | undefined>(undefined);
  const brainVideoRef = useRef<HTMLVideoElement | null>(null);
  // Independent clock for social-video filmstrip playback. Drives both the
  // strip's highlighted thumbnail and the CorticalBrainMap's `currentTime`.
  const [stripTime, setStripTime] = useState(0);
  const [stripPlaying, setStripPlaying] = useState(false);
  const stripDurationRef = useRef(0);
  // Plays the original audio track in lockstep with the frame strip clock so
  // social-link reviews feel like a real video player. Muted/null when the
  // simulation has no `originalAudioUrl` (audio-less videos, older runs).
  const stripAudioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (!stripPlaying) return;
    if (stripDurationRef.current <= 0) {
      setStripPlaying(false);
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setStripTime((prev) => {
        const next = prev + dt;
        const dur = stripDurationRef.current;
        if (dur <= 0) {
          setStripPlaying(false);
          return 0;
        }
        if (next >= dur) {
          setStripPlaying(false);
          return dur;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stripPlaying]);

  // Mirror the strip clock onto the original-audio <audio> element. We only
  // resync when the strip and audio drift by more than 0.25s — playing the
  // <audio> element naturally advances its own currentTime, so we'd otherwise
  // fight it every animation frame.
  useEffect(() => {
    const a = stripAudioRef.current;
    if (!a) return;
    if (Math.abs(a.currentTime - stripTime) > 0.25) {
      try { a.currentTime = stripTime; } catch { /* element not ready yet */ }
    }
  }, [stripTime]);
  useEffect(() => {
    const a = stripAudioRef.current;
    if (!a) return;
    if (stripPlaying) {
      try { a.currentTime = stripTime; } catch { /* not loaded */ }
      a.play().catch(() => { /* autoplay/codec — silent skip */ });
    } else {
      a.pause();
    }
  // We intentionally exclude stripTime so we don't restart audio on every tick.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stripPlaying]);

  const { data: generatedVariantsData } = useQuery({
    queryKey: ["generated-variants", params.id],
    queryFn: async () => {
      const res = await fetch(`${BASE}/api/simulations/${params.id}/generated-variants`, { credentials: "include" });
      if (!res.ok) return { generatedVariants: [] };
      return res.json() as Promise<{ generatedVariants: Array<{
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
      }> }>;
    },
    enabled: !!params.id && isAuthenticated,
  });

  const creditsBalance = ((usageData as unknown as { credits?: number })?.credits) ?? 0;
  const isUnlimitedCredits = Boolean(
    (usageData as unknown as { unlimited?: boolean })?.unlimited,
  );
  const canImprove = isAuthenticated && (isUnlimitedCredits || creditsBalance >= 2);

  const { data: publishedVariants, refetch: refetchPublished } = useQuery({
    queryKey: ["published-variants", params.id],
    queryFn: () => fetchPublishedVariants(params.id ?? ""),
    enabled: !!params.id && isAuthenticated,
  });

  // Mark-as-Winner: feeds this sim into the user's Winning Ads Fingerprint.
  const markWinnerMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${BASE}/api/simulations/${params.id}/mark-winner`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Failed");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Marked as Winner",
        description: "This ad now shapes your Winning Ads Fingerprint.",
      });
      queryClient.invalidateQueries({ queryKey: ["simulation-result", params.id] });
    },
    onError: (err: Error) => {
      toast({ title: "Could not mark as winner", description: err.message, variant: "destructive" });
    },
  });

  const handleShare = async () => {
    const shareToken = data?.shareToken;
    const base = window.location.origin + window.location.pathname.replace(/\/results\/.*$/, "");
    const shareUrl = shareToken
      ? `${base}/results/${params.id || ""}?token=${shareToken}`
      : window.location.href;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast({ title: "Link copied!", description: "Share this tokenized URL — anyone with the link can view this report." });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "Copy failed", description: "Please copy the URL from the address bar.", variant: "destructive" });
    }
  };

  const handleDownloadPDF = () => {
    window.print();
  };

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[50vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    );
  }

  // Failed simulation — render the branded failure card with one-click retry.
  // Owners get the retry endpoint; share-token viewers can only see the
  // friendly explanation and head back home (retry would require the owner's
  // session anyway).
  if (data && data.status === "failed") {
    const isOwnerView = !shareToken;
    const handleRetryFromResult = async () => {
      if (!params.id) return;
      setRetryingFailed(true);
      try {
        const resp = await csrfFetch(`${BASE}/api/simulations/${params.id}/retry`, {
          method: "POST",
          credentials: "include",
        });
        if (!resp.ok) {
          toast({
            title: "Couldn't retry",
            description: "We couldn't kick off a retry — try the upload again from scratch.",
            variant: "destructive",
          });
          return;
        }
        const body = (await resp.json()) as { simulationId?: string };
        if (body.simulationId) {
          // Hop to the Simulate page with the new sim id streaming, so the
          // user gets the live progress UI rather than landing on another
          // empty Result page.
          setLocation(`/simulate?retry=${body.simulationId}`);
        }
      } catch {
        toast({
          title: "Couldn't retry",
          description: "Network hiccup while retrying — please try again.",
          variant: "destructive",
        });
      } finally {
        setRetryingFailed(false);
      }
    };

    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 min-h-[50vh]">
        <FailureCard
          failureReason={data.failureReason ?? "unknown"}
          rawMessage={data.errorMessage ?? null}
          onRetry={isOwnerView ? handleRetryFromResult : () => setLocation("/")}
          retrying={retryingFailed}
          retryDisabledReason={
            isOwnerView ? null : "Sign in as the owner of this review to retry."
          }
          secondaryActions={
            <Link href="/">
              <Button
                size="lg"
                variant="ghost"
                className="h-12 px-6 rounded-xl text-white hover:bg-white/10"
              >
                Back to Review
              </Button>
            </Link>
          }
        />
      </div>
    );
  }

  if (error || !data || !data.result) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center min-h-[50vh]">
        <h2 className="text-2xl font-bold mb-4 text-white">Result Not Found</h2>
        <p className="text-muted-foreground mb-6">Could not load simulation results. It may have failed or expired.</p>
        <Link href="/"><Button>Back to Review</Button></Link>
      </div>
    );
  }

  const res = data.result as Record<string, any>;
  const isHighViral = res.neuralViralityScore >= 80;
  const calibration = res.calibration as { dataPointCount: number; scoreOffset: number } | undefined;

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
  };
  const itemVariants: Variants = {
    hidden: { y: 20, opacity: 0 },
    visible: {
      y: 0,
      opacity: 1,
      transition: { type: "spring" as const, stiffness: 100 },
    },
  };

  const brainBarData = res.brainRegions.map((r: any) => ({
    name: r.name.length > 12 ? r.name.slice(0, 11) + "…" : r.name,
    fullName: r.name,
    score: Math.round(r.score),
    category: r.category,
  }));

  return (
    <>
      {publisherPanel && (
        <PublisherPanel
          variant={publisherPanel.variant}
          variantIndex={publisherPanel.variantIndex}
          simulationId={params.id ?? ""}
          simulationResult={res as unknown as Record<string, unknown>}
          initialChannelResults={publisherPanel.initialChannelResults}
          onClose={() => setPublisherPanel(null)}
          onPublished={() => refetchPublished()}
        />
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
        <div className="mb-8 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <Link href="/" className="text-muted-foreground hover:text-white flex items-center text-sm font-medium transition-colors">
              <ArrowLeft className="w-4 h-4 mr-2" /> New Review
            </Link>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="border-white/20 bg-white/5 text-white capitalize">
              {data.url && data.contentType === "text" && !/\.(jpg|jpeg|png|gif|webp|mp4|mov|mp3|wav|txt|pdf)(\?|$)/i.test(data.url)
                ? "Website"
                : data.contentType} &bull; {new Date(data.createdAt).toLocaleDateString()}
            </Badge>
            {calibration && calibration.dataPointCount > 0 && (
              <Badge className="bg-purple-500/20 text-purple-300 border-purple-500/30 gap-1.5">
                <Award className="w-3 h-3" />
                Calibrated — {calibration.dataPointCount} campaign{calibration.dataPointCount !== 1 ? "s" : ""}
              </Badge>
            )}
            <Button
              variant="outline"
              size="sm"
              className="border-white/20 text-white hover:bg-white/10 gap-1.5 print:hidden"
              onClick={handleShare}
            >
              {copied ? <Check className="w-4 h-4 text-green-400" /> : <Share2 className="w-4 h-4" />}
              {copied ? "Copied!" : "Share Report"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="border-white/20 text-white hover:bg-white/10 gap-1.5 print:hidden"
              onClick={handleDownloadPDF}
            >
              <Download className="w-4 h-4" />
              Export PDF
            </Button>
          </div>
        </div>

        <motion.div variants={containerVariants} initial="hidden" animate="visible" className="space-y-6">

          {/* Original Source — link, platform, short description.
              Renders for any review whose upload came from a public URL so the
              user can jump back to (or share) the original post. */}
          {data.url && (
            <motion.div variants={itemVariants}>
              {(() => {
                const sourcePlatform =
                  res.contentSummary?.platform ?? inferPlatformFromUrl(data.url);
                // Prefer the real post title from oEmbed/OpenGraph metadata
                // when the backend was able to resolve it; fall back to the
                // URL-slug heuristic only when no richer signal is available.
                const sourceMetadata = res.sourceMetadata;
                const sourceTitle =
                  sourceMetadata?.title?.trim() || sourceTitleFromUrl(data.url);
                // Short "About this video" line — prefers the TRIBE-extracted
                // topic, falls back to a generic descriptor so the row never
                // collapses into just a URL slug.
                const sourceDescription =
                  res.contentSummary?.topic ??
                  (sourcePlatform
                    ? `Original ${sourcePlatform} post`
                    : "Original post from the open web");
                const PlatformIcon = platformIconFor(sourcePlatform);
                const authorHandle = sourceMetadata?.author?.trim() || null;
                const authorUrl = sourceMetadata?.authorUrl?.trim() || null;
                const thumbnailUrl = sourceMetadata?.thumbnailUrl?.trim() || null;
                return (
                  <Card className="border-white/10 bg-white/5">
                    <CardContent className="p-4 sm:p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {thumbnailUrl ? (
                            // Real post thumbnail when oEmbed/OG provided one
                            // — `referrerPolicy=no-referrer` so platforms that
                            // hot-link-block (e.g. Instagram) still serve it.
                            <div className="w-16 h-16 rounded-lg overflow-hidden border border-white/10 bg-white/5 shrink-0 relative">
                              <img
                                src={thumbnailUrl}
                                alt={sourceTitle}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  // If the thumbnail fails to load, hide it
                                  // so the row doesn't render a broken image.
                                  (e.currentTarget.parentElement as HTMLElement | null)?.style.setProperty("display", "none");
                                }}
                              />
                              <div className="absolute bottom-0.5 right-0.5 w-5 h-5 rounded bg-black/70 backdrop-blur-sm flex items-center justify-center">
                                <PlatformIcon className="w-3 h-3 text-white" />
                              </div>
                            </div>
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary/20 to-accent/20 border border-white/10 flex items-center justify-center shrink-0">
                              <PlatformIcon className="w-5 h-5 text-primary" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
                              Original Source · {sourcePlatform ?? "Web"}
                            </p>
                            <p className="text-sm font-semibold text-white truncate" title={sourceTitle}>
                              {sourceTitle}
                            </p>
                            {authorHandle && (
                              <p className="text-xs text-primary/90 mt-0.5 truncate" title={authorHandle}>
                                {authorUrl ? (
                                  <a
                                    href={authorUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="hover:underline"
                                  >
                                    by {authorHandle}
                                  </a>
                                ) : (
                                  <>by {authorHandle}</>
                                )}
                              </p>
                            )}
                            <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2" title={sourceDescription}>
                              About this video: {sourceDescription}
                            </p>
                          </div>
                        </div>
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="border-white/20 text-white hover:bg-white/10 gap-1.5 shrink-0"
                        >
                          <a href={data.url} target="_blank" rel="noopener noreferrer">
                            <ArrowRightCircle className="w-4 h-4" />
                            Open original
                          </a>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })()}
            </motion.div>
          )}

          {/* Content Summary Block */}
          {res.contentSummary && (
            <motion.div variants={itemVariants}>
              <Card className="border-white/10 bg-white/5">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FileText className="w-4 h-4 text-sky-400" />
                    Content Summary
                  </CardTitle>
                  <CardDescription className="text-sm leading-relaxed">{res.contentSummary.topic}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {res.contentSummary.platform && (
                      <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                          <MonitorPlay className="w-3 h-3" /> Platform
                        </p>
                        <p className="text-sm font-semibold text-white">{res.contentSummary.platform}</p>
                      </div>
                    )}
                    <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                        <Hash className="w-3 h-3" /> Hook Type
                      </p>
                      <p className="text-sm font-semibold text-white">{res.contentSummary.hookType}</p>
                    </div>
                    <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                        <Tv2 className="w-3 h-3" /> Format
                      </p>
                      <p className="text-sm font-semibold text-white">{res.contentSummary.format}</p>
                    </div>
                    <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                        <Mic className="w-3 h-3" /> Tone
                      </p>
                      <p className="text-sm font-semibold text-white">{res.contentSummary.tone}</p>
                    </div>
                    {res.contentSummary.duration && (
                      <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Duration
                        </p>
                        <p className="text-sm font-semibold text-white">{res.contentSummary.duration}</p>
                      </div>
                    )}
                    <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">CTA Detected</p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        {res.contentSummary.ctaDetected ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0" />
                            <p className="text-sm font-semibold text-green-400 truncate">{res.contentSummary.ctaText || "Yes"}</p>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                            <p className="text-sm font-semibold text-red-400">None detected</p>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* Top Row: Score & Key Metrics */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <motion.div variants={itemVariants} className="col-span-1">
              <Card className="h-full border-white/10 bg-white/5 backdrop-blur-sm overflow-hidden relative">
                {isHighViral && (
                  <div className="absolute top-0 right-0 w-full h-full bg-gradient-to-br from-primary/10 via-transparent to-accent/10 opacity-50 pointer-events-none" />
                )}
                <CardHeader className="text-center pb-2 relative z-10">
                  <CardTitle className="text-white">NeuralViral Score</CardTitle>
                  <CardDescription>
                    Predicted overall performance
                    {calibration && calibration.dataPointCount > 0 && (
                      <span className="block text-purple-400 mt-1">
                        Calibrated from {calibration.dataPointCount} real campaign{calibration.dataPointCount !== 1 ? "s" : ""}
                      </span>
                    )}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col justify-center items-center py-8 gap-4 relative z-10">
                  <Gauge value={res.neuralViralityScore} size={220} strokeWidth={16} />
                  {typeof (res as unknown as { fingerprintSimilarity?: number }).fingerprintSimilarity === "number" && (
                    <Badge className="bg-purple-500/15 text-purple-300 border-purple-400/30">
                      Fingerprint match: {Math.round((res as unknown as { fingerprintSimilarity: number }).fingerprintSimilarity * 100)}%
                    </Badge>
                  )}
                  {isAuthenticated && (
                    (data as unknown as { isWinner?: boolean }).isWinner ? (
                      <Badge className="bg-green-500/15 text-green-300 border-green-400/30 gap-1.5">
                        <Award className="w-3 h-3" /> Winner
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-yellow-400/40 text-yellow-300 hover:bg-yellow-400/10 gap-1.5"
                        onClick={() => markWinnerMutation.mutate()}
                        disabled={markWinnerMutation.isPending}
                      >
                        <Award className="w-4 h-4" />
                        {markWinnerMutation.isPending ? "Saving…" : "Mark as Winner"}
                      </Button>
                    )
                  )}
                </CardContent>
              </Card>
            </motion.div>

            <motion.div variants={itemVariants} className="col-span-1 lg:col-span-2 grid grid-cols-2 gap-4 sm:gap-6">
              <Card className="border-white/10 bg-white/5 flex flex-col justify-center">
                <CardContent className="p-6">
                  <Target className="w-6 h-6 text-blue-400 mb-4" />
                  <p className="text-sm font-medium text-muted-foreground mb-1">Predicted CTR</p>
                  <p className="text-3xl font-bold text-white">{res.predictedCtr.toFixed(1)}%</p>
                </CardContent>
              </Card>
              <Card className="border-white/10 bg-white/5 flex flex-col justify-center">
                <CardContent className="p-6">
                  <Share2 className="w-6 h-6 text-green-400 mb-4" />
                  <p className="text-sm font-medium text-muted-foreground mb-1">Share Probability</p>
                  <p className="text-3xl font-bold text-white">{(res.shareProbability * 100).toFixed(0)}%</p>
                </CardContent>
              </Card>
              <Card className="border-white/10 bg-white/5 flex flex-col justify-center">
                <CardContent className="p-6">
                  <TrendingUp className="w-6 h-6 text-purple-400 mb-4" />
                  <p className="text-sm font-medium text-muted-foreground mb-1">Virality Velocity</p>
                  <p className="text-3xl font-bold text-white">{res.viralityVelocity.toFixed(2)}x</p>
                </CardContent>
              </Card>
              <Card className="border-white/10 bg-white/5 flex flex-col justify-center">
                <CardContent className="p-6">
                  <MessageSquare className="w-6 h-6 text-orange-400 mb-4" />
                  <p className="text-sm font-medium text-muted-foreground mb-1">Sentiment</p>
                  <p className="text-3xl font-bold text-white">{(res.sentimentScore * 100).toFixed(0)}%</p>
                </CardContent>
              </Card>
            </motion.div>
          </div>

          {/* Brain Region Heatmap */}
          <motion.div variants={itemVariants}>
            <Card className="border-white/10 bg-white/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Brain className="w-5 h-5 text-primary" />
                  Cortical Activation Map
                </CardTitle>
                <CardDescription>
                  Predicted cortical response from the TRIBE v2 decoder — switch lateral / medial / dorsal
                  views and press play to watch regions light up second-by-second along the video timeline.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {(() => {
                  const activationCurve = (res as { activationCurve?: { duration_s: number; regions: Record<string, number[]> } | null }).activationCurve ?? null;
                  const activationCurveByModality = (res as {
                    activationCurveByModality?: {
                      duration_s: number;
                      regions: Record<string, { text?: number[]; audio?: number[]; video?: number[] }>;
                    } | null;
                  }).activationCurveByModality ?? null;
                  // Show an inline player only when we have a directly playable video.
                  // That means EITHER a server-issued playback URL for an uploaded file
                  // (MP4/WebM/MOV streamed from object storage via /api/storage/objects)
                  // OR a public URL pointing at a directly-playable file extension.
                  // Social-platform URLs (TikTok / IG / YouTube) aren't <video>-playable,
                  // so we fall back to the brain map's built-in scrubber.
                  const playbackUrl = data.playbackUrl ?? null;
                  const isDirectMediaUrl = typeof data.url === "string"
                    && /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(data.url);
                  const videoSrc = data.contentType === "video"
                    ? (playbackUrl ?? (isDirectMediaUrl ? data.url! : null))
                    : null;
                  const isPlayableVideo = videoSrc != null;
                  // Filmstrip companion: server-side ffmpeg extracts evenly-spaced
                  // frames at simulation time (now for ALL video sources — uploads,
                  // direct video URLs, and social links). When the video is
                  // directly playable we render the strip alongside <video> as a
                  // scrubbable visual index synced to the player's currentTime.
                  const socialVideoFrames = (
                    (res as { socialVideoFrames?: SocialVideoFrame[] | null }).socialVideoFrames ?? null
                  );
                  const originalAudioUrl = (
                    (res as { originalAudioUrl?: string | null }).originalAudioUrl ?? null
                  );
                  const hasFramesAvailable =
                    Array.isArray(socialVideoFrames) && socialVideoFrames.length > 0;
                  // Strip standalone (drives the brain map clock itself) — only
                  // when there's no <video> player to inherit time from.
                  const hasFrameStrip = !isPlayableVideo && hasFramesAvailable;
                  // Strip as a companion to a directly-playable <video>: time and
                  // play/pause come from the <video>; clicking a frame seeks it.
                  const hasVideoFrameCompanion = isPlayableVideo && hasFramesAvailable;
                  const stripDuration = hasFrameStrip
                    ? Math.max(
                        activationCurve?.duration_s ?? 0,
                        socialVideoFrames![socialVideoFrames!.length - 1].t + 0.5,
                      )
                    : 0;
                  // Keep the raf-driven clock's clamp in sync with the
                  // currently-rendered duration without re-arming the effect.
                  stripDurationRef.current = stripDuration;
                  return (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="flex flex-col justify-center gap-3">
                    {isPlayableVideo && (activationCurve || hasVideoFrameCompanion) && (
                      <div className="rounded-xl overflow-hidden border border-white/10 bg-black">
                        <video
                          ref={brainVideoRef}
                          src={videoSrc ?? undefined}
                          controls
                          playsInline
                          className="w-full h-auto max-h-[220px] bg-black"
                          onTimeUpdate={(e) => setBrainMapTime((e.target as HTMLVideoElement).currentTime)}
                          onSeeked={(e) => setBrainMapTime((e.target as HTMLVideoElement).currentTime)}
                          onLoadedMetadata={(e) => setBrainMapTime((e.target as HTMLVideoElement).currentTime)}
                        />
                      </div>
                    )}
                    {hasVideoFrameCompanion && (
                      <SocialVideoFrameStrip
                        frames={socialVideoFrames!}
                        durationSec={Math.max(
                          activationCurve?.duration_s ?? 0,
                          socialVideoFrames![socialVideoFrames!.length - 1].t + 0.5,
                          brainVideoRef.current?.duration && Number.isFinite(brainVideoRef.current.duration)
                            ? brainVideoRef.current.duration
                            : 0,
                        )}
                        time={brainMapTime ?? 0}
                        onSeek={(t) => {
                          const v = brainVideoRef.current;
                          if (v) {
                            v.currentTime = t;
                          }
                          setBrainMapTime(t);
                        }}
                      />
                    )}
                    {hasFrameStrip && (
                      <>
                        <SocialVideoFrameStrip
                          frames={socialVideoFrames!}
                          durationSec={stripDuration}
                          time={stripTime}
                          playing={stripPlaying}
                          onSeek={(t) => setStripTime(Math.max(0, Math.min(stripDuration, t)))}
                          onPlayPauseToggle={() => {
                            // Restart from 0 if we're at the end.
                            if (!stripPlaying && stripTime >= stripDuration - 0.01) setStripTime(0);
                            setStripPlaying((p) => !p);
                          }}
                        />
                        {originalAudioUrl && (
                          <audio
                            ref={stripAudioRef}
                            src={originalAudioUrl}
                            preload="auto"
                            className="hidden"
                            aria-hidden="true"
                          />
                        )}
                      </>
                    )}
                    <CorticalBrainMap
                      regions={res.brainRegions}
                      activationCurve={activationCurve}
                      activationCurveByModality={activationCurveByModality}
                      uploadModality={data.contentType as "text" | "audio" | "video" | "image" | "unknown"}
                      currentTime={
                        isPlayableVideo && activationCurve
                          ? brainMapTime
                          : hasFrameStrip
                            ? stripTime
                            : undefined
                      }
                      hideControls={
                        (isPlayableVideo && activationCurve) || hasFrameStrip
                          ? true
                          : undefined
                      }
                    />
                  </div>
                  <div className="h-[280px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart outerRadius="70%" data={res.brainRegions}>
                        <PolarGrid stroke="rgba(255,255,255,0.1)" />
                        <PolarAngleAxis dataKey="name" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
                        <Radar
                          name="Activation"
                          dataKey="score"
                          stroke="hsl(var(--primary))"
                          strokeWidth={2}
                          fill="hsl(var(--primary))"
                          fillOpacity={0.4}
                        />
                        <RechartsTooltip
                          contentStyle={{ backgroundColor: "hsl(var(--card))", borderColor: "rgba(255,255,255,0.1)", borderRadius: "8px" }}
                          itemStyle={{ color: "white" }}
                        />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                  );
                })()}
                <TooltipProvider delayDuration={200}>
                  <div className="mt-4 space-y-1.5">
                    {res.brainRegions.map((r: any) => {
                      const tipData = BRAIN_REGION_TOOLTIPS[r.name];
                      const isHigh = r.score >= 65;
                      return (
                        <div key={r.name} className="flex items-center gap-3">
                          <span
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                            style={{ backgroundColor: BRAIN_CATEGORY_COLORS[r.category] ?? BRAIN_CATEGORY_COLORS.default }}
                          />
                          <div className="flex items-center gap-1 w-40 shrink-0">
                            <span className="text-xs text-muted-foreground truncate capitalize">{r.name}</span>
                            {tipData && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="cursor-help">
                                    <Info className="w-3 h-3 text-muted-foreground/50 hover:text-muted-foreground transition-colors shrink-0" />
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent side="right" className="max-w-xs p-3 space-y-2 bg-[hsl(var(--card))] border border-white/10 text-white">
                                  <p className="text-xs font-semibold" style={{ color: BRAIN_CATEGORY_COLORS[r.category] ?? BRAIN_CATEGORY_COLORS.default }}>
                                    {r.name} — {r.category.charAt(0).toUpperCase() + r.category.slice(1)} Network
                                  </p>
                                  <p className="text-xs text-muted-foreground">{tipData.what}</p>
                                  <p className="text-xs font-medium" style={{ color: isHigh ? "#4ade80" : "#f87171" }}>
                                    {isHigh ? "▲ " : "▼ "}{isHigh ? tipData.high : tipData.low}
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            )}
                          </div>
                          <div className="flex-1 bg-white/5 rounded-full h-1.5 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${r.score}%`,
                                backgroundColor: BRAIN_CATEGORY_COLORS[r.category] ?? BRAIN_CATEGORY_COLORS.default,
                              }}
                            />
                          </div>
                          <span className="text-xs text-white font-medium w-8 text-right">{Math.round(r.score)}</span>
                        </div>
                      );
                    })}
                  </div>
                </TooltipProvider>
              </CardContent>
            </Card>
          </motion.div>

          {/* MiroFish Swarm — 20-Agent Panel */}
          <motion.div variants={itemVariants}>
            <Card className="border-white/10 bg-white/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-accent" />
                  MiroFish Swarm Reactions
                </CardTitle>
                <CardDescription>
                  Simulated organic audience engagement across {res.swarmPersonas.length} AI personas — actions: like, comment, share, ignore
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Top Insights banner */}
                {res.swarmTopInsights && res.swarmTopInsights.length > 0 && (
                  <div className="bg-accent/5 border border-accent/20 rounded-xl p-4 space-y-2">
                    <h5 className="text-xs font-semibold text-accent uppercase tracking-widest flex items-center gap-1.5 mb-2">
                      <Lightbulb className="w-3.5 h-3.5" /> Swarm Top Insights
                    </h5>
                    <ul className="space-y-1.5">
                      {res.swarmTopInsights.map((insight: any, i: number) => (
                        <li key={i} className="text-sm text-gray-300 flex items-start gap-2">
                          <span className="text-accent font-bold text-xs mt-0.5">#{i + 1}</span>
                          {insight}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* 20-agent grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {res.swarmPersonas.map((p: any, i: number) => {
                    const actionConfig: Record<string, { label: string; color: string; Icon: React.ElementType }> = {
                      like:          { label: "Liked",         color: "text-pink-400 bg-pink-400/10 border-pink-400/20",   Icon: Heart },
                      comment:       { label: "Commented",     color: "text-blue-400 bg-blue-400/10 border-blue-400/20",   Icon: MessageCircle },
                      share:         { label: "Shared",        color: "text-green-400 bg-green-400/10 border-green-400/20", Icon: Repeat2 },
                      comment_share: { label: "Cmnt & Share",  color: "text-yellow-400 bg-yellow-400/10 border-yellow-400/20", Icon: MessagesSquare },
                      ignore:        { label: "Ignored",       color: "text-gray-500 bg-gray-500/10 border-gray-500/20",   Icon: ThumbsDown },
                    };
                    const cfg = actionConfig[(p as { action?: string }).action ?? "like"] ?? actionConfig.like;
                    const AgentIcon = cfg.Icon;
                    const eng = (p as { engagementScore?: number }).engagementScore;
                    return (
                      <div
                        key={i}
                        className={`bg-black/30 border p-3 rounded-xl flex flex-col gap-2 ${
                          (p as { action?: string }).action === "ignore" ? "border-gray-800 opacity-60" : "border-white/5"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0">
                            <h4 className="font-bold text-white text-sm truncate">
                              {p.name} <span className="text-muted-foreground font-normal">({p.age})</span>
                            </h4>
                            <p className="text-xs text-accent truncate">{p.archetype}</p>
                          </div>
                          <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${cfg.color}`}>
                            <AgentIcon className="w-2.5 h-2.5" />
                            {cfg.label}
                          </span>
                        </div>
                        <p className="text-xs text-gray-300 italic leading-relaxed">"{p.reaction}"</p>
                        {(p as { messageText?: string | null }).messageText && (
                          <div className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-[10px] text-muted-foreground">
                            <span className="text-accent font-semibold">→ {(p as { messageTo?: string | null }).messageTo}:</span>{" "}
                            {(p as { messageText?: string | null }).messageText}
                          </div>
                        )}
                        <div className="flex items-center justify-between mt-auto pt-1">
                          <div className="flex items-center gap-1.5 flex-1 mr-2">
                            <Progress value={p.shareProb * 100} className="h-1 flex-1 bg-white/10 [&>div]:bg-accent" />
                            <span className="text-[10px] text-muted-foreground shrink-0">{(p.shareProb * 100).toFixed(0)}%</span>
                          </div>
                          {eng != null && (
                            <span className="text-[10px] text-muted-foreground">Eng {eng}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Agent-to-agent interactions */}
                {res.swarmInteractions && res.swarmInteractions.length > 0 && (
                  <div className="border border-white/10 rounded-xl p-4 bg-black/20">
                    <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest flex items-center gap-1.5 mb-3">
                      <ArrowRightCircle className="w-3.5 h-3.5 text-accent" /> Agent-to-Agent Messages
                    </h5>
                    <div className="space-y-2">
                      {res.swarmInteractions.map((ia: any, i: number) => (
                        <div key={i} className="flex items-start gap-2 text-sm">
                          <span className="font-semibold text-white shrink-0">{ia.from}</span>
                          <span className="text-accent shrink-0">→</span>
                          <span className="font-semibold text-white shrink-0">{ia.to}:</span>
                          <span className="text-gray-400 italic">"{ia.message}"</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Swarm conclusion */}
                {res.swarmConclusion && (
                  <div className="border border-white/10 rounded-xl p-4 bg-black/20">
                    <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest flex items-center gap-1.5 mb-3">
                      <Brain className="w-3.5 h-3.5 text-accent" /> Swarm Conclusion
                    </h5>
                    <p className="text-sm text-gray-300 leading-relaxed">{res.swarmConclusion}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>

          {/* AutoResearch Variants with Launch to Social */}
          <motion.div variants={itemVariants}>
            <Card className="border-white/10 bg-white/5">
              <CardHeader>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Zap className="w-5 h-5 text-yellow-400" />
                      AutoResearch Optimizations
                    </CardTitle>
                    <CardDescription className="mt-1">AI-generated content variants ranked by predicted virality lift</CardDescription>
                  </div>
                  {isAuthenticated && (
                    <div className="flex-shrink-0">
                      <Badge className="bg-white/5 text-muted-foreground border-white/10 gap-1">
                        {isUnlimitedCredits
                          ? "Improvements cost 2 credits · you have Unlimited"
                          : `Improvements cost 2 credits · you have ${creditsBalance}`}
                      </Badge>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Content variant cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(localVariants ?? res.contentVariants).map((variant: any, i: number) => {
                    const variantPublishHistory = publishedVariants?.filter((pv) => pv.variantIndex === i) ?? [];
                    const publishedVariant = variantPublishHistory[variantPublishHistory.length - 1];
                    const failedChannels = publishedVariant?.channelResultsJson?.filter((r) => !r.success) ?? [];
                    const scoreDelta = variant.scoreDelta;
                    return (
                      <div key={i} className="relative bg-gradient-to-b from-white/5 to-transparent border border-white/10 p-6 rounded-xl hover:border-yellow-400/50 transition-all">
                        <div className="absolute top-4 right-4 flex flex-col items-end gap-1">
                          <div className="bg-yellow-400/10 text-yellow-400 text-xs font-bold px-2 py-1 rounded">
                            Score: {variant.score.toFixed(0)}
                          </div>
                          {scoreDelta != null && scoreDelta > 0 && (
                            <div className="bg-green-400/10 text-green-400 text-xs font-bold px-2 py-1 rounded flex items-center gap-0.5">
                              <ChevronUp className="w-3 h-3" />
                              +{scoreDelta} NVS
                            </div>
                          )}
                        </div>
                        <h4 className="font-bold text-white mb-2 pr-24">{variant.description}</h4>
                        <ul className="space-y-2 mt-4">
                          {variant.improvements.map((imp: any, j: number) => (
                            <li key={j} className="flex items-start gap-2 text-sm text-muted-foreground">
                              <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                              <span>{imp}</span>
                            </li>
                          ))}
                        </ul>

                        {/* Generate 3 Videos (Pro feature) */}
                        {isAuthenticated && params.id && (
                          <VideoGeneratorPanel
                            suggestion={variant}
                            suggestionIndex={i}
                            simulationId={params.id}
                            creditsBalance={creditsBalance}
                            onOpenPublisher={(videoVariant) =>
                              setPublisherPanel({ variantIndex: i, variant: videoVariant })
                            }
                            existingVariants={generatedVariantsData?.generatedVariants ?? []}
                          />
                        )}

                        {/* Launch to Social button (for non-video publish) */}
                        {isAuthenticated && (
                          <div className="mt-4 pt-4 border-t border-white/10">
                            {publishedVariant ? (
                              <div className="flex flex-col gap-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <Badge className="bg-green-500/15 text-green-400 border-green-500/30 gap-1.5">
                                    <Check className="w-3 h-3" />
                                    {publishedVariant.scheduledAt ? "Scheduled" : "Published"}
                                  </Badge>
                                  {failedChannels.length > 0 && (
                                    <Badge className="bg-red-500/15 text-red-400 border-red-500/30 gap-1.5">
                                      <XCircle className="w-3 h-3" />
                                      {failedChannels.length} failed
                                    </Badge>
                                  )}
                                </div>
                                {failedChannels.length > 0 && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="border-red-400/40 text-red-300 hover:bg-red-400/10 gap-1.5 w-full"
                                    onClick={() => setPublisherPanel({
                                      variantIndex: i,
                                      variant,
                                      initialChannelResults: publishedVariant.channelResultsJson,
                                    })}
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    Retry {failedChannels.length} failed channel{failedChannels.length === 1 ? "" : "s"}
                                  </Button>
                                )}
                              </div>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="border-blue-400/40 text-blue-400 hover:bg-blue-400/10 gap-1.5 w-full"
                                onClick={() => setPublisherPanel({ variantIndex: i, variant })}
                              >
                                <Send className="w-3.5 h-3.5" />
                                Launch to Social
                              </Button>
                            )}
                          </div>
                        )}

                        {/* Real-World Performance (if published and has data) */}
                        {publishedVariant && (
                          <RealWorldPerformance
                            pv={publishedVariant}
                            onSync={() => refetchPublished()}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* A/B Test Launcher — pick 2 ready Veo 3 variants and run a live test */}
                {isAuthenticated && params.id && (
                  <AbTestLauncher
                    simulationId={params.id}
                    variants={generatedVariantsData?.generatedVariants ?? []}
                  />
                )}

                {/* Suggested Personas for Next Iteration */}
                {res.suggestedPersonas && res.suggestedPersonas.length > 0 && (
                  <div className="border border-yellow-400/20 rounded-xl p-4 bg-yellow-400/5">
                    <h5 className="text-xs font-semibold text-yellow-400 uppercase tracking-widest flex items-center gap-1.5 mb-3">
                      <UserPlus className="w-3.5 h-3.5" /> Suggested Personas for Next Iteration
                    </h5>
                    <p className="text-xs text-muted-foreground mb-3">
                      Target these audience segments in your next content iteration to unlock higher conversion rates.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {res.suggestedPersonas.map((sp: any, i: number) => (
                        <div key={i} className="bg-black/20 border border-white/10 rounded-lg p-3 space-y-1.5">
                          <div className="text-sm font-semibold text-white">{sp.archetype}</div>
                          <div className="text-xs text-muted-foreground leading-relaxed">{sp.why}</div>
                          <div className="flex items-start gap-1.5 mt-1.5">
                            <Sparkles className="w-3 h-3 text-yellow-400 shrink-0 mt-0.5" />
                            <span className="text-xs text-yellow-300">{sp.iterationTarget}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      </div>
    </>
  );
}

// ─── A/B Test Launcher ───────────────────────────────────────────────────────
// Lets the user pick two ready Veo 3 variants and launch a real-world A/B test
// powered by the Postiz analytics poller. After launch we poll status every 30s
// and surface the winner verdict when the backend decides one.

interface GeneratedVariantLite {
  id: string;
  status: string;
  variantLabel?: string | null;
  veo3VideoUrl?: string | null;
}

const METRIC_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "engagement_rate", label: "Engagement Rate" },
  { value: "ctr", label: "Click-Through Rate" },
  { value: "share_rate", label: "Share Rate" },
  { value: "reach", label: "Reach" },
];

function AbTestLauncher({
  simulationId,
  variants,
}: {
  simulationId: string;
  variants: GeneratedVariantLite[];
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const ready = variants.filter((v) => v.status === "ready");
  const [controlVariantId, setControlVariantId] = useState<string>("");
  const [challengerIds, setChallengerIds] = useState<string[]>([]);
  const [metric, setMetric] = useState<string>("engagement_rate");
  const [thresholdPct, setThresholdPct] = useState<number>(20);
  const [minSamples, setMinSamples] = useState<number>(100);
  const [budgetUsd, setBudgetUsd] = useState<number>(50);
  const [durationHours, setDurationHours] = useState<number>(72);
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>([]);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const { data: postizConn } = useQuery({
    queryKey: ["postiz-connection"],
    queryFn: async () => {
      const r = await fetch(`${BASE}/api/postiz/connection`, { credentials: "include" });
      if (!r.ok) return { connected: false, channels: [] as Array<{ id: string; name: string }> };
      return r.json() as Promise<{ connected: boolean; channels: Array<{ id: string; name: string }> }>;
    },
  });

  function toggleChallenger(id: string) {
    setChallengerIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }
  function toggleChannel(id: string) {
    setSelectedChannelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${BASE}/api/ab-tests`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          simulationId,
          controlVariantId,
          challengerIds,
          metric,
          thresholdPct,
          minSamples,
          budgetUsd,
          durationHours,
          channelIds: selectedChannelIds,
        }),
      });
      const body = (await res.json()) as { abTest?: { id: string }; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Failed to launch A/B test");
      return body.abTest!;
    },
    onSuccess: (test) => {
      setCreatedId(test.id);
      toast({ title: "A/B test launched", description: "We'll poll Postiz every 10 minutes for a winner." });
      queryClient.invalidateQueries({ queryKey: ["ab-test", test.id] });
    },
    onError: (err: Error) => {
      toast({ title: "Launch failed", description: err.message, variant: "destructive" });
    },
  });

  const { data: status } = useQuery({
    queryKey: ["ab-test", createdId],
    queryFn: async () => {
      const res = await fetch(`${BASE}/api/ab-tests/${createdId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json() as Promise<{
        abTest: { status: string; metric: string; thresholdPct: number };
        decision: { winnerVariantId: string; metricA: number; metricB: number; deltaPct: number; reason: string } | null;
      }>;
    },
    enabled: !!createdId,
    refetchInterval: 30_000,
  });

  if (ready.length < 2) {
    return (
      <div className="border border-white/10 rounded-xl p-4 bg-white/5">
        <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest flex items-center gap-1.5 mb-2">
          <BarChart2 className="w-3.5 h-3.5" /> Run A/B Test
        </h5>
        <p className="text-xs text-muted-foreground">
          Generate at least two Veo 3 variants above to launch a live A/B test on Postiz.
        </p>
      </div>
    );
  }

  if (createdId && status) {
    const winnerLabel = (() => {
      if (!status.decision) return null;
      const w = ready.find((v) => v.id === status.decision!.winnerVariantId);
      return w?.variantLabel ?? "Variant";
    })();
    return (
      <div className="border border-purple-400/20 rounded-xl p-4 bg-purple-500/5">
        <h5 className="text-xs font-semibold text-purple-300 uppercase tracking-widest flex items-center gap-1.5 mb-3">
          <BarChart2 className="w-3.5 h-3.5" /> A/B Test — {status.abTest.status}
        </h5>
        {status.decision ? (
          <div className="space-y-2 text-sm">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-yellow-400" />
              <span className="text-white font-semibold">Winner: {winnerLabel}</span>
              <Badge className="bg-green-500/15 text-green-300 border-green-400/30">
                +{status.decision.deltaPct.toFixed(1)}%
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">{status.decision.reason}</p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Polling Postiz analytics — winner will appear here when the {status.abTest.metric}
            {" "}delta exceeds {status.abTest.thresholdPct}%.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="border border-white/10 rounded-xl p-4 bg-white/5 space-y-4">
      <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest flex items-center gap-1.5">
        <BarChart2 className="w-3.5 h-3.5" /> Run A/B Test
      </h5>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <Label className="text-xs text-muted-foreground">Control variant</Label>
          <select
            className="w-full mt-1 bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
            value={controlVariantId}
            onChange={(e) => {
              setControlVariantId(e.target.value);
              setChallengerIds((prev) => prev.filter((x) => x !== e.target.value));
            }}
          >
            <option value="">Select…</option>
            {ready.map((v) => (
              <option key={v.id} value={v.id}>{v.variantLabel ?? v.id.slice(0, 6)}</option>
            ))}
          </select>
        </div>
        <div>
          <Label className="text-xs text-muted-foreground">Challenger variants ({challengerIds.length})</Label>
          <div className="mt-1 max-h-32 overflow-y-auto bg-black/30 border border-white/10 rounded-lg p-2 space-y-1">
            {ready.filter((v) => v.id !== controlVariantId).map((v) => (
              <label key={v.id} className="flex items-center gap-2 text-sm text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={challengerIds.includes(v.id)}
                  onChange={() => toggleChallenger(v.id)}
                />
                <span>{v.variantLabel ?? v.id.slice(0, 6)}</span>
              </label>
            ))}
            {ready.filter((v) => v.id !== controlVariantId).length === 0 && (
              <p className="text-xs text-muted-foreground">Pick a control above first.</p>
            )}
          </div>
        </div>
        <div>
          <Label className="text-xs text-muted-foreground">Winning metric</Label>
          <select
            className="w-full mt-1 bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
            value={metric}
            onChange={(e) => setMetric(e.target.value)}
          >
            {METRIC_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </div>
        <div>
          <Label className="text-xs text-muted-foreground">Threshold (% lift)</Label>
          <Input
            type="number"
            min={1}
            max={200}
            value={thresholdPct}
            onChange={(e) => setThresholdPct(Math.max(1, Math.min(200, parseInt(e.target.value) || 20)))}
            className="mt-1 bg-black/30 border-white/10 text-white"
          />
        </div>
        <div>
          <Label className="text-xs text-muted-foreground">Min samples per side</Label>
          <Input
            type="number"
            min={10}
            value={minSamples}
            onChange={(e) => setMinSamples(Math.max(10, parseInt(e.target.value) || 100))}
            className="mt-1 bg-black/30 border-white/10 text-white"
          />
        </div>
        <div>
          <Label className="text-xs text-muted-foreground">Budget (USD)</Label>
          <Input
            type="number"
            min={0}
            value={budgetUsd}
            onChange={(e) => setBudgetUsd(Math.max(0, parseInt(e.target.value) || 0))}
            className="mt-1 bg-black/30 border-white/10 text-white"
          />
        </div>
        <div>
          <Label className="text-xs text-muted-foreground">Duration (hours)</Label>
          <Input
            type="number"
            min={1}
            max={720}
            value={durationHours}
            onChange={(e) => setDurationHours(Math.max(1, Math.min(720, parseInt(e.target.value) || 72)))}
            className="mt-1 bg-black/30 border-white/10 text-white"
          />
        </div>
      </div>

      {postizConn?.connected && postizConn.channels.length > 0 && (
        <div>
          <Label className="text-xs text-muted-foreground">
            Launch on Postiz channels ({selectedChannelIds.length} selected)
          </Label>
          <div className="mt-1 flex flex-wrap gap-2">
            {postizConn.channels.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => toggleChannel(ch.id)}
                className={`text-xs px-3 py-1.5 rounded-full border ${
                  selectedChannelIds.includes(ch.id)
                    ? "bg-purple-500/30 border-purple-300 text-white"
                    : "bg-black/20 border-white/10 text-muted-foreground"
                }`}
              >
                {ch.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <Button
        size="sm"
        onClick={() => createMutation.mutate()}
        disabled={!controlVariantId || challengerIds.length === 0 || createMutation.isPending}
        className="bg-purple-600 hover:bg-purple-700 text-white gap-1.5"
      >
        <BarChart2 className="w-4 h-4" />
        {createMutation.isPending ? "Launching…" : "Launch A/B Test"}
      </Button>
    </div>
  );
}
