import React from "react";
import { Link } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { useListSimulations, useGetUsage } from "@/hooks/use-api-facade";
import { format } from "date-fns";
import { Plus, Activity, Clock, AlertTriangle, ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import PageMeta from "@/components/PageMeta";
import JsonLd from "@/components/JsonLd";

const webPageSchema = {
  "@context": "https://schema.org",
  "@type": "WebPage",
  name: "Dashboard — NeuralViral",
  description: "Manage your NeuralViral content simulations, track AI virality predictions, and monitor your monthly simulation usage.",
  url: "https://neuralviral.replit.app/dashboard",
};

export default function Dashboard() {
  const { isAuthenticated, login } = useAuth();
  const { data: usageData, isLoading: usageLoading } = useGetUsage();
  const { data: simsData, isLoading: simsLoading } = useListSimulations();

  if (!isAuthenticated) {
    return (
      <>
        <PageMeta
          title="Dashboard"
          description="Sign in to manage your NeuralViral AI simulations and track virality predictions."
          canonicalPath="/dashboard"
          noindex
        />
        <JsonLd data={webPageSchema} />
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center p-8">
            <AlertTriangle className="w-12 h-12 text-yellow-500 mx-auto mb-4" />
            <h2 className="text-2xl font-bold mb-2">Authentication Required</h2>
            <p className="text-muted-foreground mb-6">Please log in to view your dashboard.</p>
            <Button onClick={login}>Sign In</Button>
          </div>
        </div>
      </>
    );
  }

  const simulations = simsData?.simulations || [];
  const used = usageData?.used ?? 0;
  const limit = usageData?.limit ?? null;
  const isUnlimited = limit === null;
  const usagePercent = isUnlimited ? 0 : Math.min(100, (used / Math.max(1, limit!)) * 100);
  const isFree = usageData?.tier === "free";

  return (
    <>
      <PageMeta
        title="Dashboard"
        description="Manage your NeuralViral AI simulations, track virality predictions, and monitor your monthly usage. View all your content analysis results in one place."
        canonicalPath="/dashboard"
        noindex
      />
      <JsonLd data={webPageSchema} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 w-full space-y-8">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-display font-bold text-white">Dashboard</h1>
            <p className="text-muted-foreground mt-1">Manage your content simulations and usage.</p>
          </div>
          <Link href="/simulate">
            <Button size="lg" className="rounded-xl shadow-lg shadow-primary/20 hover:shadow-primary/40 transition-shadow">
              <Plus className="w-5 h-5 mr-2" /> New Simulation
            </Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="col-span-1 lg:col-span-1 border-white/10 bg-white/5 backdrop-blur-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Activity className="w-5 h-5 text-primary" />
                Usage Overview
              </CardTitle>
              <CardDescription>Simulations used this month</CardDescription>
            </CardHeader>
            <CardContent>
              {usageLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-2 w-full" />
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex justify-between items-end">
                    <span className="text-3xl font-bold text-white">
                      {used}
                      <span className="text-base text-muted-foreground font-normal">
                        {isUnlimited ? " / Unlimited" : ` / ${limit}`}
                      </span>
                    </span>
                    <Badge
                      variant={isFree ? "secondary" : "default"}
                      className="uppercase text-[10px] tracking-wider font-bold"
                    >
                      {usageData?.tier} Plan
                    </Badge>
                  </div>
                  {!isUnlimited && <Progress value={usagePercent} className="h-2" />}

                  {isFree && !isUnlimited && used >= limit! && (
                    <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg mt-4 flex items-start gap-3 text-sm">
                      <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
                      <div>
                        <span className="text-white font-medium block">Limit Reached</span>
                        <span className="text-muted-foreground">Upgrade to Pro to run unlimited simulations.</span>
                        <Link href="/pricing" className="text-primary font-medium block mt-1 hover:underline">
                          Upgrade Now &rarr;
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="col-span-1 lg:col-span-2 border-white/10 bg-white/5 backdrop-blur-sm">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div className="space-y-1">
                <CardTitle className="text-lg">Recent Simulations</CardTitle>
                <CardDescription>Your historical prediction results</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {simsLoading ? (
                <div className="space-y-4 mt-4">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-16 w-full rounded-xl" />
                  ))}
                </div>
              ) : simulations.length === 0 ? (
                <div className="text-center py-10">
                  <div className="bg-white/5 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Sparkles className="w-8 h-8 text-muted-foreground" />
                  </div>
                  <h3 className="text-white font-medium mb-1">No simulations yet</h3>
                  <p className="text-muted-foreground text-sm max-w-sm mx-auto mb-6">
                    Upload an image, video, or paste a URL to predict its viral potential.
                  </p>
                  <Link href="/simulate">
                    <Button variant="outline" className="border-white/10 hover:bg-white/10">
                      Run your first simulation
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="space-y-3 mt-2">
                  {simulations.map((sim) => (
                    <Link key={sim.id} href={`/results/${sim.id}`} className="block group">
                      <div className="flex items-center justify-between p-4 rounded-xl border border-white/5 bg-black/20 hover:bg-white/5 hover:border-primary/30 transition-all">
                        <div className="flex items-center gap-4">
                          <div
                            className={`p-2 rounded-lg ${
                              sim.status === "completed"
                                ? "bg-primary/10 text-primary"
                                : sim.status === "failed"
                                ? "bg-destructive/10 text-destructive"
                                : "bg-accent/10 text-accent animate-pulse"
                            }`}
                          >
                            {sim.status === "completed" ? (
                              <CheckCircle2 className="w-5 h-5" />
                            ) : sim.status === "failed" ? (
                              <AlertTriangle className="w-5 h-5" />
                            ) : (
                              <Activity className="w-5 h-5" />
                            )}
                          </div>
                          <div>
                            <p className="text-white font-medium text-sm sm:text-base line-clamp-1">
                              {sim.filename || sim.url || "Unknown Content"}
                            </p>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                              <Clock className="w-3 h-3" />
                              {format(new Date(sim.createdAt), "MMM d, h:mm a")}
                              <span className="hidden sm:inline">&bull; {sim.contentType}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-4">
                          {sim.status === "completed" && sim.result?.neuralViralityScore && (
                            <div className="text-right hidden sm:block">
                              <span className="text-2xl font-bold text-white block leading-none">
                                {Math.round(sim.result.neuralViralityScore)}
                              </span>
                              <span className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wider">
                                Score
                              </span>
                            </div>
                          )}
                          <ArrowRight className="w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors group-hover:translate-x-1" />
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
