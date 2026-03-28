import React, { useState } from "react";
import { useParams, Link } from "wouter";
import {
  Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer, Tooltip as RechartsTooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Cell,
} from "recharts";
import { ArrowLeft, Brain, Users, Zap, TrendingUp, Sparkles, Share2, MessageSquare, Target, Download, Check, RefreshCw, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Gauge } from "@/components/ui/Gauge";
import { useGetSimulationResult, useRunAutoResearchIteration, useGetUserSubscription } from "@/hooks/use-api-facade";
import { useAuth } from "@workspace/replit-auth-web";
import { useToast } from "@/hooks/use-toast";
import { motion, type Variants } from "framer-motion";

const BRAIN_CATEGORY_COLORS: Record<string, string> = {
  visual: "#818cf8",
  auditory: "#34d399",
  emotional: "#fb7185",
  memory: "#fbbf24",
  attention: "#38bdf8",
  reward: "#a78bfa",
  default: "#94a3b8",
};

export default function Result() {
  const params = useParams();
  const shareToken = typeof window !== "undefined"
    ? (new URLSearchParams(window.location.search)).get("token") ?? undefined
    : undefined;
  const { data, isLoading, error } = useGetSimulationResult(params.id || "", shareToken ? { token: shareToken } : undefined);
  const { isAuthenticated } = useAuth();
  const { data: subscriptionData } = useGetUserSubscription();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [localVariants, setLocalVariants] = useState<Array<{ rank: number; description: string; score: number; improvements: string[] }> | null>(null);
  const autoResearchMutation = useRunAutoResearchIteration();

  const subObj = subscriptionData?.subscription as { tier?: string } | null | undefined;
  const isPro = isAuthenticated && subObj?.tier === "pro";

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

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[50vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
      <div className="mb-8 flex items-center justify-between gap-4 flex-wrap">
        <Link href="/dashboard" className="text-muted-foreground hover:text-white flex items-center text-sm font-medium transition-colors">
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
        </Link>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="outline" className="border-white/20 bg-white/5 text-white capitalize">
            {data.contentType} &bull; {new Date(data.createdAt).toLocaleDateString()}
          </Badge>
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

        {/* Top Row: Score & Key Metrics */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <motion.div variants={itemVariants} className="col-span-1">
            <Card className="h-full border-white/10 bg-white/5 backdrop-blur-sm overflow-hidden relative">
              {isHighViral && (
                <div className="absolute top-0 right-0 w-full h-full bg-gradient-to-br from-primary/10 via-transparent to-accent/10 opacity-50 pointer-events-none" />
              )}
              <CardHeader className="text-center pb-2 relative z-10">
                <CardTitle className="text-white">Neural Virality Score</CardTitle>
                <CardDescription>Predicted overall performance</CardDescription>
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
                Cortical Activation Heatmap
              </CardTitle>
              <CardDescription>TRIBE v2 fMRI-encoded brain region activations — color-coded by functional network</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="h-[280px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={brainBarData} layout="vertical" margin={{ left: 8, right: 20, top: 4, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" horizontal={false} />
                      <XAxis type="number" domain={[0, 100]} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="name" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} tickLine={false} axisLine={false} width={80} />
                      <RechartsTooltip
                        contentStyle={{ backgroundColor: "hsl(var(--card))", borderColor: "rgba(255,255,255,0.1)", borderRadius: "8px" }}
                        itemStyle={{ color: "white" }}
                        formatter={(value: number, _name: string, entry: { payload: { fullName: string; category: string } }) => [
                          `${value}/100`,
                          `${entry.payload.fullName} (${entry.payload.category})`,
                        ]}
                      />
                      <Bar dataKey="score" radius={[0, 4, 4, 0]}>
                        {brainBarData.map((entry, index) => (
                          <Cell
                            key={index}
                            fill={BRAIN_CATEGORY_COLORS[entry.category] ?? BRAIN_CATEGORY_COLORS.default}
                            fillOpacity={0.85}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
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
              <div className="mt-4 flex flex-wrap gap-3">
                {Object.entries(BRAIN_CATEGORY_COLORS).filter(([k]) => k !== "default").map(([cat, color]) => (
                  <span key={cat} className="flex items-center gap-1.5 text-xs text-muted-foreground capitalize">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
                    {cat}
                  </span>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Middle Row: Swarm Personas */}
        <motion.div variants={itemVariants}>
          <Card className="border-white/10 bg-white/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="w-5 h-5 text-accent" />
                MiroFish Swarm Reactions
              </CardTitle>
              <CardDescription>Simulated organic audience engagement across {res.swarmPersonas.length} AI personas</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {res.swarmPersonas.map((p, i) => (
                  <div key={i} className="bg-black/30 border border-white/5 p-4 rounded-xl">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <h4 className="font-bold text-white text-sm">
                          {p.name} <span className="text-muted-foreground font-normal">({p.age})</span>
                        </h4>
                        <p className="text-xs text-accent mt-0.5">{p.archetype}</p>
                      </div>
                      <div className="text-right shrink-0 ml-2">
                        <span className="text-xs font-bold text-white">{(p.shareProb * 100).toFixed(0)}%</span>
                        <span className="text-[10px] text-muted-foreground block">Share Prob</span>
                      </div>
                    </div>
                    <p className="text-sm text-gray-300 italic">"{p.reaction}"</p>
                    <Progress value={p.shareProb * 100} className="h-1 mt-3 bg-white/10 [&>div]:bg-accent" />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Bottom Row: AutoResearch Variants */}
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
                {(localVariants ?? res.contentVariants).map((variant, i) => (
                  <div key={i} className="relative bg-gradient-to-b from-white/5 to-transparent border border-white/10 p-6 rounded-xl hover:border-yellow-400/50 transition-all">
                    <div className="absolute top-4 right-4 bg-yellow-400/10 text-yellow-400 text-xs font-bold px-2 py-1 rounded">
                      Score: {variant.score.toFixed(0)}
                    </div>
                    <h4 className="font-bold text-white mb-2 pr-20">{variant.description}</h4>
                    <ul className="space-y-2 mt-4">
                      {variant.improvements.map((imp, j) => (
                        <li key={j} className="flex items-start gap-2 text-sm text-muted-foreground">
                          <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                          <span>{imp}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </motion.div>
    </div>
  );
}
