/**
 * NeuralViral LLM Approximation Pipeline
 *
 * This module is the FALLBACK path used when Modal GPU services are not configured
 * or are unavailable. It uses Replit AI Integrations (OpenAI-compatible) to
 * approximate the three-stage pipeline via structured LLM calls.
 *
 * IMPORTANT: This is NOT execution of the real TRIBE v2 / MiroFish-Offline /
 * AutoResearch tools. It is an LLM approximation of their output schemas that
 * preserves the sequential data contract (each stage receives prior stage outputs).
 * Real tool execution happens in modal-services/ when Modal GPU endpoints are live.
 *
 * Stage 1 — TRIBE v2 approximation (LLM):
 *   Prompts LLM to estimate brain region activation scores based on content
 *   semantics. Returns the same schema as the real TRIBE v2 service would.
 *   Real TRIBE v2 produces actual cortical decoder outputs from facebook/tribev2.
 *
 * Stage 2 — MiroFish-Offline approximation (LLM):
 *   Uses stage-1 scores to bias persona reactions. Runs per-archetype LLM
 *   calls to simulate the MiroFish Director→Coordinator→Executor→Critic loop.
 *   Real MiroFish uses a Neo4j social graph + multi-agent architecture.
 *
 * Stage 3 — AutoResearch approximation (LLM):
 *   Uses stage-1 and stage-2 metrics as optimization objective. Generates
 *   content variants via LLM hypothesis loop approximating karpathy/autoresearch.
 *   Real AutoResearch runs an autonomous GPU experiment loop on Modal.
 */

import { openai } from "./ai-client";
import { validatePublicUrl } from "./urlValidator";
import fs from "fs";
import path from "path";

export interface TribeOutput {
  brainRegions: Array<{ name: string; score: number; category: string }>;
  dominantNetwork: string;
  attentionScore: number;
  rewardActivation: number;
  emotionalValence: number;
}

export interface MiroFishOutput {
  swarmPersonas: Array<{
    name: string;
    age: number;
    archetype: string;
    reaction: string;
    shareProb: number;
  }>;
  swarmShareVelocity: number;
  propagationFactor: number;
  sentimentScore: number;
}

export interface AutoResearchOutput {
  contentVariants: Array<{
    rank: number;
    description: string;
    score: number;
    improvements: string[];
    scoreDelta?: number;
  }>;
  optimizedViralityScore: number;
  predictedCtr: number;
}

export interface ContentSummary {
  topic: string;
  hookType: string;
  format: string;
  tone: string;
  ctaDetected: boolean;
  ctaText?: string;
  duration?: string;
  platform?: string;
}

export interface ViralityAnalysisResult {
  neuralViralityScore: number;
  predictedCtr: number;
  predictedShareVelocity: number;
  shareProbability: number;
  viralityVelocity: number;
  sentimentScore: number;
  brainRegions: Array<{ name: string; score: number; category: string }>;
  swarmPersonas: Array<{
    name: string;
    age: number;
    archetype: string;
    reaction: string;
    shareProb: number;
  }>;
  contentVariants: Array<{
    rank: number;
    description: string;
    score: number;
    improvements: string[];
    scoreDelta?: number;
  }>;
  tribeRawOutput: TribeOutput;
  miroFishRawOutput: MiroFishOutput;
  contentSummary?: ContentSummary;
}

const BRAIN_REGIONS = [
  { name: "V1/V2 Visual", category: "visual" },
  { name: "Fusiform Gyrus", category: "visual" },
  { name: "Amygdala", category: "emotional" },
  { name: "Nucleus Accumbens", category: "reward" },
  { name: "Prefrontal Cortex", category: "attention" },
  { name: "Hippocampus", category: "memory" },
  { name: "Superior Temporal", category: "auditory" },
  { name: "Insula", category: "emotional" },
];

function seededRng(seed: number, min: number, max: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return min + (x - Math.floor(x)) * (max - min);
}

export function deterministicContentSummaryFallback(contentType: string): ContentSummary {
  const hookTypes: Record<string, string> = {
    video: "Pattern Interrupt",
    image: "Visual Contrast",
    audio: "Sonic Hook",
    text: "Curiosity Gap",
    demo: "Problem-Solution",
  };
  const formats: Record<string, string> = {
    video: "Talking Head",
    image: "Static Ad",
    audio: "Voiceover Spot",
    text: "Long-form Copy",
    demo: "Demo Ad",
  };
  return {
    topic: "Brand awareness campaign showcasing key product benefits",
    hookType: hookTypes[contentType] ?? "Pattern Interrupt",
    format: formats[contentType] ?? "Mixed Format",
    tone: "Upbeat & Aspirational",
    ctaDetected: true,
    ctaText: "Shop Now",
    duration: contentType === "video" || contentType === "audio" ? "0:30" : undefined,
    platform: "Multi-platform",
  };
}

function deterministicFallback(contentType: string): ViralityAnalysisResult {
  const seed = Array.from(contentType).reduce((a, c) => a + c.charCodeAt(0), 42);
  const base = 52 + Math.round(seededRng(seed, 0, 28));

  const tribeOutput: TribeOutput = {
    brainRegions: BRAIN_REGIONS.map((r, i) => ({
      ...r,
      score: Math.round(seededRng(seed + i, 30, 95)),
    })),
    dominantNetwork: "visual",
    attentionScore: seededRng(seed + 99, 0.4, 0.9),
    rewardActivation: seededRng(seed + 77, 0.3, 0.85),
    emotionalValence: seededRng(seed + 55, 0.4, 0.9),
  };

  const miroFishOutput: MiroFishOutput = {
    swarmPersonas: [
      { name: "Alex", age: 28, archetype: "Early Adopter", reaction: "This content resonates strongly with current trends and catches attention quickly.", shareProb: 0.72 },
      { name: "Jordan", age: 34, archetype: "Skeptic Analyst", reaction: "Intriguing angle — sharing to spark discussion, with analytical caveats.", shareProb: 0.41 },
      { name: "Sam", age: 22, archetype: "Viral Amplifier", reaction: "Fits my aesthetic perfectly. Absolutely sharing this to all channels.", shareProb: 0.88 },
      { name: "Morgan", age: 41, archetype: "Thoughtful Engager", reaction: "Saves for later — highly likely to share with a curated caption.", shareProb: 0.55 },
      { name: "Casey", age: 19, archetype: "Trend Follower", reaction: "This is trending everywhere. Sharing for cultural relevance.", shareProb: 0.67 },
    ],
    swarmShareVelocity: seededRng(seed + 11, 0.8, 2.4),
    propagationFactor: seededRng(seed + 22, 0.3, 0.9),
    sentimentScore: seededRng(seed + 33, 0.5, 0.85),
  };

  return {
    neuralViralityScore: base,
    predictedCtr: Math.round(seededRng(seed + 44, 1.8, 6.5) * 10) / 10,
    predictedShareVelocity: Math.round(miroFishOutput.swarmShareVelocity * 100) / 100,
    shareProbability: Math.round(miroFishOutput.propagationFactor * 100) / 100,
    viralityVelocity: Math.round(miroFishOutput.swarmShareVelocity * 100) / 100,
    sentimentScore: Math.round(miroFishOutput.sentimentScore * 100) / 100,
    brainRegions: tribeOutput.brainRegions,
    swarmPersonas: miroFishOutput.swarmPersonas,
    contentVariants: [
      { rank: 1, description: "Lead with bold emotional hook in first 3 seconds", score: base + 8, improvements: ["Open with conflict or surprise", "Use vibrant color contrast", "Add kinetic typography"] },
      { rank: 2, description: "Optimize for share triggers via social proof signals", score: base + 4, improvements: ["Show before/after transformation", "Include community reaction footage", "Add social proof counter"] },
      { rank: 3, description: "Extend memory encoding window with narrative arc", score: base + 2, improvements: ["Introduce story tension at 5s", "Resolve with unexpected callback", "Bookend with brand signature sound"] },
    ],
    tribeRawOutput: tribeOutput,
    miroFishRawOutput: miroFishOutput,
  };
}

function extractMetadataFromHtml(html: string): string | null {
  const extract = (pattern: RegExp): string | null => {
    const m = html.match(pattern);
    return m?.[1]?.trim() || null;
  };

  const title =
    extract(/<meta\s+property=["']og:title["']\s+content=["']([^"']{1,300})["']/i) ||
    extract(/<meta\s+content=["']([^"']{1,300})["']\s+property=["']og:title["']/i) ||
    extract(/<title[^>]*>([^<]{1,300})<\/title>/i);

  const ogDescription =
    extract(/<meta\s+property=["']og:description["']\s+content=["']([^"']{1,500})["']/i) ||
    extract(/<meta\s+content=["']([^"']{1,500})["']\s+property=["']og:description["']/i);

  const metaDescription =
    extract(/<meta\s+name=["']description["']\s+content=["']([^"']{1,500})["']/i) ||
    extract(/<meta\s+content=["']([^"']{1,500})["']\s+name=["']description["']/i);

  const siteName =
    extract(/<meta\s+property=["']og:site_name["']\s+content=["']([^"']{1,200})["']/i) ||
    extract(/<meta\s+content=["']([^"']{1,200})["']\s+property=["']og:site_name["']/i);

  const parts: string[] = [];
  if (siteName) parts.push(`Site: ${siteName}`);
  if (title) parts.push(`Title: ${title}`);
  if (ogDescription) parts.push(`Description: ${ogDescription}`);
  else if (metaDescription) parts.push(`Description: ${metaDescription}`);

  return parts.length > 0 ? parts.join("\n") : null;
}

const FETCH_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.5",
};

/**
 * Fetch a URL and extract meaningful metadata from the HTML for content analysis.
 * Guards against SSRF via redirect chains: each redirect target is re-validated.
 * Returns a text summary of the scraped metadata, or null on failure.
 */
export async function fetchUrlMetadata(rawUrl: string): Promise<string | null> {
  try {
    await validatePublicUrl(rawUrl);
  } catch {
    return null;
  }

  try {
    const resp = await fetch(rawUrl, {
      headers: FETCH_HEADERS,
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const rawLocation = resp.headers.get("location");
      if (!rawLocation) return null;
      // Resolve relative redirects against the original request URL before validation
      let location: string;
      try {
        location = new URL(rawLocation, rawUrl).href;
      } catch {
        return null;
      }
      try {
        await validatePublicUrl(location);
      } catch {
        return null;
      }
      const redirectResp = await fetch(location, {
        headers: FETCH_HEADERS,
        redirect: "manual",
        signal: AbortSignal.timeout(8_000),
      });
      if (!redirectResp.ok) return null;
      const html = await redirectResp.text();
      return extractMetadataFromHtml(html);
    }

    if (!resp.ok) return null;

    const html = await resp.text();
    return extractMetadataFromHtml(html);
  } catch {
    return null;
  }
}

export async function callJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
  if (!openai) throw new Error("OpenAI client not configured");
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    temperature: 0.7,
    max_tokens: 1200,
  });
  const text = response.choices[0]?.message?.content ?? "{}";
  return JSON.parse(text) as T;
}

export async function runTribeStage(
  contentType: string,
  url: string | null | undefined,
  contentDescription?: string | null,
): Promise<TribeOutput> {
  let contentDesc: string;
  if (contentDescription) {
    contentDesc = `Content metadata:\n${contentDescription}\n\nURL: ${url ?? "not provided"} (type: ${contentType})`;
  } else if (url) {
    contentDesc = `URL: ${url} (type: ${contentType})`;
  } else {
    contentDesc = `Content type: ${contentType}`;
  }
  return callJson<TribeOutput>(
    `You are an LLM approximating the output schema of TRIBE v2 (Meta FAIR brain encoding model).
TRIBE v2 maps visual/video content to predicted fMRI brain region activation scores; you are providing
an LLM-based estimate of those scores based on content semantics when the real Modal GPU service is
unavailable. Return ONLY valid JSON.`,
    `Estimate brain region activation scores for this content:
${contentDesc}

Return JSON with this exact schema:
{
  "brainRegions": [
    {"name": "V1/V2 Visual", "score": <0-100>, "category": "visual"},
    {"name": "Fusiform Gyrus", "score": <0-100>, "category": "visual"},
    {"name": "Amygdala", "score": <0-100>, "category": "emotional"},
    {"name": "Nucleus Accumbens", "score": <0-100>, "category": "reward"},
    {"name": "Prefrontal Cortex", "score": <0-100>, "category": "attention"},
    {"name": "Hippocampus", "score": <0-100>, "category": "memory"},
    {"name": "Superior Temporal", "score": <0-100>, "category": "auditory"},
    {"name": "Insula", "score": <0-100>, "category": "emotional"}
  ],
  "dominantNetwork": "<visual|reward|emotional|attention|memory>",
  "attentionScore": <0.0-1.0>,
  "rewardActivation": <0.0-1.0>,
  "emotionalValence": <0.0-1.0>
}`,
  );
}

export async function runMiroFishStage(tribeOutput: TribeOutput, contentType: string): Promise<MiroFishOutput> {
  const topRegion = [...tribeOutput.brainRegions].sort((a, b) => b.score - a.score)[0];
  return callJson<MiroFishOutput>(
    `You are an LLM approximating the output schema of MiroFish-Offline (multi-agent social simulation).
MiroFish-Offline runs a Director→Coordinator→Executor→Critic agent loop with a Neo4j social graph;
you are providing an LLM-based estimate of those outputs using prior stage scores as weights
when the real Modal GPU service is unavailable. Return ONLY valid JSON.`,
    `Given these prior stage scores, estimate social simulation outputs for ${contentType} content:

TRIBE priors:
- Dominant network: ${tribeOutput.dominantNetwork}
- Attention score: ${tribeOutput.attentionScore.toFixed(2)}
- Reward activation: ${tribeOutput.rewardActivation.toFixed(2)}
- Emotional valence: ${tribeOutput.emotionalValence.toFixed(2)}
- Top activated region: ${topRegion?.name ?? "Visual Cortex"} (score: ${topRegion?.score ?? 70})

Use these priors to bias each persona's reaction and share probability realistically.

Return JSON with this exact schema:
{
  "swarmPersonas": [
    {"name": "Alex", "age": 28, "archetype": "Early Adopter", "reaction": "<1-2 sentence reaction informed by TRIBE priors>", "shareProb": <0.0-1.0>},
    {"name": "Jordan", "age": 34, "archetype": "Skeptic Analyst", "reaction": "<1-2 sentence reaction informed by TRIBE priors>", "shareProb": <0.0-1.0>},
    {"name": "Sam", "age": 22, "archetype": "Viral Amplifier", "reaction": "<1-2 sentence reaction informed by TRIBE priors>", "shareProb": <0.0-1.0>},
    {"name": "Morgan", "age": 41, "archetype": "Thoughtful Engager", "reaction": "<1-2 sentence reaction informed by TRIBE priors>", "shareProb": <0.0-1.0>},
    {"name": "Casey", "age": 19, "archetype": "Trend Follower", "reaction": "<1-2 sentence reaction informed by TRIBE priors>", "shareProb": <0.0-1.0>}
  ],
  "swarmShareVelocity": <0.5-3.0>,
  "propagationFactor": <0.0-1.0>,
  "sentimentScore": <0.0-1.0>
}`,
  );
}

export async function runAutoResearchStage(
  tribeOutput: TribeOutput,
  miroFishOutput: MiroFishOutput,
  contentType: string,
  contentDescription?: string | null,
): Promise<AutoResearchOutput> {
  const avgShareProb = miroFishOutput.swarmPersonas.reduce((s, p) => s + p.shareProb, 0) / miroFishOutput.swarmPersonas.length;
  const bottleneck = [...tribeOutput.brainRegions]
    .filter(r => r.category === "attention" || r.category === "reward")
    .sort((a, b) => a.score - b.score)[0];
  const lowestPersona = [...miroFishOutput.swarmPersonas].sort((a, b) => a.shareProb - b.shareProb)[0];
  const contentContext = contentDescription
    ? `\n--- ORIGINAL CONTENT ANALYSIS ---\n${contentDescription}\n--- END ANALYSIS ---\n`
    : "";

  const contentContextInstruction = contentDescription
    ? `The original content analysis above is your primary creative brief. Every variant description and improvement must directly reference and rewrite specific elements identified in that analysis (e.g., specific hook type, CTA placement, visual structure, emotional approach, pacing).`
    : `No original content was provided. Generate conceptually strong variants for the given content type.`;

  return callJson<AutoResearchOutput>(
    `You are an LLM approximating the output schema of karpathy/autoresearch (autonomous experiment loop).
AutoResearch runs a program-driven hypothesis→score→select loop on GPU; you are providing an LLM-based
estimate of content variant rankings using prior stage pipeline metrics as the objective function
when the real Modal GPU service is unavailable. Return ONLY valid JSON.`,
    `Pipeline outputs — generate 3 ranked content optimization variants:
${contentContext}
TRIBE bottleneck: ${bottleneck?.name ?? "Prefrontal Cortex"} (score: ${bottleneck?.score ?? 50}/100)
MiroFish avg share prob: ${avgShareProb.toFixed(2)} | velocity: ${miroFishOutput.swarmShareVelocity.toFixed(2)}x
Lowest-converting persona: ${lowestPersona?.archetype ?? "Skeptic Analyst"} (shareProb: ${lowestPersona?.shareProb?.toFixed(2) ?? "0.40"})
Sentiment: ${miroFishOutput.sentimentScore.toFixed(2)} | Content type: ${contentType}

${contentContextInstruction}

CRITICAL INSTRUCTIONS FOR VARIANT DESCRIPTIONS:
- Each "description" must be a CONCRETE REWRITTEN VERSION of the original content concept — not a strategy label or abstract direction.
- Describe what the improved ad would actually SHOW, SAY, and FEEL: what appears on screen, what is heard/read, how it opens, how it closes, what the CTA is, and what emotional experience it creates.
- Reference specific elements from the original analysis by name (e.g., "Replace the slow product pan hook with a direct-to-camera line: 'This fixed my skin in 7 days'", not "Improve the hook").
- Each variant should target a different bottleneck (attention hook, emotional resonance, or CTA conversion).

CRITICAL INSTRUCTIONS FOR IMPROVEMENTS:
- Each improvement bullet must be specific to an identified element from the original content.
- Format: "[Action verb] the [specific element from analysis] [from X] to [specific Y]" (e.g., "Replace the static logo reveal at 0:02 with a kinetic text hook showing the product name mid-action", not "Add a hook").
- Do NOT use generic labels like "incorporate emotional storytelling" or "improve CTA placement" without specifying exactly what changes and how.

Return JSON:
{
  "contentVariants": [
    {
      "rank": 1,
      "description": "<concrete rewritten ad concept — what it shows, says, feels; reference specific original elements>",
      "score": <65-97>,
      "improvements": ["<specific element change 1 referencing original>", "<specific element change 2>", "<specific element change 3>"]
    },
    {
      "rank": 2,
      "description": "<concrete rewritten ad concept targeting a different bottleneck>",
      "score": <60-90>,
      "improvements": ["<specific element change 1>", "<specific element change 2>", "<specific element change 3>"]
    },
    {
      "rank": 3,
      "description": "<concrete rewritten ad concept with complementary approach>",
      "score": <55-85>,
      "improvements": ["<specific element change 1>", "<specific element change 2>", "<specific element change 3>"]
    }
  ],
  "optimizedViralityScore": <55-96>,
  "predictedCtr": <1.5-8.5>
}`,
  );
}

export async function runContentSummaryStage(
  contentType: string,
  url: string | null | undefined,
  tribeOutput: TribeOutput,
  miroFishOutput: MiroFishOutput,
  contentDescription?: string | null,
): Promise<ContentSummary> {
  let contentDesc: string;
  if (contentDescription) {
    contentDesc = `Content metadata:\n${contentDescription}\n\nURL: ${url ?? "not provided"} (type: ${contentType})`;
  } else if (url) {
    contentDesc = `URL: ${url} (type: ${contentType})`;
  } else {
    contentDesc = `Content type: ${contentType}`;
  }
  const dominantNetwork = tribeOutput.dominantNetwork;
  const sentiment = miroFishOutput.sentimentScore > 0.65 ? "positive" : miroFishOutput.sentimentScore > 0.4 ? "neutral" : "negative";

  return callJson<ContentSummary>(
    `You are a content analyst summarizing marketing content for a virality analysis report.
Based on the content type, URL (if provided), and neural analysis outputs, produce a structured plain-language summary.
Return ONLY valid JSON with no markdown.`,
    `Analyze this content and produce a structured summary:
${contentDesc}

Neural analysis context:
- Dominant brain network activated: ${dominantNetwork}
- Emotional valence: ${tribeOutput.emotionalValence.toFixed(2)} (0=negative, 1=positive)
- Attention score: ${tribeOutput.attentionScore.toFixed(2)}
- Audience sentiment signal: ${sentiment}

Return JSON with this exact schema:
{
  "topic": "<1-sentence description of what this content is about>",
  "hookType": "<one of: Pattern Interrupt | Curiosity Gap | Social Proof | Emotional Appeal | Controversy | Humor | Authority | Problem-Solution | Before-After | Visual Contrast | Sonic Hook | Story>",
  "format": "<one of: Talking Head | Demo / Walkthrough | Montage | Animation | Voiceover Spot | Static Ad | Carousel | Long-form Copy | Short-form Copy | Meme | Podcast Clip | UGC Style>",
  "tone": "<2-3 word descriptor, e.g. 'Upbeat & Aspirational', 'Educational & Authoritative', 'Humorous & Relatable', 'Urgent & Direct'>",
  "ctaDetected": <true|false>,
  "ctaText": "<detected CTA text or null>",
  "duration": "<estimated duration like '0:15', '0:30', '1:00', or null if not a time-based format>",
  "platform": "<best-fit platform or 'Multi-platform': TikTok | Instagram Reels | YouTube Shorts | YouTube | Facebook | LinkedIn | Twitter/X | Multi-platform>"
}`,
  );
}

function addScoreDeltasToVariants(
  variants: Array<{ rank: number; description: string; score: number; improvements: string[]; scoreDelta?: number }>,
  baseScore: number,
): Array<{ rank: number; description: string; score: number; improvements: string[]; scoreDelta: number }> {
  return variants.map((v) => ({
    ...v,
    scoreDelta: Math.round(Math.max(0, v.score - baseScore)),
  }));
}

export async function generateAIViralityAnalysis(
  contentType: string,
  url: string | null | undefined,
): Promise<ViralityAnalysisResult> {
  if (!openai) {
    const fallback = deterministicFallback(contentType);
    return {
      ...fallback,
      contentSummary: deterministicContentSummaryFallback(contentType),
      contentVariants: addScoreDeltasToVariants(fallback.contentVariants, fallback.neuralViralityScore),
    };
  }

  try {
    const contentDescription = url ? await fetchUrlMetadata(url).catch(() => null) : null;
    if (contentDescription) {
      console.log(`[AI-Virality] Fetched URL metadata for ${url}:`, contentDescription.slice(0, 200));
    }
    const tribeOutput = await runTribeStage(contentType, url, contentDescription);
    const miroFishOutput = await runMiroFishStage(tribeOutput, contentType);
    const [autoResearchOutput, contentSummary] = await Promise.all([
      runAutoResearchStage(tribeOutput, miroFishOutput, contentType, contentDescription),
      runContentSummaryStage(contentType, url, tribeOutput, miroFishOutput, contentDescription).catch(() => deterministicContentSummaryFallback(contentType)),
    ]);

    const avgShareProb = miroFishOutput.swarmPersonas.reduce((s, p) => s + p.shareProb, 0) / miroFishOutput.swarmPersonas.length;

    const neuralViralityScore = Math.round(
      autoResearchOutput.optimizedViralityScore * 0.40 +
      tribeOutput.attentionScore * 100 * 0.25 +
      tribeOutput.rewardActivation * 100 * 0.20 +
      miroFishOutput.propagationFactor * 100 * 0.15,
    );

    const finalScore = Math.min(99, Math.max(10, neuralViralityScore));

    return {
      neuralViralityScore: finalScore,
      predictedCtr: Math.round(autoResearchOutput.predictedCtr * 10) / 10,
      predictedShareVelocity: Math.round(miroFishOutput.swarmShareVelocity * 100) / 100,
      shareProbability: Math.round(avgShareProb * 100) / 100,
      viralityVelocity: Math.round(miroFishOutput.swarmShareVelocity * 100) / 100,
      sentimentScore: Math.round(miroFishOutput.sentimentScore * 100) / 100,
      brainRegions: tribeOutput.brainRegions,
      swarmPersonas: miroFishOutput.swarmPersonas,
      contentVariants: addScoreDeltasToVariants(autoResearchOutput.contentVariants, finalScore),
      tribeRawOutput: tribeOutput,
      miroFishRawOutput: miroFishOutput,
      contentSummary,
    };
  } catch (err) {
    console.error("AI pipeline error, using deterministic fallback:", err instanceof Error ? err.message : String(err));
    const fallback = deterministicFallback(contentType);
    return {
      ...fallback,
      contentSummary: deterministicContentSummaryFallback(contentType),
      contentVariants: addScoreDeltasToVariants(fallback.contentVariants, fallback.neuralViralityScore),
    };
  }
}

// ─── Vision Analysis ─────────────────────────────────────────────────────────

/**
 * Derive MIME type from enum content type + file extension.
 */
function mimeTypeFromEnum(contentTypeEnum: string, filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const extMap: Record<string, string> = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
    ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp",
    ".mp4": "video/mp4", ".mov": "video/quicktime", ".avi": "video/x-msvideo",
    ".webm": "video/webm", ".mkv": "video/x-matroska",
  };
  if (extMap[ext]) return extMap[ext];
  if (contentTypeEnum === "video") return "video/mp4";
  if (contentTypeEnum === "image") return "image/jpeg";
  return "application/octet-stream";
}

export async function analyzeContentWithVision(
  filePath: string,
  contentTypeEnum: string,
): Promise<string | null> {
  if (!openai) return null;
  if (!fs.existsSync(filePath)) return null;

  // contentTypeEnum is the stored enum value: "image" | "video" | "audio" | "url"
  const isVideo = contentTypeEnum === "video";
  const isImage = contentTypeEnum === "image";

  if (!isVideo && !isImage) return null;

  const VISION_PROMPT = `You are an expert advertising creative analyst. Analyze this ad content and produce a rich, structured creative brief that captures every detail needed to understand and improve this ad. Cover ALL of the following:

1. HOOK TYPE & OPENING STRATEGY: Describe exactly how the ad opens (first 1-3 seconds). Is it a talking head, text-on-screen, product reveal, problem/solution setup, shock/curiosity, testimonial, demo, or other? What is the opening line or visual beat?

2. SUBJECT & PRODUCT IDENTIFICATION: What product, service, or brand is being advertised? Describe the hero subject — person, object, or concept — in detail (appearance, role, how they/it is featured).

3. BRAND & LOGO ELEMENTS: Where and when do brand colors, logos, watermarks, or brand names appear? Describe their placement, size, and timing.

4. CTA (CALL TO ACTION): What is the exact CTA text or verbal instruction? Where does it appear (overlay, end card, verbal)? What position on screen and at what point in the content?

5. VISUAL HIERARCHY & COMPOSITION: Describe the layout. What element draws the eye first? How is text layered over video/image? What is foregrounded vs. backgrounded?

6. EMOTIONAL TRIGGERS: What emotions does this content attempt to evoke? List specific techniques: humor, fear, FOMO, aspiration, social proof, urgency, empathy, excitement, etc. How are they executed visually or verbally?

7. PLATFORM FORMAT SIGNALS: What platform is this optimized for (TikTok vertical, Instagram Reel, YouTube pre-roll, Facebook feed, etc.)? What is the aspect ratio? Are there platform-specific UI elements (captions, subtitles, native text styles)?

8. PRODUCTION QUALITY & STYLE: Is this UGC (user-generated content), polished studio production, screen recording, animation, or hybrid? Describe lighting, camera stability, editing pace, and any motion graphics.

9. PACING & STRUCTURE: Describe the pacing. How many cuts or scene changes? Is there a clear narrative arc (problem → solution → CTA)? What is the approximate rhythm (fast-cut, slow-burn, single-take)?

10. SPECIFIC IMPROVEMENT OPPORTUNITIES: Based on what you see, identify 2-3 specific, concrete weaknesses in the current execution (e.g., "the CTA appears only at the end with no urgency language", "the hook is a slow product pan with no verbal engagement").

Be extremely specific. Reference exact visual elements, text copy, timing, and composition details. This analysis is the creative brief for rewriting and improving the ad.`;

  try {
    if (isImage) {
      const imageBuffer = fs.readFileSync(filePath);
      const base64 = imageBuffer.toString("base64");
      const mimeType = mimeTypeFromEnum(contentTypeEnum, filePath);

      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        max_tokens: 1800,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: VISION_PROMPT },
              {
                type: "image_url",
                image_url: { url: `data:${mimeType};base64,${base64}`, detail: "high" },
              },
            ],
          },
        ],
      });

      return response.choices[0]?.message?.content?.trim() ?? null;
    }

    if (isVideo) {
      // Try to extract frames using ffmpeg — 5 evenly-spaced frames based on video duration
      let frames: string[] = [];

      try {
        const { spawnSync } = await import("child_process");
        const tmpDir = `/tmp/nv_frames_${Date.now()}`;
        fs.mkdirSync(tmpDir, { recursive: true });

        // Get video duration using execFile-style spawnSync (no shell interpolation)
        let duration = 0;
        try {
          const probeResult = spawnSync("ffprobe", [
            "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            filePath,
          ], { timeout: 10000, encoding: "utf8" });
          duration = parseFloat(probeResult.stdout?.trim() ?? "") || 0;
        } catch { /* ignore, fallback */ }

        if (duration > 0) {
          // Extract 5 evenly-spaced frames using timestamp-based seeking (arg-array, no shell)
          const frameCount = 5;
          const interval = duration / (frameCount + 1);
          for (let i = 1; i <= frameCount; i++) {
            const ts = (interval * i).toFixed(2);
            const outFile = path.join(tmpDir, `frame_${String(i).padStart(2, "0")}.jpg`);
            try {
              spawnSync("ffmpeg", [
                "-ss", ts,
                "-i", filePath,
                "-frames:v", "1",
                "-q:v", "2",
                outFile,
                "-y",
              ], { timeout: 15000 });
            } catch { /* skip this frame */ }
          }
        } else {
          // Fallback: extract first 5 frames if duration unknown
          const outPattern = path.join(tmpDir, "frame_%02d.jpg");
          spawnSync("ffmpeg", [
            "-i", filePath,
            "-frames:v", "5",
            "-q:v", "2",
            outPattern,
            "-y",
          ], { timeout: 30000 });
        }

        const frameFiles = fs.readdirSync(tmpDir).filter((f) => f.endsWith(".jpg")).sort();
        frames = frameFiles.map((f) => {
          const buf = fs.readFileSync(path.join(tmpDir, f));
          return buf.toString("base64");
        });

        // Cleanup (arg-array, no shell)
        try { spawnSync("rm", ["-rf", tmpDir]); } catch { /* ignore */ }
      } catch (ffmpegErr) {
        console.warn("[NeuralViral] ffmpeg frame extraction failed:", ffmpegErr instanceof Error ? ffmpegErr.message : String(ffmpegErr));
      }

      if (frames.length === 0) {
        // No frames extracted — return a minimal analysis without vision
        return null;
      }

      // Build message with multiple frames
      const imageContents = frames.slice(0, 5).map((b64) => ({
        type: "image_url" as const,
        image_url: { url: `data:image/jpeg;base64,${b64}`, detail: "low" as const },
      }));

      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        max_tokens: 1800,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `${VISION_PROMPT}\n\nThese are ${frames.length} key frames sampled from the video. Analyze the video as a whole based on these frames, inferring pacing and temporal structure from the sequence of frames.`,
              },
              ...imageContents,
            ],
          },
        ],
      });

      return response.choices[0]?.message?.content?.trim() ?? null;
    }
  } catch (err) {
    console.warn("[NeuralViral] Vision analysis GPT-4o call failed:", err instanceof Error ? err.message : String(err));
  }

  return null;
}
