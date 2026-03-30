const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";

function isAbsoluteUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

export function normalizeVideoUrl(url: string): string {
  if (isAbsoluteUrl(url)) return url;
  return `${window.location.origin}${BASE}${url.startsWith("/") ? url : `/${url}`}`;
}

export async function downloadVideo(url: string, filename = "video.mp4"): Promise<void> {
  const normalizedUrl = normalizeVideoUrl(url);
  try {
    const res = await fetch(normalizedUrl, { credentials: "include" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(objectUrl);
  } catch {
    const a = document.createElement("a");
    a.href = normalizedUrl;
    a.download = filename;
    a.target = "_blank";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
}

type SocialPlatform = "tiktok" | "instagram" | "youtube" | "x" | "linkedin";

export function shareToSocial(platform: SocialPlatform, videoUrl: string, caption: string): void {
  const absoluteUrl = normalizeVideoUrl(videoUrl);
  const encodedCaption = encodeURIComponent(caption);
  const encodedUrl = encodeURIComponent(absoluteUrl);

  const urls: Record<SocialPlatform, string> = {
    tiktok: "https://www.tiktok.com/creator-center/upload",
    instagram: "https://www.instagram.com/create/story",
    youtube: "https://studio.youtube.com/",
    x: `https://x.com/intent/tweet?text=${encodedCaption}&url=${encodedUrl}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}&summary=${encodedCaption}`,
  };

  window.open(urls[platform], "_blank", "noopener,noreferrer");
}

export function buildCaption(description: string, improvements: string[]): string {
  const impLine = improvements.slice(0, 3).join(" | ");
  return impLine ? `${description}\n\n${impLine}` : description;
}
