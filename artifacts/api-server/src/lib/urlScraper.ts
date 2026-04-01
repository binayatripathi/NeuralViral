/**
 * URL Scraper — extracts business context from a webpage URL.
 *
 * When a user submits a website URL (e.g. https://vivaes.net/), we fetch the page
 * HTML and extract the business name, industry, services, and description so every
 * pipeline stage (TRIBE, MiroFish, AutoResearch, ContentSummary) knows what the
 * business is actually about rather than guessing from the URL string alone.
 *
 * Uses only Node built-ins (https/http) — no external HTML parser required.
 */

import https from "https";
import http from "http";
import { URL } from "url";

export interface ScrapedBusinessContext {
  pageTitle: string | null;
  metaDescription: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  h1Tags: string[];
  h2Tags: string[];
  bodyTextSnippet: string | null;
  businessSummary: string;
}

function extractTag(html: string, regex: RegExp): string | null {
  const match = html.match(regex);
  return match ? decodeHtmlEntities(match[1].trim()) : null;
}

function extractAllTags(html: string, regex: RegExp): string[] {
  const results: string[] = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(regex.source, "gi");
  while ((match = re.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]+>/g, "").trim();
    if (text.length > 2 && text.length < 300) {
      results.push(decodeHtmlEntities(text));
    }
  }
  return results.slice(0, 8);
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

function stripHtml(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, " ")
    .replace(/<header[^>]*>[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function fetchUrl(urlStr: string, redirectCount = 0): Promise<string> {
  return new Promise((resolve, reject) => {
    if (redirectCount > 5) {
      reject(new Error("Too many redirects"));
      return;
    }

    const parsedUrl = new URL(urlStr);
    const requester = parsedUrl.protocol === "https:" ? https : http;

    const options = {
      hostname: parsedUrl.hostname,
      path: parsedUrl.pathname + parsedUrl.search,
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; NeuralViral/1.0; +https://neuralviral.com)",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
      },
      timeout: 8000,
    };

    const req = requester.request(options, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const redirectUrl = res.headers.location.startsWith("http")
          ? res.headers.location
          : `${parsedUrl.protocol}//${parsedUrl.hostname}${res.headers.location}`;
        resolve(fetchUrl(redirectUrl, redirectCount + 1));
        return;
      }

      if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 400) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }

      const chunks: Buffer[] = [];
      let size = 0;
      const MAX_BYTES = 300 * 1024; // 300KB max

      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) {
          res.destroy();
          resolve(Buffer.concat(chunks).toString("utf8"));
          return;
        }
        chunks.push(chunk);
      });

      res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      res.on("error", reject);
    });

    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Request timed out"));
    });

    req.end();
  });
}

export async function scrapeBusinessContext(url: string): Promise<ScrapedBusinessContext> {
  let html: string;
  try {
    html = await fetchUrl(url);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[urlScraper] Failed to fetch ${url}: ${msg}`);
    return buildEmptyContext();
  }

  const pageTitle = extractTag(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const metaDescription = extractTag(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*?)["']/i)
    ?? extractTag(html, /<meta[^>]+content=["']([^"']*?)["'][^>]+name=["']description["']/i);
  const ogTitle = extractTag(html, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*?)["']/i)
    ?? extractTag(html, /<meta[^>]+content=["']([^"']*?)["'][^>]+property=["']og:title["']/i);
  const ogDescription = extractTag(html, /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*?)["']/i)
    ?? extractTag(html, /<meta[^>]+content=["']([^"']*?)["'][^>]+property=["']og:description["']/i);

  const h1Tags = extractAllTags(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const h2Tags = extractAllTags(html, /<h2[^>]*>([\s\S]*?)<\/h2>/i);

  // Get a snippet of visible body text
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  let bodyTextSnippet: string | null = null;
  if (bodyMatch) {
    const stripped = stripHtml(bodyMatch[1]);
    bodyTextSnippet = stripped.length > 50 ? stripped.slice(0, 1500) : null;
  }

  const businessSummary = buildBusinessSummary({
    pageTitle,
    metaDescription,
    ogTitle,
    ogDescription,
    h1Tags,
    h2Tags,
    bodyTextSnippet,
    url,
  });

  return {
    pageTitle,
    metaDescription,
    ogTitle,
    ogDescription,
    h1Tags,
    h2Tags,
    bodyTextSnippet,
    businessSummary,
  };
}

function buildEmptyContext(): ScrapedBusinessContext {
  return {
    pageTitle: null,
    metaDescription: null,
    ogTitle: null,
    ogDescription: null,
    h1Tags: [],
    h2Tags: [],
    bodyTextSnippet: null,
    businessSummary: "",
  };
}

function buildBusinessSummary(data: {
  pageTitle: string | null;
  metaDescription: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  h1Tags: string[];
  h2Tags: string[];
  bodyTextSnippet: string | null;
  url: string;
}): string {
  const parts: string[] = [];

  const title = data.ogTitle ?? data.pageTitle;
  if (title) parts.push(`Business/Page Title: ${title}`);

  const desc = data.ogDescription ?? data.metaDescription;
  if (desc) parts.push(`Description: ${desc}`);

  if (data.h1Tags.length > 0) {
    parts.push(`Main Headings (H1): ${data.h1Tags.join(" | ")}`);
  }

  if (data.h2Tags.length > 0) {
    parts.push(`Section Headings (H2): ${data.h2Tags.slice(0, 5).join(" | ")}`);
  }

  if (data.bodyTextSnippet && data.bodyTextSnippet.length > 100) {
    parts.push(`Page Content Snippet: ${data.bodyTextSnippet.slice(0, 800)}`);
  }

  if (parts.length === 0) {
    parts.push(`Source URL: ${data.url}`);
  }

  return parts.join("\n");
}
