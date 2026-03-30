import React, { useState, useRef, useEffect } from "react";
import { Download, Copy, Check, Share2 } from "lucide-react";
import { downloadVideo, shareToSocial } from "@/lib/videoActions";

const PLATFORMS = [
  { id: "tiktok" as const, label: "TikTok", icon: "🎵" },
  { id: "instagram" as const, label: "Instagram", icon: "📸" },
  { id: "youtube" as const, label: "YouTube", icon: "▶️" },
  { id: "x" as const, label: "X", icon: "𝕏" },
  { id: "linkedin" as const, label: "LinkedIn", icon: "💼" },
];

interface VideoActionButtonsProps {
  videoUrl: string;
  caption: string;
  filename?: string;
  className?: string;
  size?: "sm" | "md";
}

export function VideoActionButtons({
  videoUrl,
  caption,
  filename = "video.mp4",
  className = "",
  size = "sm",
}: VideoActionButtonsProps) {
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const shareRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!shareOpen) return;
    const handler = (e: MouseEvent) => {
      if (shareRef.current && !shareRef.current.contains(e.target as Node)) {
        setShareOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [shareOpen]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadVideo(videoUrl, filename);
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const el = document.createElement("textarea");
      el.value = caption;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const btnBase =
    size === "sm"
      ? "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all border"
      : "flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-all border";

  return (
    <div className={`flex items-center gap-2 flex-wrap ${className}`}>
      <button
        onClick={handleDownload}
        disabled={downloading}
        className={`${btnBase} border-white/20 text-white/70 hover:text-white hover:border-white/40 hover:bg-white/5 disabled:opacity-50`}
        title="Download MP4"
      >
        <Download className={size === "sm" ? "w-3.5 h-3.5" : "w-4 h-4"} />
        {downloading ? "Downloading…" : "Download"}
      </button>

      <button
        onClick={handleCopyCaption}
        className={`${btnBase} ${
          copied
            ? "border-green-500/40 text-green-400 bg-green-500/10"
            : "border-white/20 text-white/70 hover:text-white hover:border-white/40 hover:bg-white/5"
        }`}
        title="Copy caption"
      >
        {copied ? (
          <>
            <Check className={size === "sm" ? "w-3.5 h-3.5" : "w-4 h-4"} />
            Copied!
          </>
        ) : (
          <>
            <Copy className={size === "sm" ? "w-3.5 h-3.5" : "w-4 h-4"} />
            Copy Caption
          </>
        )}
      </button>

      <div className="relative" ref={shareRef}>
        <button
          onClick={() => setShareOpen((p) => !p)}
          className={`${btnBase} ${
            shareOpen
              ? "border-purple-500/40 text-purple-400 bg-purple-500/10"
              : "border-white/20 text-white/70 hover:text-white hover:border-white/40 hover:bg-white/5"
          }`}
          title="Share to social"
        >
          <Share2 className={size === "sm" ? "w-3.5 h-3.5" : "w-4 h-4"} />
          Share
        </button>

        {shareOpen && (
          <div className="absolute bottom-full mb-2 left-0 z-50 bg-[#18181f] border border-white/15 rounded-xl shadow-2xl p-2 min-w-[160px]">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-2 py-1 mb-1">
              Share to
            </p>
            {PLATFORMS.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  shareToSocial(p.id, videoUrl, caption);
                  setShareOpen(false);
                }}
                className="flex items-center gap-2.5 w-full px-2 py-1.5 rounded-lg text-sm text-white/80 hover:text-white hover:bg-white/8 transition-all text-left"
              >
                <span className="text-base leading-none">{p.icon}</span>
                <span className="font-medium">{p.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
