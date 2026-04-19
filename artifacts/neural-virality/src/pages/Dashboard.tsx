import React, { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Sparkles, Award, Brain, CreditCard, ArrowRight, Search, Image as ImageIcon,
  Video as VideoIcon, Link as LinkIcon, FileText, RefreshCw, ExternalLink,
  CheckCircle2, XCircle, Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import {
  useListSimulations,
  getListSimulationsQueryKey,
} from "@/hooks/use-api-facade";
import { csrfFetch } from "@/lib/csrfFetch";
import type { SimulationListItem } from "@workspace/api-client-react";

const BASE = (import.meta.env.BASE_URL as string)?.replace(/\/$/, "") ?? "";
const PAGE_SIZE = 20;

type FilterKey = "all" | "completed" | "failed" | "winners";

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: "all", label: "All" },
  { key: "completed", label: "Completed" },
  { key: "failed", label: "Failed" },
  { key: "winners", label: "Winners" },
];

function inferPlatform(url: string): string {
  const u = url.toLowerCase();
  if (u.includes("tiktok.com")) return "TikTok";
  if (u.includes("youtube.com") || u.includes("youtu.be")) return "YouTube";
  if (u.includes("instagram.com")) return "Instagram";
  if (u.includes("twitter.com") || u.includes("x.com")) return "X";
  if (u.includes("facebook.com") || u.includes("fb.watch")) return "Facebook";
  if (u.includes("vimeo.com")) return "Vimeo";
  return "Link";
}

function ContentTypeIcon({ contentType }: { contentType: string }) {
  if (contentType === "video") return <VideoIcon className="w-4 h-4" />;
  if (contentType === "image") return <ImageIcon className="w-4 h-4" />;
  if (contentType === "url") return <LinkIcon className="w-4 h-4" />;
  return <FileText className="w-4 h-4" />;
}

function StatusBadge({ status }: { status: string }) {
  if (status === "completed") {
    return (
      <Badge className="bg-green-500/15 text-green-300 border-green-400/30 gap-1">
        <CheckCircle2 className="w-3 h-3" /> Completed
      </Badge>
    );
  }
  if (status === "failed") {
    return (
      <Badge className="bg-red-500/15 text-red-300 border-red-400/30 gap-1">
        <XCircle className="w-3 h-3" /> Failed
      </Badge>
    );
  }
  return (
    <Badge className="bg-blue-500/15 text-blue-300 border-blue-400/30 gap-1">
      <Loader2 className="w-3 h-3 animate-spin" /> Running
    </Badge>
  );
}

function formatDate(d: string): string {
  const date = new Date(d);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: diffDays > 365 ? "numeric" : undefined });
}

function rowLabel(sim: SimulationListItem): string {
  if (sim.filename) return sim.filename;
  if (sim.url) return sim.url;
  return "Untitled review";
}

function rowSource(sim: SimulationListItem): string {
  if (sim.url) return inferPlatform(sim.url);
  if (sim.filename) return "Upload";
  return sim.contentType ?? "—";
}

export default function Dashboard() {
  const { user, isAuthenticated, isLoading, login } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [pageCount, setPageCount] = useState(1);

  // Redirect anonymous users to the upload screen.
  React.useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      setLocation("/simulate");
    }
  }, [isLoading, isAuthenticated, setLocation]);

  const limit = PAGE_SIZE * pageCount;
  const params = useMemo(
    () => ({ limit, offset: 0, status: filter }),
    [limit, filter],
  );

  const { data, isLoading: listLoading, isFetching } = useListSimulations(params, {
    query: { enabled: isAuthenticated, queryKey: getListSimulationsQueryKey(params) },
  });

  const sims: SimulationListItem[] = data?.simulations ?? [];
  const summary = data?.summary;
  const hasMore = Boolean(data?.hasMore);

  const filteredSims = useMemo(() => {
    if (!search.trim()) return sims;
    const q = search.trim().toLowerCase();
    return sims.filter((s) => {
      const f = (s.filename ?? "").toLowerCase();
      const u = (s.url ?? "").toLowerCase();
      return f.includes(q) || u.includes(q);
    });
  }, [sims, search]);

  // Retry uses the dedicated /api/simulations/:id/retry endpoint which
  // reuses the original uploadId server-side and returns a fresh simulation
  // id. We then hand the new id off to the Simulate page via ?retry=<id>
  // so it can stream progress with the same UI as a first-time run.
  const retryMutation = useMutation({
    mutationFn: async (failedSimId: string) => {
      const res = await csrfFetch(`${BASE}/api/simulations/${failedSimId}/retry`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Retry failed (${res.status})`);
      }
      return (await res.json()) as { simulationId?: string };
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: getListSimulationsQueryKey() });
      if (res?.simulationId) {
        // Use a hard navigation so the `?retry=` query string is guaranteed
        // to reach the Simulate page (some router/base configurations drop
        // search strings during SPA navigation).
        window.location.assign(`${BASE}/simulate?retry=${res.simulationId}`);
      }
    },
    onError: (err: Error) => {
      toast({ title: "Retry failed", description: err.message, variant: "destructive" });
    },
  });

  const winnerToggleMutation = useMutation({
    mutationFn: async ({ id, mark }: { id: string; mark: boolean }) => {
      const path = mark ? "mark-winner" : "unmark-winner";
      const res = await fetch(`${BASE}/api/simulations/${id}/${path}`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Failed");
      }
      return res.json();
    },
    onSuccess: (_data, vars) => {
      toast({
        title: vars.mark ? "Marked as winner" : "Removed from winners",
      });
      queryClient.invalidateQueries({ queryKey: getListSimulationsQueryKey() });
      queryClient.invalidateQueries({ queryKey: ["fingerprint"] });
    },
    onError: (err: Error) => {
      toast({ title: "Could not update winner", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center">
        <Brain className="w-12 h-12 text-muted-foreground" />
        <h2 className="text-2xl font-bold text-white">Sign in to see your dashboard</h2>
        <Button onClick={login} className="bg-white text-black hover:bg-gray-200 rounded-full font-semibold px-6">
          Sign In
        </Button>
      </div>
    );
  }

  const totalReviews = summary?.totalReviews ?? 0;
  const winners = summary?.winners ?? 0;
  const avgScore = summary?.avgNeuralViralityScore;
  const credits = summary?.credits ?? 0;
  const isUnlimited = Boolean(
    (summary as { unlimited?: boolean } | undefined)?.unlimited,
  );
  const tier = summary?.tier ?? "free";

  const isEmptyHistory = !listLoading && totalReviews === 0;

  return (
    <div className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header */}
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-display font-bold text-white">
            Welcome back{user?.firstName ? `, ${user.firstName}` : ""}
          </h1>
          <p className="text-muted-foreground mt-1">
            Your reviews, winners, and credits — all in one place.
          </p>
        </div>
        <Link href="/simulate">
          <Button className="h-11 px-5 rounded-xl bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 text-white border-0 gap-2">
            <Sparkles className="w-4 h-4" /> New Review
          </Button>
        </Link>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Reviews run", value: totalReviews.toString(), icon: Brain, accent: "text-blue-300" },
          { label: "Winners marked", value: winners.toString(), icon: Award, accent: "text-yellow-300" },
          {
            label: "Avg neural score",
            value: avgScore != null ? avgScore.toFixed(1) : "—",
            icon: Sparkles,
            accent: "text-purple-300",
          },
          {
            label: `Credits · ${isUnlimited ? "unlimited" : tier}`,
            value: isUnlimited ? "Unlimited" : credits.toString(),
            icon: CreditCard,
            accent: "text-green-300",
          },
        ].map((s) => (
          <Card key={s.label} className="border-white/10 bg-white/5 backdrop-blur-sm p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs uppercase tracking-wide text-muted-foreground">{s.label}</span>
              <s.icon className={cn("w-4 h-4", s.accent)} />
            </div>
            <div className="text-3xl font-bold text-white">{s.value}</div>
          </Card>
        ))}
      </div>

      {/* History */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-xl font-semibold text-white">Review history</h2>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Search filename or URL"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-black/20 border-white/10 text-white"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => { setFilter(f.key); setPageCount(1); }}
              className={cn(
                "px-3 py-1.5 rounded-full text-sm font-medium border transition-all",
                filter === f.key
                  ? "bg-white/10 text-white border-white/20"
                  : "bg-transparent text-muted-foreground border-white/10 hover:text-white hover:border-white/20",
              )}
              data-testid={`filter-${f.key}`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {isEmptyHistory ? (
          <Card className="border-white/10 bg-white/5 backdrop-blur-sm p-10 text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-white/5 flex items-center justify-center">
              <Sparkles className="w-7 h-7 text-primary" />
            </div>
            <h3 className="text-xl font-semibold text-white mb-1">Run your first review</h3>
            <p className="text-muted-foreground mb-6">
              Upload a video or paste a link to get a free neural-virality score.
            </p>
            <Link href="/simulate">
              <Button className="bg-gradient-to-r from-primary to-accent text-white border-0 gap-2">
                Start a review <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>
          </Card>
        ) : listLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : filteredSims.length === 0 ? (
          <Card className="border-white/10 bg-white/5 backdrop-blur-sm p-8 text-center">
            <p className="text-muted-foreground">No reviews match your filters.</p>
          </Card>
        ) : (
          <div className="space-y-2">
            {filteredSims.map((sim, idx) => (
              <motion.div
                key={sim.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: Math.min(idx * 0.02, 0.2) }}
              >
                <Card className="border-white/10 bg-white/5 backdrop-blur-sm p-4 hover:border-white/20 transition-colors">
                  <div className="flex items-center gap-4 flex-wrap sm:flex-nowrap">
                    <div className="w-10 h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-muted-foreground shrink-0">
                      <ContentTypeIcon contentType={sim.contentType} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium text-white truncate" data-testid={`sim-label-${sim.id}`}>
                          {rowLabel(sim)}
                        </p>
                        {sim.isWinner && (
                          <Badge className="bg-yellow-500/15 text-yellow-300 border-yellow-400/30 gap-1">
                            <Award className="w-3 h-3" /> Winner
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1 flex-wrap">
                        <span>{rowSource(sim)}</span>
                        <span>·</span>
                        <span>{formatDate(sim.createdAt)}</span>
                        {sim.neuralViralityScore != null && (
                          <>
                            <span>·</span>
                            <span className="text-white font-medium">
                              NVS {sim.neuralViralityScore}
                            </span>
                          </>
                        )}
                        {sim.status === "failed" && sim.errorMessage && (
                          <>
                            <span>·</span>
                            <span className="text-red-300 truncate max-w-xs">{sim.errorMessage}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={sim.status} />
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <Link href={`/results/${sim.id}`}>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="gap-1.5"
                          data-testid={`open-${sim.id}`}
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Open
                        </Button>
                      </Link>
                      {(sim.status === "failed" || sim.status === "completed") && sim.uploadId && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-white/20 text-white gap-1.5"
                          disabled={retryMutation.isPending}
                          onClick={() => retryMutation.mutate(sim.id)}
                          data-testid={`retry-${sim.id}`}
                        >
                          <RefreshCw className={cn("w-3.5 h-3.5", retryMutation.isPending && "animate-spin")} /> Retry
                        </Button>
                      )}
                      {sim.status === "completed" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className={cn(
                            "gap-1.5 border-white/20",
                            sim.isWinner ? "text-yellow-300" : "text-white",
                          )}
                          disabled={winnerToggleMutation.isPending}
                          onClick={() =>
                            winnerToggleMutation.mutate({ id: sim.id, mark: !sim.isWinner })
                          }
                          data-testid={`winner-toggle-${sim.id}`}
                        >
                          <Award className="w-3.5 h-3.5" />
                          {sim.isWinner ? "Unmark" : "Mark winner"}
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              </motion.div>
            ))}

            {hasMore && (
              <div className="flex justify-center pt-4">
                <Button
                  variant="outline"
                  className="border-white/20 text-white"
                  disabled={isFetching}
                  onClick={() => setPageCount((p) => p + 1)}
                  data-testid="load-more"
                >
                  {isFetching ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Loading…</>
                  ) : (
                    "Load more"
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
