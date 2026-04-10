import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X, Play, Pause, Volume2, VolumeX, Maximize, Minimize, Send,
} from "lucide-react";

export interface VideoModalProps {
  isOpen: boolean;
  onClose: () => void;
  videoUrl: string;
  title?: string;
  subtitle?: string;
  onPostToSocial?: () => void;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function VideoModal({ isOpen, onClose, videoUrl, title, subtitle, onPostToSocial }: VideoModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isDragging, setIsDragging] = useState(false);

  const isOpenRef = useRef(isOpen);
  const isFullscreenRef = useRef(isFullscreen);
  const onCloseRef = useRef(onClose);

  useEffect(() => { isOpenRef.current = isOpen; }, [isOpen]);
  useEffect(() => { isFullscreenRef.current = isFullscreen; }, [isFullscreen]);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetHideTimer = useCallback((playing: boolean) => {
    setControlsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (playing) {
      hideTimer.current = setTimeout(() => setControlsVisible(false), 3000);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      videoRef.current?.pause();
      setIsPlaying(false);
      setCurrentTime(0);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isPlaying) {
      hideTimer.current = setTimeout(() => setControlsVisible(false), 3000);
    } else {
      setControlsVisible(true);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    }
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [isPlaying]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (!isOpenRef.current) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const video = videoRef.current;

      if (e.key === "Escape") {
        if (isFullscreenRef.current) {
          document.exitFullscreen?.();
        }
        onCloseRef.current();
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        if (!video) return;
        if (video.paused) {
          video.play().catch(() => null);
        } else {
          video.pause();
        }
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (!video) return;
        video.currentTime = Math.max(0, video.currentTime - 5);
        setCurrentTime(video.currentTime);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (!video) return;
        const dur = video.duration || 0;
        video.currentTime = Math.min(dur, video.currentTime + 5);
        setCurrentTime(video.currentTime);
        return;
      }
      if (e.key === "m" || e.key === "M") {
        if (!video) return;
        video.muted = !video.muted;
        setIsMuted(video.muted);
        return;
      }
      if (e.key === "f" || e.key === "F") {
        if (!containerRef.current) return;
        if (!document.fullscreenElement) {
          containerRef.current.requestFullscreen?.();
        } else {
          document.exitFullscreen?.();
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => null);
    } else {
      video.pause();
    }
    resetHideTimer(!video.paused);
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
    resetHideTimer(!video.paused);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseFloat(e.target.value);
    const video = videoRef.current;
    if (!video) return;
    video.volume = v;
    setVolume(v);
    const muted = v === 0;
    video.muted = muted;
    setIsMuted(muted);
    resetHideTimer(!video.paused);
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.();
    } else {
      document.exitFullscreen?.();
    }
    const video = videoRef.current;
    resetHideTimer(video ? !video.paused : false);
  };

  const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!progressRef.current || !video) return;
    const dur = video.duration || 0;
    if (dur === 0) return;
    const rect = progressRef.current.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    video.currentTime = pct * dur;
    setCurrentTime(pct * dur);
    resetHideTimer(!video.paused);
  };

  const handleProgressMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    setIsDragging(true);
    handleProgressClick(e);
  };

  const seekFromClientX = (clientX: number) => {
    const video = videoRef.current;
    if (!progressRef.current || !video) return;
    const dur = video.duration || 0;
    if (dur === 0) return;
    const rect = progressRef.current.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    video.currentTime = pct * dur;
    setCurrentTime(pct * dur);
  };

  const handleProgressTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
    if (e.touches[0]) seekFromClientX(e.touches[0].clientX);
  };

  useEffect(() => {
    if (!isDragging) return;
    const handleMouseMove = (e: MouseEvent) => seekFromClientX(e.clientX);
    const handleTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      if (e.touches[0]) seekFromClientX(e.touches[0].clientX);
    };
    const handleMouseUp = () => setIsDragging(false);
    const handleTouchEnd = () => setIsDragging(false);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("touchmove", handleTouchMove, { passive: false });
    window.addEventListener("touchend", handleTouchEnd);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
    };
  }, [isDragging]);

  const progress = duration > 0 ? currentTime / duration : 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <div className="absolute inset-0 bg-black/95 backdrop-blur-xl" />

          <motion.div
            ref={containerRef}
            className="relative w-full h-full flex flex-col sm:h-auto sm:max-w-5xl sm:rounded-2xl overflow-hidden shadow-2xl border-0 sm:border border-white/10 bg-black"
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.94, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            onMouseMove={() => resetHideTimer(isPlaying)}
          >
            <div
              className="relative w-full flex-1 sm:flex-none aspect-video bg-black cursor-pointer"
              onClick={togglePlay}
            >
              <video
                ref={videoRef}
                src={videoUrl || undefined}
                className="w-full h-full object-contain"
                onTimeUpdate={() => {
                  if (videoRef.current && !isDragging) {
                    setCurrentTime(videoRef.current.currentTime);
                  }
                }}
                onLoadedMetadata={() => {
                  if (videoRef.current) setDuration(videoRef.current.duration);
                }}
                onPlay={() => { setIsPlaying(true); resetHideTimer(true); }}
                onPause={() => { setIsPlaying(false); resetHideTimer(false); }}
                onEnded={() => { setIsPlaying(false); resetHideTimer(false); }}
                playsInline
                preload="metadata"
              />

              <AnimatePresence>
                {!isPlaying && (
                  <motion.div
                    className="absolute inset-0 flex items-center justify-center pointer-events-none"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ duration: 0.15 }}
                  >
                    <div className="w-20 h-20 rounded-full bg-black/60 border border-white/20 flex items-center justify-center backdrop-blur-sm">
                      <Play className="w-8 h-8 text-white ml-1" />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <motion.div
                className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/80 to-transparent pointer-events-none"
                animate={{ opacity: controlsVisible ? 1 : 0 }}
                transition={{ duration: 0.2 }}
              />

              <motion.div
                className="absolute top-0 inset-x-0 p-4 flex items-start justify-between"
                animate={{ opacity: controlsVisible ? 1 : 0 }}
                transition={{ duration: 0.2 }}
              >
                <div className="min-w-0">
                  {title && (
                    <p className="text-white font-semibold text-sm truncate">{title}</p>
                  )}
                  {subtitle && (
                    <p className="text-white/50 text-xs truncate">{subtitle}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 ml-3 shrink-0">
                  {onPostToSocial && (
                    <button
                      onClick={(e) => { e.stopPropagation(); onPostToSocial(); }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-purple-600/80 border border-purple-400/30 text-white text-xs font-medium hover:bg-purple-600 transition-colors"
                      aria-label="Post to Social"
                    >
                      <Send className="w-3 h-3" />
                      Post to Social
                    </button>
                  )}
                  <button
                    onClick={(e) => { e.stopPropagation(); onClose(); }}
                    className="w-8 h-8 rounded-full bg-black/50 border border-white/10 flex items-center justify-center text-white/70 hover:text-white hover:bg-black/70 transition-colors"
                    aria-label="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>

              <motion.div
                className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent pt-12 pb-3 px-4 space-y-2"
                animate={{ opacity: controlsVisible ? 1 : 0 }}
                transition={{ duration: 0.2 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  ref={progressRef}
                  className="relative h-1 bg-white/20 rounded-full cursor-pointer group touch-none"
                  onMouseDown={handleProgressMouseDown}
                  onTouchStart={handleProgressTouchStart}
                  onClick={handleProgressClick}
                >
                  <div
                    className="absolute left-0 top-0 h-full bg-purple-500 rounded-full pointer-events-none"
                    style={{ width: `${progress * 100}%` }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white shadow-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                    style={{ left: `${progress * 100}%`, transform: "translateX(-50%) translateY(-50%)" }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={togglePlay}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors"
                      aria-label={isPlaying ? "Pause" : "Play"}
                    >
                      {isPlaying
                        ? <Pause className="w-5 h-5" />
                        : <Play className="w-5 h-5 ml-0.5" />}
                    </button>

                    <div className="flex items-center gap-1 group/vol">
                      <button
                        onClick={toggleMute}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors"
                        aria-label={isMuted ? "Unmute" : "Mute"}
                      >
                        {isMuted || volume === 0
                          ? <VolumeX className="w-4 h-4" />
                          : <Volume2 className="w-4 h-4" />}
                      </button>
                      <div className="w-16 sm:w-0 sm:overflow-hidden sm:group-hover/vol:w-20 transition-all duration-200">
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={isMuted ? 0 : volume}
                          onChange={handleVolumeChange}
                          className="w-16 sm:w-20 h-1 accent-purple-500 cursor-pointer"
                          aria-label="Volume"
                        />
                      </div>
                    </div>

                    <span className="text-xs text-white/50 tabular-nums ml-1">
                      {formatTime(currentTime)} / {formatTime(duration)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={toggleFullscreen}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors"
                      aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                    >
                      {isFullscreen
                        ? <Minimize className="w-4 h-4" />
                        : <Maximize className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
