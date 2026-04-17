import React, { useState } from "react";
import { useAuth } from "@workspace/replit-auth-web";
import {
  CreditCard, User, ArrowRight, ShieldCheck, Share2, Check, X, RefreshCw, Trash2, Sparkles, Award,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

interface PostizChannel {
  id: string;
  name: string;
  type: string;
  picture?: string;
}

interface PostizConnectionStatus {
  connected: boolean;
  channels: PostizChannel[];
  lastValidatedAt?: string;
}

interface CreditPack {
  credits: number;
  amountCents: number;
  label: string;
}

interface CreditsResponse {
  balance: number;
  packs: Record<string, CreditPack>;
}

interface FingerprintResponse {
  fingerprint: {
    sampleCount: number;
    avgNeuralViralityScore: number;
    regionVector: Array<{ name: string; score: number }>;
    updatedAt?: string;
  } | null;
}

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";

async function fetchPostizConnection(): Promise<PostizConnectionStatus> {
  const res = await fetch(`${BASE}/api/postiz/connection`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch connection");
  return res.json();
}

async function savePostizKey(apiKey: string): Promise<PostizConnectionStatus> {
  const res = await fetch(`${BASE}/api/postiz/connection`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Failed to connect");
  return data;
}

async function deletePostizConnection(): Promise<void> {
  const res = await fetch(`${BASE}/api/postiz/connection`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) throw new Error("Failed to disconnect");
}

async function fetchCredits(): Promise<CreditsResponse> {
  const res = await fetch(`${BASE}/api/credits`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch credits");
  return res.json();
}

async function startCreditsCheckout(pack: string): Promise<{ url: string | null }> {
  const res = await fetch(`${BASE}/api/credits/checkout`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pack }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Checkout failed");
  return data;
}

async function fetchFingerprint(): Promise<FingerprintResponse> {
  const res = await fetch(`${BASE}/api/fingerprint`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to fetch fingerprint");
  return res.json();
}

export default function Settings() {
  const { user } = useAuth();
  const [apiKeyInput, setApiKeyInput] = useState("");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: postizData, isLoading: postizLoading } = useQuery({
    queryKey: ["postiz-connection"],
    queryFn: fetchPostizConnection,
    enabled: !!user,
  });

  const { data: credits } = useQuery({
    queryKey: ["credits"],
    queryFn: fetchCredits,
    enabled: !!user,
  });

  const { data: fp } = useQuery({
    queryKey: ["fingerprint"],
    queryFn: fetchFingerprint,
    enabled: !!user,
  });

  const saveKeyMutation = useMutation({
    mutationFn: savePostizKey,
    onSuccess: (data) => {
      queryClient.setQueryData(["postiz-connection"], data);
      setApiKeyInput("");
      toast({
        title: "Postiz connected!",
        description: `Found ${data.channels.length} channel${data.channels.length !== 1 ? "s" : ""}.`,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Connection failed", description: err.message, variant: "destructive" });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: deletePostizConnection,
    onSuccess: () => {
      queryClient.setQueryData(["postiz-connection"], { connected: false, channels: [] });
      toast({ title: "Disconnected", description: "Postiz account removed." });
    },
    onError: () => {
      toast({ title: "Error", description: "Could not disconnect.", variant: "destructive" });
    },
  });

  const buyMutation = useMutation({
    mutationFn: startCreditsCheckout,
    onSuccess: (data) => {
      if (data.url) window.location.href = data.url;
    },
    onError: (err: Error) => {
      toast({ title: "Checkout failed", description: err.message, variant: "destructive" });
    },
  });

  const balance = credits?.balance ?? 0;
  const packs = credits?.packs ?? {};
  const fingerprint = fp?.fingerprint;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 w-full space-y-6">
      <div>
        <h1 className="text-3xl font-display font-bold text-white">Settings</h1>
        <p className="text-muted-foreground mt-1">
          Reviews are free. Improvements (Veo 3 variants + A/B tests) cost credits.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6">
        {/* Account Details */}
        <Card className="border-white/10 bg-white/5 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <User className="w-5 h-5 text-muted-foreground" /> Account
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Name</span>
              <span className="text-white">
                {user?.firstName ?? user?.email?.split("@")[0] ?? "—"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Email</span>
              <span className="text-white">{user?.email ?? "—"}</span>
            </div>
          </CardContent>
        </Card>

        {/* Improvement Credits */}
        <Card className="border-white/10 bg-white/5 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-muted-foreground" /> Improvement Credits
            </CardTitle>
            <CardDescription>
              1 credit per Veo 3 variant. Each Improve action generates 2 variants (2 credits).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="p-4 bg-white/5 border border-white/10 rounded-xl flex items-center justify-between">
              <div>
                <div className="text-sm text-muted-foreground">Current balance</div>
                <div className="text-3xl font-bold text-white">{balance}</div>
              </div>
              <Sparkles className="w-8 h-8 text-purple-400" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {Object.entries(packs).map(([key, pack]) => (
                <div key={key} className="p-4 rounded-xl border border-white/10 bg-white/5 flex flex-col gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{pack.label}</div>
                    <div className="text-xs text-muted-foreground">
                      ${(pack.amountCents / 100).toFixed(0)} · {pack.credits} credits
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => buyMutation.mutate(key)}
                    disabled={buyMutation.isPending}
                    className="bg-purple-600 hover:bg-purple-700 text-white"
                  >
                    Buy <ArrowRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Winning Ads Fingerprint */}
        <Card className="border-white/10 bg-white/5 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="w-5 h-5 text-yellow-400" /> Winning Ads Fingerprint
            </CardTitle>
            <CardDescription>
              Marking a review as a Winner folds its brain-region pattern into your personalised
              fingerprint, which biases scoring on future ads.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {fingerprint && fingerprint.sampleCount > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Badge className="bg-yellow-500/15 text-yellow-300 border-yellow-400/30">
                    {fingerprint.sampleCount} winner{fingerprint.sampleCount !== 1 ? "s" : ""}
                  </Badge>
                  <Badge className="bg-white/5 text-muted-foreground border-white/10">
                    Avg NVS {fingerprint.avgNeuralViralityScore}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {fingerprint.regionVector.map((r) => (
                    <div key={r.name} className="p-2 rounded-lg bg-white/5 border border-white/10">
                      <div className="text-[10px] text-muted-foreground truncate">{r.name}</div>
                      <div className="text-sm font-bold text-white">{Math.round(r.score)}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No winners marked yet. Run a review and click <strong>Mark as Winner</strong> to start
                shaping your fingerprint.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Postiz Connection */}
        <Card className="border-white/10 bg-white/5 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Share2 className="w-5 h-5 text-muted-foreground" /> Postiz (publishing + A/B)
            </CardTitle>
            <CardDescription>
              Connect your Postiz API key to publish generated variants and run A/B tests with real
              analytics.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {postizLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <RefreshCw className="w-4 h-4 animate-spin" /> Loading connection…
              </div>
            ) : postizData?.connected ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Badge className="bg-green-500/15 text-green-300 border-green-400/30 gap-1">
                    <Check className="w-3 h-3" /> Connected
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {postizData.channels.length} channel{postizData.channels.length !== 1 ? "s" : ""}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {postizData.channels.map((c) => (
                    <Badge key={c.id} className="bg-white/5 border-white/10 text-muted-foreground">
                      {c.name} · {c.type}
                    </Badge>
                  ))}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-red-400/40 text-red-400 hover:bg-red-400/10 gap-1.5"
                  onClick={() => disconnectMutation.mutate()}
                  disabled={disconnectMutation.isPending}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Disconnect
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <Input
                  placeholder="Paste your Postiz API key"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  className="bg-black/20 border-white/10 text-white"
                />
                <Button
                  size="sm"
                  onClick={() => saveKeyMutation.mutate(apiKeyInput.trim())}
                  disabled={!apiKeyInput.trim() || saveKeyMutation.isPending}
                  className="bg-purple-600 hover:bg-purple-700 text-white"
                >
                  <ShieldCheck className="w-4 h-4 mr-1.5" /> Connect
                </Button>
              </div>
            )}
          </CardContent>
          <CardFooter className="border-t border-white/5 pt-4 text-xs text-muted-foreground">
            Postiz is required for the A/B Test runner. Reviews and improvements work without it.
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
