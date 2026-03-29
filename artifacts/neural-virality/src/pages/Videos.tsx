import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Play, Download, X, SkipBack, SkipForward, RotateCcw, Pause, Clock, Film } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { CorticalPulse, SwarmIntelligence, CreatorHook, AgencyPitch, ScoreReveal, MindScience } from "../components/videos";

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

const AESTHETIC_GRADIENTS: Record<string, string> = {
  "cinematic-dark": "from-slate-900 via-indigo-950 to-black",
  "abstract-technical": "from-violet-950 via-slate-900 to-cyan-950",
  "kinetic-creator": "from-pink-950 via-orange-950 to-slate-900",
  "data-forward": "from-slate-900 via-blue-950 to-slate-900",
  "product-demo": "from-emerald-950 via-slate-900 to-teal-950",
  "editorial-scientific": "from-slate-900 via-amber-950 to-slate-900",
};

const AESTHETIC_ACCENT: Record<string, string> = {
  "cinematic-dark": "#6366f1",
  "abstract-technical": "#8b5cf6",
  "kinetic-creator": "#f43f5e",
  "data-forward": "#3b82f6",
  "product-demo": "#10b981",
  "editorial-scientific": "#f59e0b",
};

const AESTHETIC_LABELS: Record<string, string> = {
  "cinematic-dark": "Cinematic Dark",
  "abstract-technical": "Abstract Technical",
  "kinetic-creator": "Kinetic Creator",
  "data-forward": "Data Forward",
  "product-demo": "Product Demo",
  "editorial-scientific": "Editorial Scientific",
};

function VideoCardThumbnail({ video }: { video: MarketingVideo }) {
  if (video.aesthetic === "cinematic-dark") return <div className="w-full h-full pointer-events-none text-[8px] md:text-xs"><CorticalPulse /></div>;
  if (video.aesthetic === "abstract-technical") return <div className="w-full h-full pointer-events-none text-[8px] md:text-xs"><SwarmIntelligence /></div>;
  if (video.aesthetic === "kinetic-creator") return <div className="w-full h-full pointer-events-none text-[8px] md:text-xs"><CreatorHook /></div>;
  if (video.aesthetic === "data-forward") return <div className="w-full h-full pointer-events-none text-[8px] md:text-xs"><AgencyPitch /></div>;
  if (video.aesthetic === "product-demo") return <div className="w-full h-full pointer-events-none text-[8px] md:text-xs"><ScoreReveal /></div>;
  if (video.aesthetic === "editorial-scientific") return <div className="w-full h-full pointer-events-none text-[8px] md:text-xs"><MindScience /></div>;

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

  const handleDownload = () => {
    if (!video.videoUrl) return;
    const a = document.createElement("a");
    a.href = `/api/storage${video.videoUrl}`;
    a.download = `${video.title.toLowerCase().replace(/\s+/g, "-")}.mp4`;
    a.click();
  };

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
          {video.videoUrl ? (
            <video
              ref={videoRef}
              className="w-full h-full object-contain"
              src={`/api/storage${video.videoUrl}`}
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={handleLoadedMetadata}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              playsInline
            />
          ) : (
            <div className={`w-full h-full bg-gradient-to-br ${gradient} flex flex-col items-center justify-center gap-4`}>
              <motion.div
                className="w-24 h-24 rounded-full flex items-center justify-center border-2 border-white/20"
                style={{ background: `${accent}20` }}
                animate={{ scale: [1, 1.05, 1], opacity: [0.6, 1, 0.6] }}
                transition={{ duration: 2, repeat: Infinity }}
              >
                <Film className="w-10 h-10 text-white/40" />
              </motion.div>
              <div className="text-center">
                <p className="text-white/60 text-sm font-medium">Video not yet rendered</p>
                <p className="text-white/40 text-xs mt-1">Use the render API to generate this video</p>
              </div>
            </div>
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

            <button
              onClick={handleDownload}
              disabled={!video.videoUrl}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-white/60 hover:text-white hover:bg-white/10 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
              title="Download MP4"
            >
              <Download className="w-4 h-4" />
              Download
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

function VideoCard({ video, onClick }: { video: MarketingVideo; onClick: () => void }) {
  const accent = AESTHETIC_ACCENT[video.aesthetic] ?? "#6366f1";
  const isRendered = Boolean(video.videoUrl);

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

export default function Videos() {
  const [selectedVideo, setSelectedVideo] = useState<MarketingVideo | null>(null);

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
              NeuralVirality in Motion
            </h1>
            <p className="text-muted-foreground text-lg max-w-2xl">
              Six cinematic marketing compositions showcasing how NeuralVirality predicts viral potential before you publish.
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
                <VideoCard video={video} onClick={() => setSelectedVideo(video)} />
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

      <AnimatePresence>
        {selectedVideo && (
          <VideoPlayerModal
            video={selectedVideo}
            onClose={() => setSelectedVideo(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
