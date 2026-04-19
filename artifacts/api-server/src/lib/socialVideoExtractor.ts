/**
 * Social video extractor — resolves public social video links (YouTube, TikTok,
 * Instagram Reels, Facebook, Twitter/X, Vimeo) to a streamable form using the
 * system-installed `yt-dlp` binary.
 *
 * Two-path strategy:
 *
 *   1. Direct media URL (preferred): yt-dlp `--dump-single-json` returns a
 *      single progressive (audio+video in one file) HTTPS URL when the
 *      platform serves one (TikTok, Twitter/X, Vimeo, most Instagram/Facebook).
 *      We SSRF-validate that URL and the caller streams bytes from it via the
 *      existing fetch path.
 *
 *   2. Adaptive fallback (when no progressive stream exists, e.g. modern
 *      YouTube): yt-dlp downloads + muxes via ffmpeg into an ephemeral
 *      `/tmp/nv-yt-*` dir capped at 100MB; we read the bytes and delete the
 *      tempdir before returning. Nothing is retained on disk.
 *
 * No login flows, no cookie jars, no persistent storage.
 * Failure throws a user-safe Error so callers can surface a clean message.
 */

import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { validatePublicUrl } from "./urlValidator";

export const SOCIAL_VIDEO_MAX_BYTES = 100 * 1024 * 1024;

export type ResolvedSocialVideo =
  | {
      kind: "directUrl";
      mediaUrl: string;
      durationSec: number | null;
      expectedBytes: number | null;
      extractor: string;
      title: string | null;
      // Per-format HTTP headers yt-dlp expects the CDN to receive (User-Agent,
      // Referer, Cookie, etc.). Many CDNs (TikTok, Facebook, Instagram, Vimeo)
      // 403 the request without these — we forward them on the direct fetch.
      httpHeaders: Record<string, string>;
      // Original public share URL — used by the route to transparently retry
      // via the yt-dlp download path if the direct CDN fetch still fails auth.
      sourceUrl: string;
    }
  | {
      kind: "buffered";
      bytes: Buffer;
      durationSec: number | null;
      extractor: string;
      title: string | null;
    };

const SOCIAL_HOST_PATTERNS: RegExp[] = [
  /(?:^|\.)youtube\.com$/i,
  /(?:^|\.)youtu\.be$/i,
  /(?:^|\.)tiktok\.com$/i,
  /(?:^|\.)instagram\.com$/i,
  /(?:^|\.)facebook\.com$/i,
  /(?:^|\.)fb\.watch$/i,
  /(?:^|\.)twitter\.com$/i,
  /(?:^|\.)x\.com$/i,
  /(?:^|\.)vimeo\.com$/i,
];

export function isSupportedSocialVideoUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return SOCIAL_HOST_PATTERNS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

interface YtDlpFormat {
  url?: string;
  filesize?: number | null;
  filesize_approx?: number | null;
  vcodec?: string;
  acodec?: string;
  ext?: string;
  protocol?: string;
  height?: number | null;
  tbr?: number | null;
  http_headers?: Record<string, string>;
}

interface YtDlpJson {
  url?: string;
  protocol?: string;
  duration?: number;
  filesize?: number;
  filesize_approx?: number;
  extractor?: string;
  extractor_key?: string;
  title?: string;
  formats?: YtDlpFormat[];
  requested_formats?: YtDlpFormat[];
  http_headers?: Record<string, string>;
}

function spawnYtDlp(args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("yt-dlp", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new Error("yt-dlp timed out while resolving the video link."));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        const tail = stderr.trim().split("\n").slice(-3).join(" | ");
        reject(new Error(`yt-dlp exited with code ${code}: ${tail || "no error output"}`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function isHttpProgressive(f: YtDlpFormat | YtDlpJson): boolean {
  if (!f.url) return false;
  if (!/^https?:\/\//i.test(f.url)) return false;
  // Skip HLS/DASH manifests — those aren't single progressive files.
  const proto = (f.protocol ?? "").toLowerCase();
  if (proto.includes("m3u8") || proto.includes("dash") || proto.includes("hls")) return false;
  if (/\.m3u8(\?|$)/i.test(f.url) || /\.mpd(\?|$)/i.test(f.url)) return false;
  return true;
}

function pickProgressiveFormat(
  info: YtDlpJson,
): { url: string; size: number | null; httpHeaders: Record<string, string> } | null {
  // Prefer the top-level URL (yt-dlp picked a single progressive stream).
  if (info.url && isHttpProgressive(info)) {
    const f = info.formats?.find((x) => x.url === info.url);
    const size = f?.filesize ?? f?.filesize_approx ?? info.filesize ?? info.filesize_approx ?? null;
    const headers = f?.http_headers ?? info.http_headers ?? {};
    return { url: info.url, size, httpHeaders: headers };
  }
  const formats = info.formats ?? [];
  const progressive = formats.filter(
    (f) =>
      isHttpProgressive(f) &&
      f.vcodec &&
      f.vcodec !== "none" &&
      f.acodec &&
      f.acodec !== "none",
  );
  if (progressive.length === 0) return null;
  // Prefer mp4, then largest size still under cap (best quality).
  progressive.sort((a, b) => {
    const aMp4 = a.ext === "mp4" ? 0 : 1;
    const bMp4 = b.ext === "mp4" ? 0 : 1;
    if (aMp4 !== bMp4) return aMp4 - bMp4;
    const aSize = a.filesize ?? a.filesize_approx ?? 0;
    const bSize = b.filesize ?? b.filesize_approx ?? 0;
    return bSize - aSize;
  });
  const chosen = progressive[0];
  if (!chosen?.url) return null;
  return {
    url: chosen.url,
    size: chosen.filesize ?? chosen.filesize_approx ?? null,
    httpHeaders: chosen.http_headers ?? info.http_headers ?? {},
  };
}

async function resolveDirectMediaUrl(rawUrl: string): Promise<ResolvedSocialVideo | null> {
  const args = [
    "--dump-single-json",
    "--no-playlist",
    "--no-warnings",
    "--no-call-home",
    "--socket-timeout",
    "20",
    rawUrl,
  ];
  let info: YtDlpJson;
  try {
    const { stdout } = await spawnYtDlp(args, 30_000);
    info = JSON.parse(stdout) as YtDlpJson;
  } catch {
    // Fall back to the download path if metadata extraction fails.
    return null;
  }
  const picked = pickProgressiveFormat(info);
  if (!picked) return null;
  if (picked.size && picked.size > SOCIAL_VIDEO_MAX_BYTES) {
    throw new Error("Video exceeds the 100MB cap — please trim or use a shorter clip.");
  }
  // SSRF-safe: validate the resolved CDN URL before handing it to fetch().
  const safeUrl = await validatePublicUrl(picked.url);
  return {
    kind: "directUrl",
    mediaUrl: safeUrl,
    durationSec: typeof info.duration === "number" ? info.duration : null,
    expectedBytes: picked.size,
    extractor: info.extractor_key || info.extractor || "unknown",
    title: info.title ?? null,
    httpHeaders: picked.httpHeaders,
    sourceUrl: rawUrl,
  };
}

export async function downloadViaYtDlp(rawUrl: string): Promise<ResolvedSocialVideo> {
  const tmpDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), `nv-yt-${crypto.randomBytes(6).toString("hex")}-`),
  );
  try {
    const args = [
      "--no-playlist",
      "--no-warnings",
      "--no-call-home",
      "--no-part",
      "--max-filesize",
      `${SOCIAL_VIDEO_MAX_BYTES}`,
      "--socket-timeout",
      "20",
      "--merge-output-format",
      "mp4",
      "-o",
      path.join(tmpDir, "video.%(ext)s"),
      "--print",
      "after_move:%(filepath)s",
      "--print",
      "after_move:%(.{extractor,extractor_key,title,duration})j",
      rawUrl,
    ];
    const { stdout } = await spawnYtDlp(args, 90_000);
    const lines = stdout.trim().split("\n").filter(Boolean);
    const outputPath = lines[0]?.trim();
    if (!outputPath) throw new Error("yt-dlp did not report an output filepath.");

    let extractor = "unknown";
    let title: string | null = null;
    let durationSec: number | null = null;
    if (lines[1]) {
      try {
        const meta = JSON.parse(lines[1]) as {
          extractor?: string;
          extractor_key?: string;
          title?: string;
          duration?: number;
        };
        extractor = meta.extractor_key || meta.extractor || extractor;
        title = meta.title ?? null;
        durationSec = typeof meta.duration === "number" ? meta.duration : null;
      } catch {
        /* best-effort */
      }
    }

    const stat = await fs.promises.stat(outputPath);
    if (stat.size > SOCIAL_VIDEO_MAX_BYTES) {
      throw new Error("Video exceeds the 100MB cap — please trim or use a shorter clip.");
    }
    const bytes = await fs.promises.readFile(outputPath);
    return { kind: "buffered", bytes, durationSec, extractor, title };
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Resolve a public social video share URL.
 *
 * Returns either:
 *   - `{ kind: "directUrl", mediaUrl, ... }` — the caller should stream the
 *     bytes from `mediaUrl` (already SSRF-validated) via the existing fetch
 *     path with the 100MB cap.
 *   - `{ kind: "buffered", bytes, ... }` — for adaptive-only platforms where
 *     yt-dlp had to merge separate audio/video streams via ffmpeg into an
 *     ephemeral file (already deleted).
 *
 * Throws a user-safe Error on failure (private, removed, login-walled,
 * geo-blocked, oversize, unsupported, or extraction error).
 */
export async function resolveSocialVideoUrl(rawUrl: string): Promise<ResolvedSocialVideo> {
  if (!isSupportedSocialVideoUrl(rawUrl)) {
    throw new Error("This link isn't from a supported video platform.");
  }
  // Path A: direct progressive URL (TikTok, Vimeo, Twitter/X, most Facebook/IG).
  try {
    const direct = await resolveDirectMediaUrl(rawUrl);
    if (direct) return direct;
  } catch (err) {
    // Re-throw oversize/SSRF errors immediately — fallback won't help.
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("100MB") || msg.toLowerCase().includes("private") || msg.includes("URL ")) {
      throw new Error(mapYtDlpError(msg));
    }
    // Otherwise fall through to download path.
  }
  // Path B: adaptive merge (e.g. YouTube). Requires ffmpeg.
  try {
    return await downloadViaYtDlp(rawUrl);
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    throw new Error(mapYtDlpError(raw));
  }
}

// ─── Frame thumbnail extraction ──────────────────────────────────────────────

export interface VideoFrameThumbnail {
  /** Time offset (seconds) into the original video. */
  t: number;
  /** Raw JPEG bytes — caller is responsible for uploading/persisting these. */
  jpeg: Buffer;
}

function spawnBinary(
  bin: string,
  args: string[],
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new Error(`${bin} timed out`));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout, stderr, code: code ?? -1 });
    });
  });
}

async function probeDurationSec(filePath: string): Promise<number | null> {
  try {
    const { stdout, code } = await spawnBinary(
      "ffprobe",
      [
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      10_000,
    );
    if (code !== 0) return null;
    const n = parseFloat(stdout.trim());
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/**
 * Generate a small set of evenly-spaced frame thumbnails (JPEG data URIs)
 * from an in-memory video buffer. Used to render a "filmstrip" companion to
 * the brain map for social-platform links that aren't directly <video>-playable.
 *
 * Best-effort: returns `[]` on any ffmpeg/ffprobe failure rather than throwing,
 * so a missing strip never breaks the simulation.
 */
export async function extractFrameThumbnails(
  videoBytes: Buffer,
  opts: { count?: number; durationHintSec?: number | null } = {},
): Promise<VideoFrameThumbnail[]> {
  const count = Math.max(2, Math.min(12, opts.count ?? 10));
  const tmpDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), `nv-frames-${crypto.randomBytes(4).toString("hex")}-`),
  );
  const inPath = path.join(tmpDir, "in.mp4");
  try {
    await fs.promises.writeFile(inPath, videoBytes);
    let duration = opts.durationHintSec && opts.durationHintSec > 0 ? opts.durationHintSec : null;
    if (!duration) duration = await probeDurationSec(inPath);
    if (!duration || duration <= 0) return [];

    const times: number[] = [];
    for (let i = 0; i < count; i++) {
      // Center each frame in its bucket so the first/last aren't black/blank.
      times.push(((i + 0.5) / count) * duration);
    }

    const frames: VideoFrameThumbnail[] = [];
    for (let i = 0; i < times.length; i++) {
      const outPath = path.join(tmpDir, `f${i}.jpg`);
      try {
        // -ss before -i = fast (input-side) seek. Acceptable accuracy for thumbnails.
        const { code } = await spawnBinary(
          "ffmpeg",
          [
            "-y", "-loglevel", "error",
            "-ss", times[i].toFixed(3),
            "-i", inPath,
            "-frames:v", "1",
            "-vf", "scale=200:-2",
            "-q:v", "5",
            outPath,
          ],
          15_000,
        );
        if (code !== 0) continue;
        const buf = await fs.promises.readFile(outPath);
        if (buf.length === 0) continue;
        frames.push({
          t: Math.round(times[i] * 1000) / 1000,
          jpeg: buf,
        });
      } catch {
        /* skip this frame */
      }
    }
    return frames;
  } catch {
    return [];
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Extract a compressed AAC audio track from an in-memory video buffer so the
 * Result page's social-link frame strip can play synchronized original audio.
 *
 * Best-effort: returns `null` if the source has no audio stream or any
 * ffmpeg/ffprobe step fails — a missing audio track must never break the
 * simulation. Output is mono 22.05 kHz / 64 kbps to keep the persisted file
 * tiny (a 60 s clip lands around ~500 KB).
 */
export async function extractAudioTrack(
  videoBytes: Buffer,
): Promise<{ aac: Buffer } | null> {
  const tmpDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), `nv-audio-${crypto.randomBytes(4).toString("hex")}-`),
  );
  const inPath = path.join(tmpDir, "in.mp4");
  const outPath = path.join(tmpDir, "out.m4a");
  try {
    await fs.promises.writeFile(inPath, videoBytes);
    // Probe for an audio stream first — many social videos (silent TikToks,
    // muted Reels) have none, in which case we skip the encode entirely.
    const probe = await spawnBinary(
      "ffprobe",
      [
        "-v", "error",
        "-select_streams", "a:0",
        "-show_entries", "stream=codec_type",
        "-of", "default=noprint_wrappers=1:nokey=1",
        inPath,
      ],
      10_000,
    );
    if (probe.code !== 0 || probe.stdout.trim() !== "audio") return null;

    const { code } = await spawnBinary(
      "ffmpeg",
      [
        "-y", "-loglevel", "error",
        "-i", inPath,
        "-vn",
        "-ac", "1",
        "-ar", "22050",
        "-c:a", "aac",
        "-b:a", "64k",
        outPath,
      ],
      30_000,
    );
    if (code !== 0) return null;
    const buf = await fs.promises.readFile(outPath);
    if (buf.length === 0) return null;
    return { aac: buf };
  } catch {
    return null;
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function mapYtDlpError(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes("100mb") || lower.includes("max-filesize") || lower.includes("file is larger")) {
    return "Video exceeds the 100MB cap — please trim or use a shorter clip.";
  }
  if (lower.includes("private") || lower.includes("login required") || lower.includes("sign in")) {
    return "This video is private or requires sign-in. Make sure the link is public.";
  }
  if (lower.includes("unavailable") || lower.includes("removed") || lower.includes("does not exist")) {
    return "This video is unavailable or has been removed.";
  }
  if (lower.includes("geo") || lower.includes("not available in your country")) {
    return "This video is geo-blocked from this server's region.";
  }
  if (lower.includes("private/internal") || lower.includes("only https")) {
    return "Resolved video URL failed safety checks. Try a different link.";
  }
  if (lower.includes("unsupported url")) {
    return "This link isn't from a supported video platform.";
  }
  if (lower.includes("timed out")) {
    return "Timed out while resolving the video link. Try again in a moment.";
  }
  return "Couldn't fetch this video — make sure the link is public and under 100MB.";
}
