import React, { useState, useEffect } from "react";
import {
  X, Send, Calendar, Check, RefreshCw, Loader2, Video, Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery } from "@tanstack/react-query";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";

interface PostizChannel {
  id: string;
  name: string;
  type: string;
  picture?: string;
}

interface VideoPublishModalProps {
  isOpen: boolean;
  onClose: () => void;
  simulationId: string;
  variantId: string;
  variantLabel: string;
  videoUrl: string;
  onPublished?: (postizPostId: string | null, scheduledAt: string | null, publishedVariantId?: string) => void;
}

async function fetchPostizConnection() {
  const res = await fetch(`${BASE}/api/postiz/connection`, { credentials: "include" });
  if (!res.ok) return { connected: false, channels: [] as PostizChannel[] };
  return res.json() as Promise<{ connected: boolean; channels: PostizChannel[] }>;
}

async function fetchCaption(simulationId: string, variantId: string): Promise<string> {
  const res = await fetch(
    `${BASE}/api/simulations/${simulationId}/generate-variants/${variantId}/caption`,
    { credentials: "include" },
  );
  if (!res.ok) throw new Error("Failed to generate caption");
  const data = await res.json() as { caption: string };
  return data.caption;
}

async function publishVideo(payload: {
  generatedVariantId: string;
  channelIds: string[];
  caption: string;
  scheduledAt?: string;
}) {
  const res = await fetch(`${BASE}/api/publish/video`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Failed to publish video");
  return data as { success: boolean; publishedVariantId: string; postizPostId: string | null; scheduledAt: string | null };
}

export function VideoPublishModal({
  isOpen,
  onClose,
  simulationId,
  variantId,
  variantLabel,
  videoUrl,
  onPublished,
}: VideoPublishModalProps) {
  const { toast } = useToast();
  const [caption, setCaption] = useState("");
  const [captionLoading, setCaptionLoading] = useState(false);
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [scheduledAt, setScheduledAt] = useState("");

  const { data: postizConn } = useQuery({
    queryKey: ["postiz-connection"],
    queryFn: fetchPostizConnection,
    enabled: isOpen,
  });

  // Auto-load AI caption when modal opens
  useEffect(() => {
    if (!isOpen || !variantId || !simulationId) return;
    setCaptionLoading(true);
    setCaption("");
    fetchCaption(simulationId, variantId)
      .then((c) => setCaption(c))
      .catch(() => {
        // Silent fallback — user can type their own
      })
      .finally(() => setCaptionLoading(false));
  }, [isOpen, variantId, simulationId]);

  const publishMutation = useMutation({
    mutationFn: publishVideo,
    onSuccess: (data) => {
      const msg = data.scheduledAt
        ? `Scheduled for ${new Date(data.scheduledAt).toLocaleString()}`
        : "Your video has been sent to Postiz.";
      toast({ title: "Success!", description: msg });
      onPublished?.(data.postizPostId, data.scheduledAt, data.publishedVariantId);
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

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-[hsl(var(--card))] border border-white/10 rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-purple-500/20 flex items-center justify-center">
              <Video className="w-4 h-4 text-purple-400" />
            </div>
            <div>
              <h3 className="font-bold text-white text-base">Post to Social</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{variantLabel}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Video preview */}
          <div className="rounded-xl overflow-hidden border border-white/10 bg-black/40 aspect-video relative">
            <video
              src={videoUrl}
              className="w-full h-full object-cover"
              controls
              playsInline
              preload="metadata"
            />
            <div className="absolute top-2 left-2">
              <Badge className="bg-black/70 text-white border-0 text-xs flex items-center gap-1">
                <Video className="w-2.5 h-2.5" />
                Veo 3 · {variantLabel}
              </Badge>
            </div>
          </div>

          {/* Caption */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <Label className="text-white">Caption</Label>
              <div className="flex items-center gap-1.5">
                {captionLoading && (
                  <span className="text-xs text-purple-400 flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    AI drafting…
                  </span>
                )}
                {!captionLoading && caption && (
                  <span className="text-xs text-muted-foreground">{caption.length}/150</span>
                )}
              </div>
            </div>
            <Textarea
              value={captionLoading ? "" : caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={3}
              placeholder={captionLoading ? "Generating AI caption…" : "Write a caption for your post…"}
              disabled={captionLoading}
              className="bg-white/5 border-white/20 text-white resize-none text-sm"
            />
            <p className="text-xs text-muted-foreground mt-1">
              AI-drafted from your simulation's viral hook and CTA. Edit freely.
            </p>
          </div>

          {/* Channel selection */}
          <div>
            <Label className="text-white mb-1.5 block">Select Channels</Label>
            {!postizConn?.connected ? (
              <div className="p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-lg text-sm text-yellow-300 flex items-start gap-2">
                <Settings className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Connect your Postiz account in{" "}
                  <a href="/settings" className="underline hover:text-yellow-200">Settings</a>{" "}
                  to select channels and publish.
                </span>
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

          {/* Schedule picker */}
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

        {/* Footer actions */}
        <div className="p-6 border-t border-white/10 space-y-3">
          <div className="flex gap-3">
            <Button
              className="flex-1 gap-2 bg-purple-600 hover:bg-purple-700 text-white"
              disabled={
                captionLoading ||
                !caption.trim() ||
                selectedChannels.length === 0 ||
                !postizConn?.connected ||
                publishMutation.isPending
              }
              onClick={() =>
                publishMutation.mutate({
                  generatedVariantId: variantId,
                  channelIds: selectedChannels,
                  caption: caption.trim(),
                })
              }
            >
              {publishMutation.isPending ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              Post Now
            </Button>
            <Button
              variant="outline"
              className="flex-1 gap-2 border-purple-400/40 text-purple-300 hover:bg-purple-400/10"
              disabled={
                captionLoading ||
                !caption.trim() ||
                selectedChannels.length === 0 ||
                !scheduledAt ||
                !postizConn?.connected ||
                publishMutation.isPending
              }
              onClick={() =>
                publishMutation.mutate({
                  generatedVariantId: variantId,
                  channelIds: selectedChannels,
                  caption: caption.trim(),
                  scheduledAt: scheduledAt || undefined,
                })
              }
            >
              <Calendar className="w-4 h-4" />
              Schedule
            </Button>
          </div>
          <Button variant="ghost" onClick={onClose} className="w-full text-muted-foreground hover:text-white">
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}
