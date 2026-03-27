import React from "react";
import { useParams, Link } from "wouter";
import { 
  Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer, Tooltip as RechartsTooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Cell
} from "recharts";
import { ArrowLeft, Brain, Users, Zap, TrendingUp, Sparkles, Copy, MessageSquare, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Gauge } from "@/components/ui/Gauge";
import { useGetSimulation } from "@/hooks/use-api-facade";
import { motion, type Variants } from "framer-motion";

export default function Result() {
  const params = useParams();
  const { data, isLoading, error } = useGetSimulation(params.id || "");

  if (isLoading) {
    return <div className="flex-1 flex items-center justify-center min-h-[50vh]">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
    </div>;
  }

  if (error || !data || !data.result) {
    return <div className="flex-1 flex flex-col items-center justify-center p-8 text-center min-h-[50vh]">
      <h2 className="text-2xl font-bold mb-4 text-white">Result Not Found</h2>
      <p className="text-muted-foreground mb-6">Could not load simulation results. It may have failed or expired.</p>
      <Link href="/dashboard"><Button>Back to Dashboard</Button></Link>
    </div>;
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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
      <div className="mb-8 flex items-center justify-between">
        <Link href="/dashboard" className="text-muted-foreground hover:text-white flex items-center text-sm font-medium transition-colors">
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
        </Link>
        <Badge variant="outline" className="border-white/20 bg-white/5 text-white capitalize">
          {data.contentType} &bull; {new Date(data.createdAt).toLocaleDateString()}
        </Badge>
      </div>

      <motion.div variants={containerVariants} initial="hidden" animate="visible" className="space-y-6">
        
        {/* Top Row: Score & Key Metrics */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <motion.div variants={itemVariants} className="col-span-1">
            <Card className="h-full border-white/10 bg-white/5 backdrop-blur-sm overflow-hidden relative">
              {isHighViral && <div className="absolute top-0 right-0 w-full h-full bg-gradient-to-br from-primary/10 via-transparent to-accent/10 opacity-50 pointer-events-none" />}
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
                <ShareIcon className="w-6 h-6 text-green-400 mb-4" />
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

        {/* Middle Row: Radar & Swarm */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <motion.div variants={itemVariants}>
            <Card className="h-full border-white/10 bg-white/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Brain className="w-5 h-5 text-primary" />
                  Brain Region Activation
                </CardTitle>
                <CardDescription>TRIBE v2 Neural Pattern Encodings</CardDescription>
              </CardHeader>
              <CardContent className="h-[300px]">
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
                      contentStyle={{ backgroundColor: 'hsl(var(--card))', borderColor: 'rgba(255,255,255,0.1)', borderRadius: '8px' }}
                      itemStyle={{ color: 'white' }}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </motion.div>

          <motion.div variants={itemVariants}>
            <Card className="h-full border-white/10 bg-white/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-accent" />
                  MiroFish Swarm Reactions
                </CardTitle>
                <CardDescription>Simulated organic audience engagement</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                {res.swarmPersonas.map((p, i) => (
                  <div key={i} className="bg-black/30 border border-white/5 p-4 rounded-xl">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <h4 className="font-bold text-white text-sm">
                          {p.name} <span className="text-muted-foreground font-normal">({p.age})</span>
                        </h4>
                        <p className="text-xs text-accent mt-0.5">{p.archetype}</p>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-bold text-white">{(p.shareProb * 100).toFixed(0)}%</span>
                        <span className="text-[10px] text-muted-foreground block">Share Prob</span>
                      </div>
                    </div>
                    <p className="text-sm text-gray-300 italic">"{p.reaction}"</p>
                    <Progress value={p.shareProb * 100} className="h-1 mt-3 bg-white/10 [&>div]:bg-accent" />
                  </div>
                ))}
              </CardContent>
            </Card>
          </motion.div>
        </div>

        {/* Bottom Row: AutoResearch Variants */}
        <motion.div variants={itemVariants}>
          <Card className="border-white/10 bg-white/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-yellow-400" />
                AutoResearch Optimizations
              </CardTitle>
              <CardDescription>AI-generated content variants to maximize virality</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {res.contentVariants.map((variant, i) => (
                  <div key={i} className="relative bg-gradient-to-b from-white/5 to-transparent border border-white/10 p-6 rounded-xl group hover:border-yellow-400/50 transition-all">
                    <div className="absolute top-4 right-4 bg-yellow-400/10 text-yellow-400 text-xs font-bold px-2 py-1 rounded">
                      Expected: {variant.score.toFixed(0)}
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

// Custom icon since lucide doesn't have a direct Share2 that looks solid
function ShareIcon(props: any) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}
