/**
 * Short-lived in-memory cache for resolved social video bytes.
 *
 * Why: resolving and downloading a social video via yt-dlp is expensive
 * (5-30s + up to 100MB of bandwidth). When a user tweaks settings and re-runs
 * a review on the same link, we want the second run to be near-instant.
 *
 * Scope: in-process only. Bounded by both entry count and total resident
 * bytes; entries are evicted on TTL expiry, on LRU pressure, or when total
 * size would exceed the cap. Nothing persists past the TTL or process
 * lifetime.
 */

const TTL_MS = 10 * 60 * 1000;
const MAX_TOTAL_BYTES = 250 * 1024 * 1024;
const MAX_ENTRIES = 8;

interface CachedFrame {
  t: number;
  url: string;
}

interface Entry {
  base64: string;
  frames: CachedFrame[] | null;
  audioUrl: string | null;
  bytes: number;
  expiresAt: number;
}

// Insertion-ordered Map → cheap LRU: re-insert on hit, evict from the front.
const cache = new Map<string, Entry>();
let totalBytes = 0;

function evictExpired(now: number): void {
  for (const [k, v] of cache) {
    if (v.expiresAt <= now) {
      cache.delete(k);
      totalBytes -= v.bytes;
    }
  }
}

function evictUntilFits(incoming: number): void {
  while (
    (cache.size >= MAX_ENTRIES || totalBytes + incoming > MAX_TOTAL_BYTES) &&
    cache.size > 0
  ) {
    const oldestKey = cache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    const v = cache.get(oldestKey);
    cache.delete(oldestKey);
    if (v) totalBytes -= v.bytes;
  }
}

const TRACKING_PARAM = /^(utm_.*|fbclid|gclid|igshid|ref|ref_src|ref_url|si|_t|_r|share|share_id|source|spm|mc_[a-z]+)$/i;

/**
 * Build a canonical cache key for a social video share URL so trivial
 * variations (mobile vs desktop hosts, tracking params, trailing slashes,
 * youtu.be shortlinks) all map to the same entry.
 */
export function canonicalizeVideoUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    let host = u.hostname.toLowerCase();
    host = host.replace(/^(m|www|mobile|web)\./, "");

    // youtu.be/<id> → youtube.com/watch?v=<id>
    if (host === "youtu.be") {
      const id = u.pathname.replace(/^\/+/, "").split("/")[0];
      if (id) return `https://youtube.com/watch?v=${id}`;
    }

    const params = new URLSearchParams();
    for (const [k, v] of u.searchParams) {
      if (!TRACKING_PARAM.test(k)) params.append(k, v);
    }
    // Sort for stable keys regardless of param order.
    const sorted = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
    const search = sorted.map(([k, v]) => `${k}=${v}`).join("&");
    const pathname = u.pathname.replace(/\/+$/, "") || "/";
    return `https://${host}${pathname}${search ? `?${search}` : ""}`;
  } catch {
    return rawUrl;
  }
}

export function getCachedVideo(
  rawUrl: string,
): { base64: string; frames: CachedFrame[] | null; audioUrl: string | null } | null {
  const now = Date.now();
  evictExpired(now);
  const key = canonicalizeVideoUrl(rawUrl);
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    cache.delete(key);
    totalBytes -= entry.bytes;
    return null;
  }
  // Refresh LRU position.
  cache.delete(key);
  cache.set(key, entry);
  return { base64: entry.base64, frames: entry.frames, audioUrl: entry.audioUrl };
}

export function getCachedVideoBase64(rawUrl: string): string | null {
  return getCachedVideo(rawUrl)?.base64 ?? null;
}

export function setCachedVideo(
  rawUrl: string,
  base64: string,
  frames: CachedFrame[] | null,
  audioUrl: string | null = null,
): void {
  const now = Date.now();
  evictExpired(now);
  const bytes = Math.floor((base64.length * 3) / 4);
  if (bytes <= 0 || bytes > MAX_TOTAL_BYTES) return;
  const key = canonicalizeVideoUrl(rawUrl);
  const existing = cache.get(key);
  if (existing) {
    cache.delete(key);
    totalBytes -= existing.bytes;
  }
  evictUntilFits(bytes);
  cache.set(key, { base64, frames, audioUrl, bytes, expiresAt: now + TTL_MS });
  totalBytes += bytes;
}

export function setCachedVideoBase64(rawUrl: string, base64: string): void {
  setCachedVideo(rawUrl, base64, null, null);
}

export function _resetVideoBytesCacheForTests(): void {
  cache.clear();
  totalBytes = 0;
}
