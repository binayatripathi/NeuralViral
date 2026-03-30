import React, { useState } from "react";
import { useAuth } from "@workspace/replit-auth-web";
import PageMeta from "@/components/PageMeta";
import JsonLd from "@/components/JsonLd";
import { CreditCard, User, LogOut, ArrowRight, ShieldCheck, Share2, Check, X, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useGetUserSubscription, useCreatePortalSession } from "@/hooks/use-api-facade";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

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

export default function Settings() {
  const { user, logout } = useAuth();
  const { data: subData, isLoading: subLoading } = useGetUserSubscription();
  const portalMutation = useCreatePortalSession();
  const [portalLoading, setPortalLoading] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: postizData, isLoading: postizLoading } = useQuery({
    queryKey: ["postiz-connection"],
    queryFn: fetchPostizConnection,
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

  const handlePortal = async () => {
    setPortalLoading(true);
    try {
      const res = await portalMutation.mutateAsync(undefined);
      if (res.url) window.location.href = res.url;
    } catch (e) {
      console.error(e);
      setPortalLoading(false);
    }
  };

  const hasPro = subData?.subscription?.status === "active";

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 w-full space-y-6">
      <PageMeta
        title="Account Settings"
        description="Manage your NeuralViral account, billing, subscription plan, and social publishing connections."
        canonicalPath="/settings"
        noindex
      />
      <JsonLd data={{
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: "Account Settings — NeuralViral",
        description: "Manage your NeuralViral account details, subscription plan, billing, and social publishing channel connections.",
        url: "https://neuralviral.replit.app/settings",
      }} />
      <div>
        <h1 className="text-3xl font-display font-bold text-white">Settings</h1>
        <p className="text-muted-foreground mt-1">Manage your account and billing.</p>
      </div>

      <div className="grid grid-cols-1 gap-6">
        {/* Account Details */}
        <Card className="border-white/10 bg-white/5 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <User className="w-5 h-5 text-muted-foreground" /> Account Details
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-4">
              {user?.profileImageUrl ? (
                <img src={user.profileImageUrl} alt="Avatar" className="w-16 h-16 rounded-full border border-white/20" />
              ) : (
                <div className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center text-xl font-bold">
                  {user?.firstName?.charAt(0) || user?.email?.charAt(0) || "U"}
                </div>
              )}
              <div>
                <p className="text-lg font-medium text-white">{user?.firstName} {user?.lastName}</p>
                <p className="text-muted-foreground">{user?.email}</p>
              </div>
            </div>
          </CardContent>
          <CardFooter className="border-t border-white/5 pt-4">
            <Button variant="destructive" onClick={logout} className="gap-2">
              <LogOut className="w-4 h-4" /> Sign Out
            </Button>
          </CardFooter>
        </Card>

        {/* Postiz Social Publishing */}
        <Card className="border-white/10 bg-white/5 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Share2 className="w-5 h-5 text-blue-400" /> Postiz Social Publishing
            </CardTitle>
            <CardDescription>
              Connect your Postiz account to publish content variants directly from your simulation results and track real engagement.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {postizLoading ? (
              <div className="animate-pulse h-16 bg-white/5 rounded-lg" />
            ) : postizData?.connected ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 p-4 bg-green-500/10 border border-green-500/20 rounded-xl">
                  <Check className="w-5 h-5 text-green-400 shrink-0" />
                  <div className="flex-1">
                    <p className="font-medium text-white">Connected to Postiz</p>
                    {postizData.lastValidatedAt && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Last validated {format(new Date(postizData.lastValidatedAt), "MMM d, yyyy 'at' h:mm a")}
                      </p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-red-400 hover:text-red-300 hover:bg-red-400/10 gap-1.5"
                    onClick={() => disconnectMutation.mutate()}
                    disabled={disconnectMutation.isPending}
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Disconnect
                  </Button>
                </div>

                {postizData.channels.length > 0 && (
                  <div>
                    <p className="text-sm font-medium text-white mb-2">Connected Channels ({postizData.channels.length})</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {postizData.channels.map((ch) => (
                        <div key={ch.id} className="flex items-center gap-2.5 p-3 bg-white/5 border border-white/10 rounded-lg">
                          {ch.picture ? (
                            <img src={ch.picture} alt={ch.name} className="w-8 h-8 rounded-full" />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-xs font-bold text-white">
                              {ch.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-white truncate">{ch.name}</p>
                            <p className="text-xs text-muted-foreground capitalize">{ch.type}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {postizData.channels.length === 0 && (
                  <p className="text-sm text-muted-foreground p-3 bg-white/5 rounded-lg">
                    No channels found on your Postiz account. Add social accounts in Postiz to publish content.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Enter your Postiz API key to enable one-click social publishing from your simulation results.
                  Find your API key in Postiz under Settings → API Keys.
                </p>
                <div className="flex gap-2">
                  <Input
                    type="password"
                    placeholder="postiz_sk_..."
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    className="bg-white/5 border-white/20 text-white placeholder:text-muted-foreground"
                  />
                  <Button
                    onClick={() => saveKeyMutation.mutate(apiKeyInput)}
                    disabled={!apiKeyInput.trim() || saveKeyMutation.isPending}
                    className="shrink-0"
                  >
                    {saveKeyMutation.isPending ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      "Connect"
                    )}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Subscription Plan */}
        <Card className="border-white/10 bg-white/5 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-muted-foreground" /> Subscription Plan
            </CardTitle>
            <CardDescription>Manage your billing and tier</CardDescription>
          </CardHeader>
          <CardContent>
            {subLoading ? (
              <div className="animate-pulse flex space-x-4">
                <div className="flex-1 space-y-4 py-1">
                  <div className="h-4 bg-white/10 rounded w-3/4"></div>
                  <div className="h-4 bg-white/10 rounded w-1/2"></div>
                </div>
              </div>
            ) : hasPro ? (
              <div className="flex items-center justify-between p-4 bg-primary/10 border border-primary/20 rounded-xl">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <ShieldCheck className="w-5 h-5 text-primary" />
                    <span className="font-bold text-white text-lg">Pro Tier Active</span>
                  </div>
                  <p className="text-sm text-primary/80">
                    {typeof subData.subscription?.["current_period_end"] === "number" && (
                      <>Your subscription renews on {format(new Date(subData.subscription["current_period_end"] * 1000), "MMM d, yyyy")}.</>
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-white/5 border border-white/10 rounded-xl">
                <span className="font-bold text-white">Free Tier</span>
                <p className="text-sm text-muted-foreground mt-1 mb-4">
                  You are currently on the free tier with 5 simulations per month.
                </p>
              </div>
            )}
          </CardContent>
          <CardFooter className="border-t border-white/5 pt-4">
            {hasPro ? (
              <Button variant="outline" onClick={handlePortal} disabled={portalLoading} className="border-white/20 text-white">
                {portalLoading ? "Loading Portal..." : "Manage Billing & Invoices"}{" "}
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            ) : (
              <Button onClick={() => (window.location.href = "/pricing")} className="bg-gradient-to-r from-primary to-accent">
                Upgrade to Pro <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            )}
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
