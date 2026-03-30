import React, { lazy, Suspense, useState, useEffect } from "react";
import { useParams, Link } from "wouter";
import PageMeta from "@/components/PageMeta";
import JsonLd from "@/components/JsonLd";
import {
  Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer, Tooltip as RechartsTooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Cell,
} from "recharts";
const Brain3D = lazy(() => import("@/components/Brain3D").then((m) => ({ default: m.Brain3D })));
import {
  ArrowLeft, Brain, Users, Zap, TrendingUp, Sparkles, Share2, MessageSquare, Target,
  Download, Check, RefreshCw, Lock, Send, X, Calendar, BarChart2, TrendingDown, Minus,
  Award, ChevronDown, ChevronUp, FileText, Tv2, Mic, Hash, Clock, MonitorPlay, CheckCircle2, XCircle, Info,
} from "lucide-react";
import { VideoActionButtons } from "@/components/VideoActionButtons";
import { buildCaption } from "@/lib/videoActions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Gauge } from "@/components/ui/Gauge";
import { useGetSimulationResult, useRunAutoResearchIteration, useGetUsage } from "@/hooks/use-api-facade";
import { useAuth } from "@workspace/replit-auth-web";
import { useToast } from "@/hooks/use-toast";
import { motion, type Variants } from "framer-motion";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { VideoGeneratorPanel, VideoLightbox } from "@/components/VideoGeneratorPanel";
import { AgentSwarmGrid } from "@/components/AgentSwarmGrid";
import { SwarmSummaryPanel, extractAgentInsights } from "@/components/SwarmSummaryPanel";
import { ReactionBreakdownPanel, AudienceReactionsInline } from "@/components/ReactionBreakdownPanel";
import type { ReactionType } from "@/components/ReactionBreakdownPanel";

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
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";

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

async function publishVariant(payload: {
  simulationId: string;
  variantIndex: number;
  channelIds: string[];
  content: string;
  scheduledAt?: string;
}) {
  const res = await fetch(`${BASE}/api/publish`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Failed to publish");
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
  onClose,
  onPublished,
}: {
  variant: { description: string; score: number; improvements: string[]; videoUrl?: string };
  variantIndex: number;
  simulationId: string;
  simulationResult: Record<string, unknown>;
  onClose: () => void;
  onPublished: () => void;
}) {
  const DEFAULT_CHANNEL_ID = "cmlw3o84j00wyny0yce3orab7";

  const [content, setContent] = useState(
    `${variant.description}\n\n${variant.improvements.slice(0, 2).join(" | ")}`,
  );
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [scheduledAt, setScheduledAt] = useState("");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: postizConn } = useQuery({
    queryKey: ["postiz-connection"],
    queryFn: fetchPostizConnection,
  });

  useEffect(() => {
    if (postizConn?.channels?.length && selectedChannels.length === 0) {
      const hasDefault = postizConn.channels.some((ch) => ch.id === DEFAULT_CHANNEL_ID);
      if (hasDefault) {
        setSelectedChannels([DEFAULT_CHANNEL_ID]);
      }
    }
  }, [postizConn]);

  const publishMutation = useMutation({
    mutationFn: publishVariant,
    onSuccess: () => {
      toast({ title: "Published!", description: "Your content has been sent to Postiz." });
      queryClient.invalidateQueries({ queryKey: ["published-variants", simulationId] });
      onPublished();
      onClose();
    },
    onError: (err: Error) => {
      toast({ title: "Publish failed", description: err.message, variant: "destructive" });
    },
  });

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
          {/* Video attachment indicator + actions */}
          {variant.videoUrl && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 p-3 bg-purple-500/10 border border-purple-500/20 rounded-lg">
                <span className="text-purple-400 text-sm">🎬</span>
                <span className="text-sm text-purple-300 font-medium">Veo 3 generated video attached</span>
                <Badge className="bg-purple-500/20 text-purple-300 border-purple-500/30 text-xs ml-auto">Video</Badge>
              </div>
              <VideoActionButtons
                videoUrl={variant.videoUrl}
                caption={buildCaption(variant.description, variant.improvements)}
                filename="veo3-video.mp4"
                size="sm"
              />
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

        <div className="flex gap-3 p-6 border-t border-white/10">
          <Button variant="outline" onClick={onClose} className="flex-1 border-white/20 text-white">
            Cancel
          </Button>
          <Button
            className="flex-1 gap-2"
            disabled={
              !content.trim() ||
              selectedChannels.length === 0 ||
              publishMutation.isPending
            }
            onClick={() =>
              publishMutation.mutate({
                simulationId,
                variantIndex,
                channelIds: selectedChannels,
                content: content.trim(),
                scheduledAt: scheduledAt || undefined,
              })
            }
          >
            {publishMutation.isPending ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            {scheduledAt ? "Schedule Post" : "Publish Now"}
          </Button>
        </div>
      </div>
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
  const shareToken = typeof window !== "undefined"
    ? (new URLSearchParams(window.location.search)).get("token") ?? undefined
    : undefined;
  const comparisonId = typeof window !== "undefined"
    ? (new URLSearchParams(window.location.search)).get("comparisonId") ?? undefined
    : undefined;
  const { data, isLoading, error } = useGetSimulationResult(params.id || "", shareToken ? { token: shareToken } : undefined);
  const { isAuthenticated } = useAuth();
  const { data: usageData } = useGetUsage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [visibleFishCount, setVisibleFishCount] = useState(0);
  const [localVariants, setLocalVariants] = useState<Array<{ rank: number; description: string; score: number; improvements: string[] }> | null>(null);
  const [publisherPanel, setPublisherPanel] = useState<{ variantIndex: number; variant: { description: string; score: number; improvements: string[]; videoUrl?: string } } | null>(null);
  const [uploadLightboxOpen, setUploadLightboxOpen] = useState(false);
  const autoResearchMutation = useRunAutoResearchIteration();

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

  const isPro = isAuthenticated && usageData?.tier === "pro";

  const { data: publishedVariants, refetch: refetchPublished } = useQuery({
    queryKey: ["published-variants", params.id],
    queryFn: () => fetchPublishedVariants(params.id ?? ""),
    enabled: !!params.id && isAuthenticated,
  });

  // Progressive fish reveal:
  // Phase 1: while page data is loading, run a synthetic 0→20 fish timer over ~6s to animate the tank
  // Phase 2: when data arrives, do a final progressive reveal with real fish data
  useEffect(() => {
    if (isLoading) {
      // Synthetic reveal during simulation (0→20 fish over ~6 seconds while backend is running)
      setVisibleFishCount(0);
      let count = 0;
      const iv = setInterval(() => {
        count++;
        setVisibleFishCount(count);
        if (count >= 20) clearInterval(iv);
      }, 300);
      return () => clearInterval(iv);
    }
    if (data?.result?.swarmPersonas?.length) {
      // Real data arrived — reset and reveal real fish
      const total = Math.min(data.result.swarmPersonas.length, 20);
      setVisibleFishCount(0);
      let count = 0;
      const iv = setInterval(() => {
        count++;
        setVisibleFishCount(count);
        if (count >= total) clearInterval(iv);
      }, 150);
      return () => clearInterval(iv);
    }
    return undefined;
  }, [isLoading, data?.result?.swarmPersonas?.length]);

  const handleAutoResearchIterate = async () => {
    if (!params.id) return;
    try {
      const result = await autoResearchMutation.mutateAsync({ data: { simulationId: params.id, iterations: 5 } });
      if (result.contentVariants) {
        setLocalVariants(result.contentVariants as typeof localVariants);
        toast({ title: "AutoResearch complete!", description: `${result.autoResearchIterations} optimization iterations run.` });
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { code?: string } } };
      if (e?.response?.data?.code === "PRO_REQUIRED") {
        toast({ title: "Pro plan required", description: "Upgrade to Pro to run additional AutoResearch iterations.", variant: "destructive" });
      } else {
        toast({ title: "AutoResearch failed", description: "Could not run optimization iterations.", variant: "destructive" });
      }
    }
  };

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

  // Synthetic placeholder personas shown while simulation is loading
  const PLACEHOLDER_PERSONAS = Array.from({ length: 20 }, (_, i) => ({
    name: `Agent-${String(i + 1).padStart(3, "0")}`,
    age: 25 + (i % 30),
    archetype: ["Tech Early Adopter","Gen-Z Creator","Urban Professional","Skeptical Parent","Gaming Streamer","Fashion Blogger","Deal Hunter","College Student","Fitness Enthusiast","Eco-Conscious Millennial","Small Business Owner","Political Activist","Health Professional","Rural Traditionalist","Food and Culture Writer","Crypto Native","Sports Fan","DIY Maker","Baby Boomer Executive","Suburban Parent"][i],
    shareProb: 0.25 + (((i * 37 + 13) % 100) / 100) * 0.55,
    reaction: "Analyzing…",
    reactionType: (["like","comment","intent_to_buy","question","anger","share","wow","scroll_past"] as ReactionType[])[i % 8],
  }));

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
        <div className="mb-8 flex items-center justify-between gap-4 flex-wrap">
          <Link href="/dashboard" className="text-muted-foreground hover:text-white flex items-center text-sm font-medium transition-colors">
            <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
          </Link>
        </div>
        <Card className="border-white/10 bg-white/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="w-5 h-5 text-accent" />
              MiroFish Swarm
            </CardTitle>
            <CardDescription>
              20 AI personas — see how each reacted
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AgentSwarmGrid
              personas={PLACEHOLDER_PERSONAS}
              visibleCount={visibleFishCount}
              isLoading={true}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !data || !data.result) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center min-h-[50vh]">
        <h2 className="text-2xl font-bold mb-4 text-white">Result Not Found</h2>
        <p className="text-muted-foreground mb-6">Could not load simulation results. It may have failed or expired.</p>
        <Link href="/dashboard"><Button>Back to Dashboard</Button></Link>
      </div>
    );
  }

  const res = data.result;
  const isHighViral = res.neuralViralityScore >= 80;
  const calibration = res.calibration as { dataPointCount: number; scoreOffset: number } | undefined;

  // Media preview helpers (avoid complex boolean logic inside JSX which confuses parser)
  const dataAny = data as Record<string, unknown>;
  const uploadIdStr = typeof dataAny.uploadId === "string" ? dataAny.uploadId : null;
  const mediaType = typeof dataAny.mediaType === "string" ? dataAny.mediaType : null;
  const isFileUpload = !!(uploadIdStr && (mediaType === "video" || mediaType === "image"));
  const isUrlVideo = !uploadIdStr && !!(data.url) && data.contentType === "video";
  const canShowMediaPreview = isFileUpload || isUrlVideo;
  const mediaPreviewUrl = isFileUpload
    ? `${BASE}/api/uploads/${uploadIdStr}/file`
    : (data.url ?? "");
  const mediaPreviewLabel = (data.filename as string | null) ?? data.url ?? "Original content";
  const mediaPreviewType = mediaType === "image" ? "image" : "video" as const;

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

  const brainBarData = res.brainRegions.map((r) => ({
    name: r.name.length > 12 ? r.name.slice(0, 11) + "…" : r.name,
    fullName: r.name,
    score: Math.round(r.score),
    category: r.category,
  }));

  const resultTitle = data?.filename ?? data?.url ?? "Simulation";
  const resultScore = data?.result?.neuralViralityScore;
  const dynamicTitle = resultScore
    ? `Viral Score ${Math.round(resultScore as number)} for ${resultTitle}`
    : `Results for ${resultTitle}`;
  const dynamicDescription = `View the NeuralViral AI virality analysis for "${resultTitle}". See brain region encodings, MiroFish swarm reactions, AutoResearch suggestions, and a full NeuralViral Score breakdown.`;

  const resultWebPageSchema = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${dynamicTitle} — NeuralViral`,
    description: dynamicDescription,
    url: `https://neuralviral.replit.app/results/${params.id}`,
  };

  return (
    <>
      <PageMeta
        title={dynamicTitle}
        description={dynamicDescription}
        canonicalPath={`/results/${params.id}`}
        noindex
      />
      <JsonLd data={resultWebPageSchema} />
      {publisherPanel && (
        <PublisherPanel
          variant={publisherPanel.variant}
          variantIndex={publisherPanel.variantIndex}
          simulationId={params.id ?? ""}
          simulationResult={res as Record<string, unknown>}
          onClose={() => setPublisherPanel(null)}
          onPublished={() => refetchPublished()}
        />
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
        <div className="mb-8 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            {comparisonId ? (
              <Link href={`/compare/${comparisonId}`} className="text-muted-foreground hover:text-white flex items-center text-sm font-medium transition-colors">
                <ArrowLeft className="w-4 h-4 mr-2" /> Back to Comparison
              </Link>
            ) : (
              <Link href="/dashboard" className="text-muted-foreground hover:text-white flex items-center text-sm font-medium transition-colors">
                <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
              </Link>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="border-white/20 bg-white/5 text-white capitalize">
              {data.contentType} &bull; {new Date(data.createdAt).toLocaleDateString()}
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

        {/* Lightbox for original uploaded or URL content */}
        {uploadLightboxOpen && canShowMediaPreview && (
          <VideoLightbox
            url={mediaPreviewUrl}
            label={mediaPreviewLabel}
            onClose={() => setUploadLightboxOpen(false)}
            mediaType={mediaPreviewType}
          />
        )}

        <motion.div variants={containerVariants} initial="hidden" animate="visible" className="space-y-6">

          {/* Uploaded/URL content preview — clickable button to open lightbox */}
          {canShowMediaPreview && (
            <motion.div variants={itemVariants}>
              <button
                type="button"
                onClick={() => setUploadLightboxOpen(true)}
                className="w-full text-left group relative overflow-hidden rounded-xl border border-white/10 bg-white/5 hover:bg-white/8 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 px-4 py-3">
                  <div className="w-8 h-8 rounded-full bg-sky-500/20 flex items-center justify-center shrink-0">
                    {mediaPreviewType === "video" ? (
                      <svg className="w-4 h-4 text-sky-400" fill="currentColor" viewBox="0 0 20 20"><path d="M2 6a2 2 0 012-2h6a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zM14.553 7.106A1 1 0 0014 8v4a1 1 0 00.553.894l2 1A1 1 0 0018 13V7a1 1 0 00-1.447-.894l-2 1z" /></svg>
                    ) : (
                      <svg className="w-4 h-4 text-sky-400" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M4 3a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V5a2 2 0 00-2-2H4zm12 12H4l4-8 3 6 2-4 3 6z" clipRule="evenodd" /></svg>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{mediaPreviewLabel}</p>
                    <p className="text-xs text-muted-foreground">Click to view original {mediaPreviewType}</p>
                  </div>
                  <svg className="w-4 h-4 text-muted-foreground group-hover:text-sky-400 transition-colors shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                </div>
              </button>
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

                  {/* User description (always shown when provided) */}
                  {(res as Record<string, unknown>).userDescription && (
                    <div className="mt-4 pt-4 border-t border-white/10">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Your Description</p>
                      <p className="text-sm text-muted-foreground leading-relaxed">
                        {String((res as Record<string, unknown>).userDescription)}
                      </p>
                    </div>
                  )}

                  {/* Vision Analysis — GPT-4o (shown when available) */}
                  {(res as Record<string, unknown>).visionAnalysis && (
                    <div className="mt-4 pt-4 border-t border-white/10">
                      <p className="text-xs font-semibold text-sky-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-400 inline-block" />
                        Vision Analysis — GPT-4o
                      </p>
                      <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                        {String((res as Record<string, unknown>).visionAnalysis)}
                      </p>
                    </div>
                  )}

                  {/* Audience Reactions inline */}
                  {res.reactionBreakdown && (
                    <div className="mt-4 pt-4 border-t border-white/10">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Audience Reactions</p>
                      <AudienceReactionsInline breakdown={res.reactionBreakdown as Partial<Record<ReactionType, number>>} />
                    </div>
                  )}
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
                <CardContent className="flex justify-center items-center py-8 relative z-10">
                  <Gauge value={res.neuralViralityScore} size={220} strokeWidth={16} />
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
                  Brain region activation scores from Stage 1 of the pipeline — interactive 3D view — drag to rotate.
                  Colors indicate activation level (blue=low, green=mid, red=high).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="flex flex-col justify-center">
                    <Suspense fallback={null}>
                      <Brain3D regions={res.brainRegions} numVertices={res.numVertices ?? undefined} />
                    </Suspense>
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
                <TooltipProvider delayDuration={200}>
                  <div className="mt-4 space-y-1.5">
                    {res.brainRegions.map((r) => {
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

          {/* MiroFish Swarm Agent Grid */}
          <motion.div variants={itemVariants}>
            <Card className="border-white/10 bg-white/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-accent" />
                  MiroFish Swarm
                </CardTitle>
                <CardDescription>
                  20 AI personas — see how each reacted
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <AgentSwarmGrid
                  personas={res.swarmPersonas as Array<{ name: string; age: number; archetype: string; shareProb: number; reaction: string; reactionType?: ReactionType }>}
                  visibleCount={visibleFishCount}
                  isLoading={visibleFishCount < res.swarmPersonas.length}
                />

                {/* Swarm Summary Panel — appears after all 20 agents revealed */}
                {visibleFishCount >= 20 && res.swarmPersonas.length > 0 && (
                  <SwarmSummaryPanel
                    personas={res.swarmPersonas as Array<{ name: string; age: number; archetype: string; shareProb: number; reaction: string; reactionType?: ReactionType }>}
                  />
                )}

                {/* Reaction Breakdown */}
                {res.reactionBreakdown && visibleFishCount > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Audience Reaction Breakdown</p>
                    <ReactionBreakdownPanel
                      breakdown={res.reactionBreakdown as Partial<Record<ReactionType, number>>}
                      personas={res.swarmPersonas as Array<{ name: string; age: number; archetype: string; shareProb: number; reaction: string; reactionType?: ReactionType }>}
                    />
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
                    <CardDescription className="mt-1">AI-generated content variants to maximize virality</CardDescription>
                  </div>
                  {isAuthenticated && (
                    <div className="flex-shrink-0">
                      {isPro ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-yellow-400/40 text-yellow-400 hover:bg-yellow-400/10"
                          onClick={handleAutoResearchIterate}
                          disabled={autoResearchMutation.isPending}
                        >
                          {autoResearchMutation.isPending ? (
                            <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                          ) : (
                            <RefreshCw className="w-4 h-4 mr-2" />
                          )}
                          Re-run Optimization
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-white/20 text-muted-foreground cursor-not-allowed opacity-60"
                          disabled
                          title="Upgrade to Pro to re-run AutoResearch iterations"
                        >
                          <Lock className="w-3 h-3 mr-1.5" />
                          Pro Only
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(localVariants ?? res.contentVariants).map((variant, i) => {
                    const publishedVariant = publishedVariants?.find((pv) => pv.variantIndex === i);
                    const scoreDelta = variant.scoreDelta;
                    const agentInsights = res.swarmPersonas?.length
                      ? extractAgentInsights(res.swarmPersonas as Array<{ name: string; age: number; archetype: string; shareProb: number; reaction: string; reactionType?: ReactionType }>)
                      : null;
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
                          {variant.improvements.map((imp, j) => (
                            <li key={j} className="flex items-start gap-2 text-sm text-muted-foreground">
                              <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                              <span>{imp}</span>
                            </li>
                          ))}
                        </ul>

                        {/* Agent Insights — grounded in actual swarm data */}
                        {agentInsights && (agentInsights.commentQuotes.length > 0 || agentInsights.intentPersonas.length > 0 || agentInsights.questionPersonas.length > 0) && (
                          <div className="mt-4 pt-4 border-t border-white/8 rounded-xl bg-white/3 p-3 space-y-2">
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                              <Users className="w-3 h-3" />
                              Agent Insights
                            </p>
                            <div className="space-y-1.5">
                              {agentInsights.intentPersonas.length > 0 && (
                                <p className="text-xs text-yellow-300">
                                  💰 {agentInsights.intentPersonas.length} agent{agentInsights.intentPersonas.length !== 1 ? "s" : ""} signalled purchase intent
                                  {agentInsights.intentPersonas.length <= 2 ? ` — ${agentInsights.intentPersonas.join(", ")}` : ` — ${agentInsights.intentPersonas.slice(0, 2).join(", ")} +${agentInsights.intentPersonas.length - 2} more`}
                                  {agentInsights.intentPersonas.length >= 2 ? " — add a CTA" : ""}
                                </p>
                              )}
                              {agentInsights.questionPersonas.length > 0 && (
                                <p className="text-xs text-sky-300">
                                  ❓ {agentInsights.questionPersonas.length} agent{agentInsights.questionPersonas.length !== 1 ? "s" : ""} asked questions — consider addressing in captions
                                </p>
                              )}
                              {agentInsights.commentQuotes.slice(0, 2).map((q, qi) => (
                                <p key={qi} className="text-xs text-gray-400 italic">
                                  💬 <span className="text-white not-italic font-medium">{q.name}</span> said: "{q.reaction.length > 80 ? q.reaction.slice(0, 80) + "…" : q.reaction}"
                                </p>
                              ))}
                              {agentInsights.angerPersonas.length > 0 && (
                                <p className="text-xs text-red-400">
                                  😡 {agentInsights.angerPersonas.length} negative reaction{agentInsights.angerPersonas.length !== 1 ? "s" : ""} — review tone and messaging
                                </p>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Generate 3 Videos (Pro feature) */}
                        {isAuthenticated && params.id && (
                          <VideoGeneratorPanel
                            suggestion={variant}
                            suggestionIndex={i}
                            simulationId={params.id}
                            isPro={isPro}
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
                              <div className="flex items-center gap-2">
                                <Badge className="bg-green-500/15 text-green-400 border-green-500/30 gap-1.5">
                                  <Check className="w-3 h-3" />
                                  {publishedVariant.scheduledAt ? "Scheduled" : "Published"}
                                </Badge>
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
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      </div>
    </>
  );
}
