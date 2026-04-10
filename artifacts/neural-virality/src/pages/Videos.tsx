import React, { useState } from "react";
import { motion } from "framer-motion";
import { Play, Film, Send, Check, X, Calendar, RefreshCw, Settings } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { CorticalPulse, SwarmIntelligence, CreatorHook, AgencyPitch, ScoreReveal, MindScience } from "../components/videos";
import { VideoModal } from "../components/VideoModal";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";

interface MarketingVideo {
  id: string;
  title: string;
  description: string | null;
  aesthetic: string;
  videoUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number;
  renderedAt: string | null;
}

interface PostizChannel {
  id: string;
  name: string;
  type: string;
  picture?: string;
}

const AESTHETIC_GRADIENTS: Record<string, string> = {
  "neuroscience": "from-slate-900 via-indigo-950 to-black",
  "data-viz": "from-violet-950 via-slate-900 to-cyan-950",
  "creator": "from-pink-950 via-orange-950 to-slate-900",
  "corporate": "from-slate-900 via-blue-950 to-slate-900",
  "motion-graphic": "from-emerald-950 via-slate-900 to-teal-950",
  "explainer": "from-slate-900 via-amber-950 to-slate-900",
};

const AESTHETIC_ACCENT: Record<string, string> = {
  "neuroscience": "#6366f1",
  "data-viz": "#8b5cf6",
  "creator": "#f43f5e",
  "corporate": "#3b82f6",
  "motion-graphic": "#10b981",
  "explainer": "#f59e0b",
};

const AESTHETIC_LABELS: Record<string, string> = {
  "neuroscience": "Neuroscience",
  "data-viz": "Data Viz",
  "creator": "Creator",
  "corporate": "Corporate",
  "motion-graphic": "Motion Graphic",
  "explainer": "Explainer",
};

const AESTHETIC_COMPONENTS: Record<string, React.ComponentType> = {
  "neuroscience": CorticalPulse,
  "data-viz": SwarmIntelligence,
  "creator": CreatorHook,
  "corporate": AgencyPitch,
  "motion-graphic": ScoreReveal,
  "explainer": MindScience,
};

function AestheticAnimation({ aesthetic, className }: { aesthetic: string; className?: string }) {
  const Component = AESTHETIC_COMPONENTS[aesthetic];
  const accent = AESTHETIC_ACCENT[aesthetic] ?? "#6366f1";
  const gradient = AESTHETIC_GRADIENTS[aesthetic] ?? "from-slate-900 to-black";
  if (!Component) {
    return (
      <div className={`${className ?? ""} bg-gradient-to-br ${gradient} flex items-center justify-center`}>
        <motion.div
          className="w-16 h-16 rounded-full border border-white/20 flex items-center justify-center"
          style={{ background: `${accent}20` }}
          animate={{ scale: [1, 1.05, 1], opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 2, repeat: Infinity }}
        >
          <Film className="w-7 h-7" style={{ color: accent, opacity: 0.6 }} />
        </motion.div>
      </div>
    );
  }
  return <div className={className}><Component /></div>;
}

function VideoCardThumbnail({ video }: { video: MarketingVideo }) {
  if (AESTHETIC_COMPONENTS[video.aesthetic]) {
    return <AestheticAnimation aesthetic={video.aesthetic} className="w-full h-full pointer-events-none text-[8px] md:text-xs" />;
  }

  const gradient = AESTHETIC_GRADIENTS[video.aesthetic] ?? "from-slate-900 to-black";
  const accent = AESTHETIC_ACCENT[video.aesthetic] ?? "#6366f1";

  return (
    <div className={`w-full h-full bg-gradient-to-br ${gradient} flex items-center justify-center relative overflow-hidden`}>
      <motion.div
        className="absolute inset-0"
        animate={{ opacity: [0.3, 0.6, 0.3] }}
        transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
        style={{
          background: `radial-gradient(ellipse at 30% 40%, ${accent}30 0%, transparent 60%)`,
        }}
      />
      <motion.div
        className="absolute top-3 right-3 w-16 h-16 rounded-full opacity-20 blur-xl"
        style={{ background: accent }}
        animate={{ scale: [1, 1.3, 1], opacity: [0.2, 0.4, 0.2] }}
        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut", delay: 1 }}
      />
      <motion.div
        className="absolute bottom-3 left-3 w-10 h-10 rounded-full opacity-20 blur-lg"
        style={{ background: accent }}
        animate={{ scale: [1, 1.5, 1], opacity: [0.15, 0.35, 0.15] }}
        transition={{ duration: 5, repeat: Infinity, ease: "easeInOut", delay: 2 }}
      />
      <Film className="w-10 h-10 opacity-20 text-white relative z-10" />
    </div>
  );
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}


function VideoCard({ video, onClick }: { video: MarketingVideo; onClick: () => void }) {
  const accent = AESTHETIC_ACCENT[video.aesthetic] ?? "#6366f1";
  const isRendered = Boolean(video.videoUrl);

  return (
    <motion.button
      onClick={onClick}
      disabled={!isRendered}
      aria-disabled={!isRendered}
      className={`group relative w-full bg-white/5 border border-white/10 rounded-xl overflow-hidden text-left transition-all ${isRendered ? "hover:border-white/20 hover:bg-white/8 cursor-pointer" : "cursor-default disabled:pointer-events-none"}`}
      whileHover={isRendered ? { y: -2 } : {}}
      transition={{ duration: 0.2 }}
    >
      <div className="aspect-video relative overflow-hidden">
        {video.thumbnailUrl ? (
          <img
            src={`/api/storage${video.thumbnailUrl}`}
            alt={video.title}
            className="w-full h-full object-cover"
          />
        ) : (
          <VideoCardThumbnail video={video} />
        )}

        <div className="absolute inset-0 bg-black/20 group-hover:bg-black/10 transition-colors" />
        {isRendered && <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all">
          <motion.div
            className="w-14 h-14 rounded-full bg-white/10 backdrop-blur-sm border border-white/20 flex items-center justify-center"
            initial={{ scale: 0.8 }}
            whileHover={{ scale: 1 }}
          >
            <Play className="w-6 h-6 text-white ml-0.5" />
          </motion.div>
        </div>}

        <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
          <span className="text-xs text-white/70 bg-black/60 backdrop-blur-sm px-2 py-0.5 rounded-full tabular-nums">
            {formatDuration(video.durationSeconds)}
          </span>
          {!isRendered && (
            <span className="text-xs text-white/50 bg-black/60 backdrop-blur-sm px-2 py-0.5 rounded-full">
              Preview
            </span>
          )}
        </div>
      </div>

      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-semibold text-white text-sm group-hover:text-white transition-colors leading-tight">
            {video.title}
          </h3>
        </div>
        <span
          className="inline-block mt-1.5 text-xs px-2 py-0.5 rounded-full font-medium"
          style={{ background: `${accent}15`, color: accent }}
        >
          {AESTHETIC_LABELS[video.aesthetic] ?? video.aesthetic}
        </span>
        {video.description && (
          <p className="text-white/40 text-xs mt-2 leading-relaxed line-clamp-2">{video.description}</p>
        )}
      </div>
    </motion.button>
  );
}

function MarketingVideoPublishModal({
  video,
  onClose,
}: {
  video: MarketingVideo;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [caption, setCaption] = useState(`${video.title} — ${video.description ?? "Watch now"}`);
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [scheduledAt, setScheduledAt] = useState("");
  const [posted, setPosted] = useState(false);

  const { data: postizConn } = useQuery({
    queryKey: ["postiz-connection"],
    queryFn: async () => {
      const res = await fetch(`${BASE}/api/postiz/connection`, { credentials: "include" });
      if (!res.ok) return { connected: false, channels: [] as PostizChannel[] };
      return res.json() as Promise<{ connected: boolean; channels: PostizChannel[] }>;
    },
  });

  const publishMutation = useMutation({
    mutationFn: async (payload: { channelIds: string[]; caption: string; scheduledAt?: string }) => {
      const videoUrl = video.videoUrl
        ? `${window.location.origin}/api/storage${video.videoUrl}`
        : "";
      const res = await fetch(`${BASE}/api/publish/video`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoUrl,
          channelIds: payload.channelIds,
          caption: payload.caption,
          scheduledAt: payload.scheduledAt,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to publish");
      return data;
    },
    onSuccess: (_, vars) => {
      const msg = vars.scheduledAt
        ? `Scheduled for ${new Date(vars.scheduledAt).toLocaleString()}`
        : "Your video has been shared to Postiz.";
      toast({ title: "Success!", description: msg });
      setPosted(true);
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

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-[hsl(var(--card))] border border-white/10 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between p-6 border-b border-white/10">
          <div>
            <h3 className="font-bold text-white text-base">Post to Social</h3>
            <p className="text-xs text-muted-foreground mt-0.5">{video.title}</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {posted ? (
          <div className="p-8 text-center">
            <div className="w-14 h-14 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-4">
              <Check className="w-7 h-7 text-green-400" />
            </div>
            <p className="text-white font-semibold text-lg">Posted!</p>
            <p className="text-muted-foreground text-sm mt-1">Your video link has been sent to Postiz.</p>
            <Button onClick={onClose} className="mt-6">Close</Button>
          </div>
        ) : (
          <div className="p-6 space-y-5">
            <div>
              <Label className="text-white mb-1.5 block">Caption</Label>
              <Textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={3}
                className="bg-white/5 border-white/20 text-white resize-none text-sm"
              />
              <p className="text-xs text-muted-foreground mt-1">The video link will be appended automatically.</p>
            </div>

            <div>
              <Label className="text-white mb-1.5 block">Select Channels</Label>
              {!postizConn?.connected ? (
                <div className="p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-lg text-sm text-yellow-300 flex items-start gap-2">
                  <Settings className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Connect your Postiz account in{" "}
                    <a href="/settings" className="underline hover:text-yellow-200">Settings</a>{" "}
                    to select channels.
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
        )}

        {!posted && (
          <div className="p-6 border-t border-white/10 space-y-3">
            <div className="flex gap-3">
              <Button
                className="flex-1 gap-2"
                disabled={
                  !caption.trim() ||
                  selectedChannels.length === 0 ||
                  !postizConn?.connected ||
                  publishMutation.isPending
                }
                onClick={() => publishMutation.mutate({ channelIds: selectedChannels, caption: caption.trim() })}
              >
                {publishMutation.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Post Now
              </Button>
              <Button
                variant="outline"
                className="flex-1 gap-2 border-purple-400/40 text-purple-300 hover:bg-purple-400/10"
                disabled={
                  !caption.trim() ||
                  selectedChannels.length === 0 ||
                  !scheduledAt ||
                  !postizConn?.connected ||
                  publishMutation.isPending
                }
                onClick={() => publishMutation.mutate({ channelIds: selectedChannels, caption: caption.trim(), scheduledAt })}
              >
                <Calendar className="w-4 h-4" />
                Schedule
              </Button>
            </div>
            <Button variant="ghost" onClick={onClose} className="w-full text-muted-foreground hover:text-white">
              Cancel
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Videos() {
  const [selectedVideo, setSelectedVideo] = useState<MarketingVideo | null>(null);
  const [publishingVideo, setPublishingVideo] = useState<MarketingVideo | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["marketing-videos"],
    queryFn: async () => {
      const res = await fetch(`${import.meta.env.BASE_URL}api/videos`);
      if (!res.ok) throw new Error("Failed to load videos");
      return res.json() as Promise<{ videos: MarketingVideo[] }>;
    },
  });

  const videos = data?.videos ?? [];

  return (
    <div className="flex-1 w-full min-h-screen relative overflow-hidden">
      <div className="absolute inset-0 z-0">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808008_1px,transparent_1px),linear-gradient(to_bottom,#80808008_1px,transparent_1px)] bg-[size:40px_40px]" />
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-primary/5 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-24">
        <div className="mb-12">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-primary text-sm font-medium mb-5">
              <Film className="w-4 h-4" />
              Marketing Videos
            </span>
            <h1 className="text-4xl md:text-5xl font-display font-extrabold tracking-tight text-white mb-4">
              NeuralViral in Motion
            </h1>
            <p className="text-muted-foreground text-lg max-w-2xl">
              Six cinematic marketing compositions showcasing how NeuralViral predicts viral potential before you publish.
            </p>
          </motion.div>
        </div>

        {isLoading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="rounded-xl overflow-hidden bg-white/5 border border-white/10 animate-pulse"
              >
                <div className="aspect-video bg-white/5" />
                <div className="p-4 space-y-2">
                  <div className="h-4 bg-white/5 rounded w-2/3" />
                  <div className="h-3 bg-white/5 rounded w-1/3" />
                </div>
              </div>
            ))}
          </div>
        )}

        {isError && (
          <div className="text-center py-24">
            <p className="text-muted-foreground">Failed to load videos. Please try again.</p>
          </div>
        )}

        {!isLoading && !isError && (
          <motion.div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
            initial="hidden"
            animate="visible"
            variants={{
              hidden: {},
              visible: { transition: { staggerChildren: 0.08 } },
            }}
          >
            {videos.map((video) => (
              <motion.div
                key={video.id}
                variants={{
                  hidden: { opacity: 0, y: 20 },
                  visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
                }}
              >
                <VideoCard video={video} onClick={() => video.videoUrl ? setSelectedVideo(video) : undefined} />
              </motion.div>
            ))}
          </motion.div>
        )}

        {!isLoading && videos.length === 0 && (
          <div className="text-center py-24">
            <Film className="w-12 h-12 text-white/20 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-white/60">No videos yet</h3>
            <p className="text-white/40 text-sm mt-2">Use the render API to generate the marketing videos.</p>
          </div>
        )}
      </div>

      <VideoModal
        isOpen={selectedVideo !== null}
        onClose={() => setSelectedVideo(null)}
        videoUrl={selectedVideo?.videoUrl ? `/api/storage${selectedVideo.videoUrl}` : ""}
        title={selectedVideo?.title}
        subtitle={selectedVideo ? `${AESTHETIC_LABELS[selectedVideo.aesthetic] ?? selectedVideo.aesthetic} · ${formatDuration(selectedVideo.durationSeconds)}` : undefined}
        onPostToSocial={selectedVideo?.videoUrl ? () => {
          setPublishingVideo(selectedVideo);
          setSelectedVideo(null);
        } : undefined}
      />

      {publishingVideo && (
        <MarketingVideoPublishModal
          video={publishingVideo}
          onClose={() => setPublishingVideo(null)}
        />
      )}
    </div>
  );
}
