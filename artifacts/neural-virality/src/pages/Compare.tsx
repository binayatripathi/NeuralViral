import React, { useEffect, useRef, useState } from "react";
import { useParams, Link } from "wouter";
import PageMeta from "@/components/PageMeta";
import JsonLd from "@/components/JsonLd";
import {
  Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer, Tooltip as RechartsTooltip, Legend,
} from "recharts";
import {
  ArrowLeft, Trophy, Brain, Zap, Share2, TrendingUp, MessageSquare, RefreshCw, CheckCircle2,
  AlertCircle, Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { motion } from "framer-motion";
import { useToast } from "@/hooks/use-toast";

const BASE = (import.meta.env.BASE_URL as string)?.replace(/\/$/, "") ?? "";

const VIDEO_COLORS = ["#818cf8", "#34d399", "#fb7185"];
const VIDEO_COLOR_CLASSES = [
  "text-indigo-400 border-indigo-500/40 bg-indigo-500/10",
  "text-emerald-400 border-emerald-500/40 bg-emerald-500/10",
  "text-rose-400 border-rose-500/40 bg-rose-500/10",
];

interface VideoResult {
  simulationId: string;
  label: string;
  status: string;
  progress: number;
  currentStep: string | null;
  result: Record<string, unknown> | null;
  url: string | null;
  filename: string | null;
  contentType: string;
}

interface ComparisonData {
  comparisonId: string;
  status: string;
  videos: VideoResult[];
}

async function fetchComparison(id: string): Promise<ComparisonData> {
  const res = await fetch(`${BASE}/api/compare/${id}`, { credentials: "include" });
  if (!res.ok) {
    const err = await res.json() as { error?: string };
    throw new Error(err.error ?? "Failed to fetch comparison");
  }
  return res.json() as Promise<ComparisonData>;
}

function getMetrics(result: Record<string, unknown> | null) {
  if (!result) return null;
  return {
    nvs: typeof result.neuralViralityScore === "number" ? result.neuralViralityScore : 0,
    ctr: typeof result.predictedCtr === "number" ? result.predictedCtr : 0,
    shareProb: typeof result.shareProbability === "number" ? result.shareProbability : 0,
    velocity: typeof result.viralityVelocity === "number" ? result.viralityVelocity : 0,
    sentiment: typeof result.sentimentScore === "number" ? result.sentimentScore : 0,
  };
}

function StatusBadge({ status }: { status: string }) {
  if (status === "completed") {
    return (
      <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 gap-1">
        <CheckCircle2 className="w-3 h-3" /> Done
      </Badge>
    );
  }
  if (status === "failed") {
    return (
      <Badge className="bg-red-500/10 text-red-400 border-red-500/30 gap-1">
        <AlertCircle className="w-3 h-3" /> Failed
      </Badge>
    );
  }
  return (
    <Badge className="bg-yellow-500/10 text-yellow-400 border-yellow-500/30 gap-1">
      <Clock className="w-3 h-3" /> Running
    </Badge>
  );
}

function MetricRow({
  label,
  icon,
  values,
  higherIsBetter = true,
  format,
}: {
  label: string;
  icon: React.ReactNode;
  values: (number | null)[];
  higherIsBetter?: boolean;
  format: (v: number) => string;
}) {
  const definedValues = values.map((v, i) => ({ v, i })).filter((x) => x.v !== null);
  let winnerIdx: number | null = null;
  if (definedValues.length > 0) {
    const best = definedValues.reduce((a, b) =>
      higherIsBetter ? (a.v! > b.v! ? a : b) : (a.v! < b.v! ? a : b),
    );
    winnerIdx = best.i;
  }

  return (
    <div className="grid items-center gap-3 py-3 border-b border-white/5 last:border-0"
      style={{ gridTemplateColumns: `1fr repeat(${values.length}, 1fr)` }}>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {icon}
        <span>{label}</span>
      </div>
      {values.map((v, i) => (
        <div key={i} className="text-center">
          {v === null ? (
            <span className="text-muted-foreground text-sm">—</span>
          ) : (
            <div className={`inline-flex items-center gap-1 ${i === winnerIdx ? "font-bold text-white" : "text-muted-foreground"}`}>
              {i === winnerIdx && <Trophy className="w-3.5 h-3.5 text-yellow-400" />}
              <span className="text-sm">{format(v)}</span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function Compare() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [data, setData] = useState<ComparisonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = async () => {
    try {
      const result = await fetchComparison(id);
      setData(result);
      setError(null);
      if (result.status === "completed" || result.status === "partial") {
        if (pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load comparison");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    pollRef.current = setInterval(() => {
      load().catch(console.error);
    }, 2500);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [id]);

  const handleRefresh = () => {
    setLoading(true);
    load().catch(() => setLoading(false));
    toast({ title: "Refreshing comparison..." });
  };

  if (loading && !data) {
    return (
      <div className="flex-1 w-full max-w-5xl mx-auto px-4 py-12 flex flex-col items-center justify-center min-h-[calc(100vh-4rem)]">
        <div className="relative w-24 h-24 mb-6">
          <div className="absolute inset-0 border-4 border-white/10 rounded-full"></div>
          <div className="absolute inset-0 border-4 border-primary rounded-full border-t-transparent animate-spin"></div>
          <Brain className="w-8 h-8 text-white absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
        </div>
        <h2 className="text-xl font-bold text-white">Loading comparison...</h2>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 w-full max-w-5xl mx-auto px-4 py-12 flex flex-col items-center justify-center">
        <AlertCircle className="w-12 h-12 text-red-400 mb-4" />
        <h2 className="text-xl font-bold text-white mb-2">Error loading comparison</h2>
        <p className="text-muted-foreground mb-6">{error}</p>
        <Button onClick={handleRefresh}>Try Again</Button>
      </div>
    );
  }

  if (!data) return null;

  const { videos } = data;
  const allCompleted = videos.every((v) => v.status === "completed");
  const completedVideos = videos.filter((v) => v.status === "completed");
  const allMetrics = videos.map((v) => getMetrics(v.result));

  const radarData = [
    { axis: "NVS", label: "NeuralViral Score" },
    { axis: "CTR", label: "CTR" },
    { axis: "Share %", label: "Share Probability" },
    { axis: "Velocity", label: "Virality Velocity" },
    { axis: "Sentiment", label: "Sentiment" },
  ].map(({ axis, label }) => {
    const entry: Record<string, number | string> = { axis };
    videos.forEach((v, i) => {
      const m = allMetrics[i];
      if (m) {
        const raw =
          label === "NeuralViral Score" ? m.nvs :
          label === "CTR" ? m.ctr * 10 :
          label === "Share Probability" ? m.shareProb * 100 :
          label === "Virality Velocity" ? m.velocity * 20 :
          m.sentiment * 100;
        entry[`v${i}`] = Math.round(Math.min(100, Math.max(0, raw)));
      }
    });
    return entry;
  });

  const overallWinner = (() => {
    if (completedVideos.length < 2) return null;
    const scores = completedVideos.map((v) => {
      const m = getMetrics(v.result);
      if (!m) return { v, score: 0 };
      const composite = m.nvs * 0.4 + m.ctr * 10 * 0.25 + m.shareProb * 100 * 0.20 + m.velocity * 20 * 0.15;
      return { v, score: composite };
    });
    scores.sort((a, b) => b.score - a.score);
    return scores[0].v;
  })();

  const winnerOriginalIdx = overallWinner ? videos.indexOf(overallWinner) : -1;

  const overallRecommendation = (() => {
    if (!overallWinner || winnerOriginalIdx < 0) return null;
    const winnerMetrics = allMetrics[winnerOriginalIdx];
    if (!winnerMetrics) return null;

    const issues = videos
      .filter((v) => v !== overallWinner && v.result)
      .map((v) => {
        const m = getMetrics(v.result);
        if (!m) return "";
        const gaps: string[] = [];
        if (winnerMetrics.nvs - m.nvs > 5) gaps.push(`lower NVS (${m.nvs} vs ${winnerMetrics.nvs})`);
        if (winnerMetrics.ctr - m.ctr > 0.5) gaps.push(`lower CTR (${m.ctr.toFixed(1)}% vs ${winnerMetrics.ctr.toFixed(1)}%)`);
        if (winnerMetrics.shareProb - m.shareProb > 0.05) gaps.push(`lower share probability`);
        return gaps.length > 0 ? `${v.label}: ${gaps.join(", ")}` : null;
      })
      .filter(Boolean);

    return {
      winner: overallWinner,
      idx: winnerOriginalIdx,
      issues,
    };
  })();

  const compareTitle = data
    ? `Comparing ${data.videos.length} Videos`
    : "Video Comparison";
  const compareDescription =
    "Compare up to 3 content pieces side-by-side using NeuralViral's AI virality engine. View NeuralViral Scores, CTR predictions, share probabilities, and brain region encodings for each video.";

  const compareWebPageSchema = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${compareTitle} — NeuralViral`,
    description: compareDescription,
    url: `https://neuralviral.replit.app/compare/${id}`,
  };

  return (
    <div className="flex-1 w-full max-w-5xl mx-auto px-4 py-8 sm:px-6">
      <PageMeta
        title={compareTitle}
        description={compareDescription}
        canonicalPath={`/compare/${id}`}
        noindex
      />
      <JsonLd data={compareWebPageSchema} />
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <Link href="/simulate">
            <Button variant="ghost" size="sm" className="gap-2 text-muted-foreground hover:text-white">
              <ArrowLeft className="w-4 h-4" />
              Back to Simulate
            </Button>
          </Link>
        </div>
        <Button variant="outline" size="sm" className="gap-2 border-white/20 text-white" onClick={handleRefresh}>
          <RefreshCw className="w-4 h-4" />
          Refresh
        </Button>
      </div>

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-3xl font-display font-bold text-white mb-2">Video Comparison</h1>
        <p className="text-muted-foreground mb-8">
          {data.status === "running"
            ? "Simulations are running. Results will appear as they complete."
            : `Comparing ${videos.length} videos side by side.`}
        </p>

        {!allCompleted && (
          <div className="grid gap-4 mb-8" style={{ gridTemplateColumns: `repeat(${videos.length}, 1fr)` }}>
            {videos.map((v, i) => (
              <Card key={v.simulationId} className="bg-white/5 border-white/10">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className={`text-sm font-semibold px-2 py-0.5 rounded border ${VIDEO_COLOR_CLASSES[i]}`}>
                      {v.label}
                    </span>
                    <StatusBadge status={v.status} />
                  </div>
                  {v.status !== "completed" && v.status !== "failed" && (
                    <>
                      <Progress
                        value={v.progress ?? 0}
                        className="h-1.5 bg-white/10 mb-2 [&>div]:bg-gradient-to-r [&>div]:from-primary [&>div]:to-accent"
                      />
                      <p className="text-xs text-muted-foreground truncate">{v.currentStep ?? "Initializing..."}</p>
                    </>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {completedVideos.length >= 1 && (
          <>
            {overallRecommendation && completedVideos.length >= 2 && (
              <Card className="mb-8 border-yellow-500/30 bg-yellow-500/5">
                <CardContent className="p-6">
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 rounded-full bg-yellow-500/20 flex items-center justify-center shrink-0">
                      <Trophy className="w-6 h-6 text-yellow-400" />
                    </div>
                    <div className="flex-1">
                      <h2 className="text-lg font-bold text-white mb-1">
                        Recommendation: Run{" "}
                        <span style={{ color: VIDEO_COLORS[overallRecommendation.idx] }}>
                          {overallRecommendation.winner.label}
                        </span>
                      </h2>
                      <p className="text-sm text-muted-foreground mb-3">
                        This video scores highest on our composite virality model (NVS 40%, CTR 25%, Share Prob 20%, Velocity 15%).
                      </p>
                      {overallRecommendation.issues.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">What's holding back the others:</p>
                          {overallRecommendation.issues.map((issue, i) => (
                            <p key={i} className="text-sm text-muted-foreground">• {issue}</p>
                          ))}
                        </div>
                      )}
                      <div className="mt-4">
                        <Link href={`/results/${overallRecommendation.winner.simulationId}?comparisonId=${id}`}>
                          <Button size="sm" className="gap-2">
                            View Full Report <ArrowLeft className="w-3.5 h-3.5 rotate-180" />
                          </Button>
                        </Link>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="grid gap-4 mb-8" style={{ gridTemplateColumns: `repeat(${videos.length}, 1fr)` }}>
              {videos.map((v, i) => {
                const m = allMetrics[i];
                const isWinner = overallRecommendation?.winner === v;
                return (
                  <Card
                    key={v.simulationId}
                    className={`border ${isWinner ? "border-yellow-500/40 bg-yellow-500/5" : "border-white/10 bg-white/5"}`}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <span className={`text-sm font-semibold px-2 py-0.5 rounded border ${VIDEO_COLOR_CLASSES[i]}`}>
                          {v.label}
                        </span>
                        <div className="flex items-center gap-2">
                          {isWinner && <Trophy className="w-4 h-4 text-yellow-400" />}
                          <StatusBadge status={v.status} />
                        </div>
                      </div>
                      {v.url && (
                        <p className="text-xs text-muted-foreground truncate mt-1">{v.url}</p>
                      )}
                      {v.filename && (
                        <p className="text-xs text-muted-foreground truncate mt-1">{v.filename}</p>
                      )}
                    </CardHeader>
                    {m ? (
                      <CardContent className="space-y-3">
                        {[
                          { label: "NeuralViral Score", value: `${m.nvs}`, icon: <Brain className="w-4 h-4" />, color: "text-indigo-400" },
                          { label: "Predicted CTR", value: `${m.ctr.toFixed(1)}%`, icon: <TrendingUp className="w-4 h-4" />, color: "text-emerald-400" },
                          { label: "Share Probability", value: `${(m.shareProb * 100).toFixed(0)}%`, icon: <Share2 className="w-4 h-4" />, color: "text-rose-400" },
                          { label: "Virality Velocity", value: `${m.velocity.toFixed(2)}x`, icon: <Zap className="w-4 h-4" />, color: "text-yellow-400" },
                          { label: "Sentiment", value: `${(m.sentiment * 100).toFixed(0)}%`, icon: <MessageSquare className="w-4 h-4" />, color: "text-purple-400" },
                        ].map((metric) => (
                          <div key={metric.label} className="flex items-center justify-between">
                            <div className={`flex items-center gap-1.5 text-xs text-muted-foreground ${metric.color}`}>
                              {metric.icon}
                              <span className="text-muted-foreground">{metric.label}</span>
                            </div>
                            <span className="text-sm font-bold text-white">{metric.value}</span>
                          </div>
                        ))}
                        {v.status === "completed" && (
                          <div className="pt-2 border-t border-white/10">
                            <Link href={`/results/${v.simulationId}?comparisonId=${id}`}>
                              <Button size="sm" variant="outline" className="w-full border-white/20 text-white text-xs">
                                Full Report
                              </Button>
                            </Link>
                          </div>
                        )}
                      </CardContent>
                    ) : (
                      <CardContent>
                        {v.status === "failed" ? (
                          <p className="text-sm text-red-400">Simulation failed</p>
                        ) : (
                          <div className="space-y-2">
                            <Progress value={v.progress ?? 0} className="h-1.5 bg-white/10 [&>div]:bg-gradient-to-r [&>div]:from-primary [&>div]:to-accent" />
                            <p className="text-xs text-muted-foreground">{v.currentStep ?? "Initializing..."}</p>
                          </div>
                        )}
                      </CardContent>
                    )}
                  </Card>
                );
              })}
            </div>

            {completedVideos.length >= 2 && (
              <Card className="mb-8 border-white/10 bg-white/5">
                <CardHeader>
                  <CardTitle className="text-white flex items-center gap-2">
                    <Brain className="w-5 h-5 text-primary" />
                    Neural Metrics Radar
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ResponsiveContainer width="100%" height={340}>
                    <RadarChart data={radarData}>
                      <PolarGrid stroke="rgba(255,255,255,0.1)" />
                      <PolarAngleAxis
                        dataKey="axis"
                        tick={{ fill: "#94a3b8", fontSize: 12 }}
                      />
                      <RechartsTooltip
                        contentStyle={{ backgroundColor: "#1e293b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8 }}
                        labelStyle={{ color: "#fff" }}
                      />
                      <Legend />
                      {videos.map((v, i) => {
                        const m = allMetrics[i];
                        if (!m) return null;
                        return (
                          <Radar
                            key={v.simulationId}
                            name={v.label}
                            dataKey={`v${i}`}
                            stroke={VIDEO_COLORS[i]}
                            fill={VIDEO_COLORS[i]}
                            fillOpacity={0.15}
                          />
                        );
                      })}
                    </RadarChart>
                  </ResponsiveContainer>
                  <div className="flex items-center justify-center gap-6 mt-4">
                    {videos.map((v, i) => {
                      if (!allMetrics[i]) return null;
                      return (
                        <div key={v.simulationId} className="flex items-center gap-2">
                          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: VIDEO_COLORS[i] }} />
                          <span className="text-sm text-muted-foreground">{v.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            {completedVideos.length >= 2 && (
              <Card className="border-white/10 bg-white/5">
                <CardHeader>
                  <CardTitle className="text-white">Per-Metric Winner Breakdown</CardTitle>
                </CardHeader>
                <CardContent>
                  <MetricRow
                    label="NeuralViral Score"
                    icon={<Brain className="w-4 h-4 text-indigo-400" />}
                    values={videos.map((v, i) => allMetrics[i]?.nvs ?? null)}
                    format={(v) => String(Math.round(v))}
                  />
                  <MetricRow
                    label="Predicted CTR"
                    icon={<TrendingUp className="w-4 h-4 text-emerald-400" />}
                    values={videos.map((v, i) => allMetrics[i]?.ctr ?? null)}
                    format={(v) => `${v.toFixed(1)}%`}
                  />
                  <MetricRow
                    label="Share Probability"
                    icon={<Share2 className="w-4 h-4 text-rose-400" />}
                    values={videos.map((v, i) => allMetrics[i]?.shareProb ?? null)}
                    format={(v) => `${(v * 100).toFixed(0)}%`}
                  />
                  <MetricRow
                    label="Virality Velocity"
                    icon={<Zap className="w-4 h-4 text-yellow-400" />}
                    values={videos.map((v, i) => allMetrics[i]?.velocity ?? null)}
                    format={(v) => `${v.toFixed(2)}x`}
                  />
                  <MetricRow
                    label="Sentiment"
                    icon={<MessageSquare className="w-4 h-4 text-purple-400" />}
                    values={videos.map((v, i) => allMetrics[i]?.sentiment ?? null)}
                    format={(v) => `${(v * 100).toFixed(0)}%`}
                  />
                </CardContent>
              </Card>
            )}
          </>
        )}
      </motion.div>
    </div>
  );
}
