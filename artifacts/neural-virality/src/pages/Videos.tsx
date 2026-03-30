import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Play, X, SkipBack, SkipForward, RotateCcw, Pause, Clock, Film } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { CorticalPulse, SwarmIntelligence, CreatorHook, AgencyPitch, ScoreReveal, MindScience } from "../components/videos";
import { VideoActionButtons } from "../components/VideoActionButtons";
import PageMeta from "@/components/PageMeta";
import JsonLd from "@/components/JsonLd";

interface MarketingVideo {
  id: string;
  title: string;
  description: string | null;
  aesthetic: string;
  category: string | null;
  videoUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number;
  renderedAt: string | null;
}

const AESTHETIC_GRADIENTS: Record<string, string> = {
  "neuroscience": "from-slate-900 via-indigo-950 to-black",
  "data-viz": "from-violet-950 via-slate-900 to-cyan-950",
  "creator": "from-pink-950 via-orange-950 to-slate-900",
  "corporate": "from-slate-900 via-blue-950 to-slate-900",
  "motion-graphic": "from-emerald-950 via-slate-900 to-teal-950",
  "explainer": "from-slate-900 via-amber-950 to-slate-900",
  "promo-score": "from-slate-950 via-cyan-950 to-black",
  "promo-swarm": "from-black via-violet-950 to-slate-950",
  "promo-creator": "from-slate-950 via-indigo-950 to-cyan-950",
};

const AESTHETIC_ACCENT: Record<string, string> = {
  "neuroscience": "#6366f1",
  "data-viz": "#8b5cf6",
  "creator": "#f43f5e",
  "corporate": "#3b82f6",
  "motion-graphic": "#10b981",
  "explainer": "#f59e0b",
  "promo-score": "#00d4ff",
  "promo-swarm": "#a855f7",
  "promo-creator": "#06b6d4",
};

const AESTHETIC_LABELS: Record<string, string> = {
  "neuroscience": "Neuroscience",
  "data-viz": "Data Viz",
  "creator": "Creator",
  "corporate": "Corporate",
  "motion-graphic": "Motion Graphic",
  "explainer": "Explainer",
  "promo-score": "Score Reveal",
  "promo-swarm": "AI Swarm",
  "promo-creator": "Creator Story",
};

const AESTHETIC_COMPONENTS: Record<string, React.ComponentType> = {
  "neuroscience": CorticalPulse,
  "data-viz": SwarmIntelligence,
  "creator": CreatorHook,
  "corporate": AgencyPitch,
  "motion-graphic": ScoreReveal,
  "explainer": MindScience,
};

const videosPageSchema = {
  "@context": "https://schema.org",
  "@type": "WebPage",
  name: "Marketing Videos — NeuralViral",
  description:
    "Watch six cinematic AI-generated marketing videos showcasing how NeuralViral predicts viral potential. Each video explores a different aesthetic: neuroscience, data visualization, creator, corporate, motion graphic, and explainer.",
  url: "https://neuralviral.replit.app/videos",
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

function VideoPlayerModal({
  video,
  onClose,
}: {
  video: MarketingVideo;
  onClose: () => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.durationSeconds);
  const [isDragging, setIsDragging] = useState(false);
  const progressRef = React.useRef<HTMLDivElement>(null);
  const accent = AESTHETIC_ACCENT[video.aesthetic] ?? "#6366f1";
  const gradient = AESTHETIC_GRADIENTS[video.aesthetic] ?? "from-slate-900 to-black";

  React.useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === " ") {
        e.preventDefault();
        togglePlayPause();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const togglePlayPause = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
    } else {
      videoRef.current.play();
    }
  };

  const handleTimeUpdate = () => {
    if (videoRef.current && !isDragging) {
      setCurrentTime(videoRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration || video.durationSeconds);
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!progressRef.current || !videoRef.current) return;
    const rect = progressRef.current.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    videoRef.current.currentTime = pct * duration;
    setCurrentTime(pct * duration);
  };

  const skip = (delta: number) => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = Math.max(0, Math.min(duration, videoRef.current.currentTime + delta));
    setCurrentTime(videoRef.current.currentTime);
  };

  const replay = () => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = 0;
    videoRef.current.play();
    setIsPlaying(true);
  };

  const videoSrc = video.videoUrl
    ? /^https?:\/\//i.test(video.videoUrl)
      ? video.videoUrl
      : `/api/storage${video.videoUrl}`
    : null;
  const videoCaption = video.description ?? video.title;

  const progress = duration > 0 ? currentTime / duration : 0;

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/90 backdrop-blur-xl" />

      <motion.div
        className="relative w-full max-w-4xl rounded-2xl overflow-hidden shadow-2xl border border-white/10"
        initial={{ scale: 0.92, y: 24 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.92, y: 24 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative aspect-video bg-black">
          {videoSrc ? (
            <video
              ref={videoRef}
              className="w-full h-full object-contain"
              src={videoSrc}
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={handleLoadedMetadata}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              playsInline
            />
          ) : (
            <AestheticAnimation aesthetic={video.aesthetic} className="w-full h-full" />
          )}
        </div>

        <div className="bg-[#0a0a0f] p-5">
          <div className="flex items-start justify-between mb-4">
            <div>
              <h2 className="text-xl font-bold text-white">{video.title}</h2>
              <div className="flex items-center gap-3 mt-1">
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
                  style={{ background: `${accent}20`, color: accent }}
                >
                  {AESTHETIC_LABELS[video.aesthetic] ?? video.aesthetic}
                </span>
                <span className="text-white/40 text-xs flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {formatDuration(video.durationSeconds)}
                </span>
              </div>
            </div>
            <button
              onClick={onClose}
              className="text-white/40 hover:text-white transition-colors p-1.5 rounded-lg hover:bg-white/10"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {video.description && (
            <p className="text-white/50 text-sm mb-4 leading-relaxed">{video.description}</p>
          )}

          <div
            ref={progressRef}
            className="relative h-1.5 bg-white/10 rounded-full mb-4 cursor-pointer group"
            onClick={handleSeek}
          >
            <motion.div
              className="absolute left-0 top-0 h-full rounded-full"
              style={{ background: accent, width: `${progress * 100}%` }}
              transition={{ duration: 0.1 }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white shadow-lg opacity-0 group-hover:opacity-100 transition-opacity"
              style={{ left: `${progress * 100}%`, transform: `translateX(-50%) translateY(-50%)` }}
            />
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <button
                onClick={replay}
                className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-all"
                title="Replay"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                onClick={() => skip(-10)}
                className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-all"
                title="Rewind 10s"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                onClick={togglePlayPause}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white transition-all"
                style={{ background: accent }}
                title={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <button
                onClick={() => skip(10)}
                className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-all"
                title="Forward 10s"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <span className="text-xs text-white/40 ml-2 tabular-nums">
                {formatDuration(Math.floor(currentTime))} / {formatDuration(Math.floor(duration))}
              </span>
            </div>
          </div>

          {videoSrc && (
            <div className="mt-4 pt-4 border-t border-white/10">
              <VideoActionButtons
                videoUrl={videoSrc}
                caption={videoCaption}
                filename={`${video.title.toLowerCase().replace(/\s+/g, "-")}.mp4`}
                size="md"
              />
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

function VideoCard({ video, onClick }: { video: MarketingVideo; onClick: () => void }) {
  const accent = AESTHETIC_ACCENT[video.aesthetic] ?? "#6366f1";
  const isRendered = Boolean(video.videoUrl);
  const isPromo = video.category === "promo";

  return (
    <motion.button
      onClick={onClick}
      className="group relative w-full bg-white/5 border border-white/10 rounded-xl overflow-hidden text-left transition-all hover:border-white/20 hover:bg-white/8"
      whileHover={{ y: -2 }}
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
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all">
          <motion.div
            className="w-14 h-14 rounded-full bg-white/10 backdrop-blur-sm border border-white/20 flex items-center justify-center"
            initial={{ scale: 0.8 }}
            whileHover={{ scale: 1 }}
          >
            <Play className="w-6 h-6 text-white ml-0.5" />
          </motion.div>
        </div>

        <div className="absolute top-2 left-2">
          {isPromo && (
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-gradient-to-r from-cyan-500 to-purple-500 text-white shadow-lg">
              Promo
            </span>
          )}
        </div>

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
          {isPromo && (
            <span className="shrink-0 text-xs font-bold px-2 py-0.5 rounded-full bg-gradient-to-r from-cyan-500/20 to-purple-500/20 border border-cyan-500/30 text-cyan-400">
              Promo
            </span>
          )}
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

type FilterTab = "all" | "promo" | "general";

export default function Videos() {
  const [selectedVideo, setSelectedVideo] = useState<MarketingVideo | null>(null);
  const [activeFilter, setActiveFilter] = useState<FilterTab>("all");

  const { data, isLoading, isError } = useQuery({
    queryKey: ["marketing-videos"],
    queryFn: async () => {
      const res = await fetch(`${import.meta.env.BASE_URL}api/videos`);
      if (!res.ok) throw new Error("Failed to load videos");
      return res.json() as Promise<{ videos: MarketingVideo[] }>;
    },
  });

  const videos = data?.videos ?? [];
  const hasPromo = videos.some((v) => v.category === "promo");

  const filteredVideos = videos.filter((v) => {
    if (activeFilter === "promo") return v.category === "promo";
    if (activeFilter === "general") return v.category !== "promo";
    return true;
  });

  const filterTabs: Array<{ id: FilterTab; label: string; count: number }> = [
    { id: "all", label: "All Videos", count: videos.length },
    { id: "promo", label: "Promotional", count: videos.filter((v) => v.category === "promo").length },
    { id: "general", label: "Showcase", count: videos.filter((v) => v.category !== "promo").length },
  ];

  return (
    <>
      <PageMeta
        title="Marketing Videos"
        description="Watch cinematic AI-generated marketing videos showcasing how NeuralViral predicts viral potential before you publish. Includes 3 Veo 3-generated promotional ads."
        canonicalPath="/videos"
      />
      <JsonLd data={videosPageSchema} />

      <div className="flex-1 w-full min-h-screen relative overflow-hidden">
        <div className="absolute inset-0 z-0">
          <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808008_1px,transparent_1px),linear-gradient(to_bottom,#80808008_1px,transparent_1px)] bg-[size:40px_40px]" />
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-primary/5 rounded-full blur-3xl" />
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-24">
          <div className="mb-10">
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
                Cinematic marketing compositions and Veo 3-generated promotional ads showcasing how NeuralViral predicts viral potential before you publish.
              </p>
            </motion.div>
          </div>

          {hasPromo && (
            <motion.div
              className="flex items-center gap-2 mb-8"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.1 }}
            >
              {filterTabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveFilter(tab.id)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium transition-all ${
                    activeFilter === tab.id
                      ? tab.id === "promo"
                        ? "bg-gradient-to-r from-cyan-500 to-purple-500 text-white shadow-lg shadow-cyan-500/20"
                        : "bg-white/15 text-white border border-white/20"
                      : "text-white/50 hover:text-white/80 hover:bg-white/5 border border-transparent"
                  }`}
                >
                  {tab.label}
                  {tab.count > 0 && (
                    <span className={`text-xs px-1.5 py-0.5 rounded-full ${
                      activeFilter === tab.id ? "bg-white/20" : "bg-white/10"
                    }`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              ))}
            </motion.div>
          )}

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
              key={activeFilter}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
              initial="hidden"
              animate="visible"
              variants={{
                hidden: {},
                visible: { transition: { staggerChildren: 0.08 } },
              }}
            >
              {filteredVideos.map((video) => (
                <motion.div
                  key={video.id}
                  variants={{
                    hidden: { opacity: 0, y: 20 },
                    visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
                  }}
                >
                  <VideoCard video={video} onClick={() => setSelectedVideo(video)} />
                </motion.div>
              ))}
            </motion.div>
          )}

          {!isLoading && filteredVideos.length === 0 && videos.length > 0 && (
            <div className="text-center py-24">
              <Film className="w-12 h-12 text-white/20 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-white/60">No videos in this category</h3>
              <p className="text-white/40 text-sm mt-2">Try a different filter above.</p>
            </div>
          )}

          {!isLoading && videos.length === 0 && (
            <div className="text-center py-24">
              <Film className="w-12 h-12 text-white/20 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-white/60">No videos yet</h3>
              <p className="text-white/40 text-sm mt-2">Use the render API to generate the marketing videos.</p>
            </div>
          )}
        </div>

        <AnimatePresence>
          {selectedVideo && (
            <VideoPlayerModal
              video={selectedVideo}
              onClose={() => setSelectedVideo(null)}
            />
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
