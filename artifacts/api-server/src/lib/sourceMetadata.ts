/**
 * Source metadata resolver — fetches a richer description of an "Original
 * Source" URL (the public link the user submitted for review) so the Result
 * page's Original Source card can render the real post title, the author's
 * handle, and the post thumbnail instead of just a slug from the URL path.
 *
 * Strategy:
 *   1. Use the platform's official oEmbed endpoint when available
 *      (YouTube, Vimeo, TikTok) — these are stable, return JSON, and don't
 *      require auth.
 *   2. Fall back to OpenGraph / Twitter Card scraping for everything else
 *      (Instagram, X, Facebook, LinkedIn, generic web pages). Failures are
 *      swallowed — sourceMetadata is purely cosmetic and must never break a
 *      simulation.
 *
 * The returned object is persisted on `simulation.result.sourceMetadata` and
 * read by `artifacts/neural-virality/src/pages/Result.tsx`.
 */

import https from "https";
import http from "http";
import { URL } from "url";

export interface SourceMetadata {
  title?: string;
  author?: string;
  authorUrl?: string;
  thumbnailUrl?: string;
  providerName?: string;
}

const FETCH_TIMEOUT_MS = 6000;
const MAX_RESPONSE_BYTES = 300 * 1024;
const USER_AGENT =
  "Mozilla/5.0 (compatible; NeuralViral/1.0; +https://neuralviral.com)";

function fetchText(urlStr: string, redirectCount = 0): Promise<string> {
  return new Promise((resolve, reject) => {
    if (redirectCount > 5) {
      reject(new Error("Too many redirects"));
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch (err) {
      reject(err);
      return;
    }
    const requester = parsed.protocol === "https:" ? https : http;
    const req = requester.request(
      {
        hostname: parsed.hostname,
        path: parsed.pathname + parsed.search,
        method: "GET",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/json,text/html;q=0.9,*/*;q=0.5",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: FETCH_TIMEOUT_MS,
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          const next = res.headers.location.startsWith("http")
            ? res.headers.location
            : `${parsed.protocol}//${parsed.hostname}${res.headers.location}`;
          res.resume();
          resolve(fetchText(next, redirectCount + 1));
          return;
        }
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 400) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            res.destroy();
            resolve(Buffer.concat(chunks).toString("utf8"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Request timed out"));
    });
    req.end();
  });
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/gi, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function extractMeta(html: string, name: string): string | null {
  // Match either property="..." or name="..." with content="..." in either order.
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']*?)["']`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']*?)["'][^>]+(?:property|name)=["']${name}["']`,
      "i",
    ),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m) return decodeHtmlEntities(m[1].trim());
  }
  return null;
}

/**
 * Pick the right oEmbed endpoint (if any) for the given URL. Returns null
 * when no first-party oEmbed endpoint exists (in which case we fall back to
 * OG scraping).
 */
function oembedEndpointFor(url: string): string | null {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
  const enc = encodeURIComponent(url);
  if (host.endsWith("youtube.com") || host === "youtu.be") {
    return `https://www.youtube.com/oembed?url=${enc}&format=json`;
  }
  if (host.endsWith("vimeo.com")) {
    return `https://vimeo.com/api/oembed.json?url=${enc}`;
  }
  if (host.endsWith("tiktok.com")) {
    return `https://www.tiktok.com/oembed?url=${enc}`;
  }
  return null;
}

interface OEmbedResponse {
  title?: string;
  author_name?: string;
  author_url?: string;
  thumbnail_url?: string;
  provider_name?: string;
}

async function fetchOEmbed(endpoint: string): Promise<SourceMetadata | null> {
  const text = await fetchText(endpoint);
  let json: OEmbedResponse;
  try {
    json = JSON.parse(text) as OEmbedResponse;
  } catch {
    return null;
  }
  const meta: SourceMetadata = {};
  if (json.title) meta.title = json.title;
  if (json.author_name) meta.author = json.author_name;
  if (json.author_url) meta.authorUrl = json.author_url;
  if (json.thumbnail_url) meta.thumbnailUrl = json.thumbnail_url;
  if (json.provider_name) meta.providerName = json.provider_name;
  return Object.keys(meta).length > 0 ? meta : null;
}

async function fetchOpenGraph(url: string): Promise<SourceMetadata | null> {
  const html = await fetchText(url);
  const title =
    extractMeta(html, "og:title") ??
    extractMeta(html, "twitter:title") ??
    (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
      ? decodeHtmlEntities(
          html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)![1].trim(),
        )
      : null);
  const thumbnailUrl =
    extractMeta(html, "og:image") ?? extractMeta(html, "twitter:image");
  // OpenGraph doesn't have a first-class "author handle" tag; the closest
  // proxies are article:author, og:site_name, or twitter:creator.
  const author =
    extractMeta(html, "twitter:creator") ??
    extractMeta(html, "article:author") ??
    extractMeta(html, "og:site_name");
  const providerName = extractMeta(html, "og:site_name");

  const meta: SourceMetadata = {};
  if (title) meta.title = title.slice(0, 200);
  if (author) meta.author = author.slice(0, 80);
  if (thumbnailUrl) meta.thumbnailUrl = thumbnailUrl;
  if (providerName) meta.providerName = providerName;
  return Object.keys(meta).length > 0 ? meta : null;
}

/**
 * Best-effort fetch of a richer "Original Source" preview for the given URL.
 * Returns null when nothing useful could be resolved — callers must treat the
 * result as purely cosmetic.
 */
export async function fetchSourceMetadata(
  url: string | null | undefined,
): Promise<SourceMetadata | null> {
  if (!url) return null;
  const endpoint = oembedEndpointFor(url);
  try {
    if (endpoint) {
      const oembed = await fetchOEmbed(endpoint);
      if (oembed) return oembed;
    }
  } catch (err) {
    // Swallow — fall through to OG scraping.
    console.warn(
      `[sourceMetadata] oEmbed lookup failed for ${url}:`,
      err instanceof Error ? err.message : err,
    );
  }
  try {
    return await fetchOpenGraph(url);
  } catch (err) {
    console.warn(
      `[sourceMetadata] OpenGraph lookup failed for ${url}:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
