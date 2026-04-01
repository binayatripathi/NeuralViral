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
  businessContext?: string | null,
): Promise<TribeOutput> {
  const contentDesc = url ? `URL: ${url} (type: ${contentType})` : `Content type: ${contentType}`;
  const contextBlock = businessContext
    ? `\n\nBUSINESS/WEBSITE CONTEXT (scraped from the URL — use this to understand what the content is about):\n${businessContext}`
    : "";
  return callJson<TribeOutput>(
    `You are an LLM approximating the output schema of TRIBE v2 (Meta FAIR brain encoding model).
TRIBE v2 maps visual/video content to predicted fMRI brain region activation scores; you are providing
an LLM-based estimate of those scores based on content semantics when the real Modal GPU service is
unavailable. When business/website context is provided, use it to understand the actual industry,
services, and audience — do NOT ignore it. Return ONLY valid JSON.`,
    `Estimate brain region activation scores for this content:
${contentDesc}${contextBlock}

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

export async function runMiroFishStage(
  tribeOutput: TribeOutput,
  contentType: string,
  businessContext?: string | null,
): Promise<MiroFishOutput> {
  const topRegion = [...tribeOutput.brainRegions].sort((a, b) => b.score - a.score)[0];
  const contextBlock = businessContext
    ? `\n\nBUSINESS/WEBSITE CONTEXT (the actual business being analyzed — personas must react to THIS specific business/service):\n${businessContext}`
    : "";
  return callJson<MiroFishOutput>(
    `You are an LLM approximating the output schema of MiroFish-Offline (multi-agent social simulation).
MiroFish-Offline runs a Director→Coordinator→Executor→Critic agent loop with a Neo4j social graph;
you are providing an LLM-based estimate of those outputs using prior stage scores as weights
when the real Modal GPU service is unavailable. When business context is provided, all persona
reactions MUST specifically reference the actual business type, industry, and services described —
not generic content. Return ONLY valid JSON.`,
    `Given these prior stage scores, estimate social simulation outputs for ${contentType} content:

TRIBE priors:
- Dominant network: ${tribeOutput.dominantNetwork}
- Attention score: ${tribeOutput.attentionScore.toFixed(2)}
- Reward activation: ${tribeOutput.rewardActivation.toFixed(2)}
- Emotional valence: ${tribeOutput.emotionalValence.toFixed(2)}
- Top activated region: ${topRegion?.name ?? "Visual Cortex"} (score: ${topRegion?.score ?? 70})
${contextBlock}

Use these priors AND the business context to bias each persona's reaction and share probability realistically.
Persona reactions must mention the specific business, industry, or services — not generic marketing language.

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
  businessContext?: string | null,
): Promise<AutoResearchOutput> {
  const avgShareProb = miroFishOutput.swarmPersonas.reduce((s, p) => s + p.shareProb, 0) / miroFishOutput.swarmPersonas.length;
  const bottleneck = [...tribeOutput.brainRegions]
    .filter(r => r.category === "attention" || r.category === "reward")
    .sort((a, b) => a.score - b.score)[0];
  const lowestPersona = [...miroFishOutput.swarmPersonas].sort((a, b) => a.shareProb - b.shareProb)[0];
  const contextBlock = businessContext
    ? `\n\nBUSINESS/WEBSITE CONTEXT (all content variants MUST be tailored to this specific business and industry):\n${businessContext}`
    : "";

  return callJson<AutoResearchOutput>(
    `You are an LLM approximating the output schema of karpathy/autoresearch (autonomous experiment loop).
AutoResearch runs a program-driven hypothesis→score→select loop on GPU; you are providing an LLM-based
estimate of content variant rankings using prior stage pipeline metrics as the objective function
when the real Modal GPU service is unavailable. When business context is provided, every content
variant and improvement suggestion MUST be specific to that industry, product, or service — not
generic marketing advice. Return ONLY valid JSON.`,
    `Pipeline outputs — generate 3 ranked content optimization variants:

TRIBE bottleneck: ${bottleneck?.name ?? "Prefrontal Cortex"} (score: ${bottleneck?.score ?? 50}/100)
MiroFish avg share prob: ${avgShareProb.toFixed(2)} | velocity: ${miroFishOutput.swarmShareVelocity.toFixed(2)}x
Lowest-converting persona: ${lowestPersona?.archetype ?? "Skeptic Analyst"} (shareProb: ${lowestPersona?.shareProb?.toFixed(2) ?? "0.40"})
Sentiment: ${miroFishOutput.sentimentScore.toFixed(2)} | Content type: ${contentType}
${contextBlock}

Each variant should target a specific bottleneck. Make improvements concrete and actionable.
If business context is provided, tie every improvement to that specific industry/service (e.g., for an electrician: "Show a before/after of an electrical panel upgrade", not generic advice).

Return JSON:
{
  "contentVariants": [
    {
      "rank": 1,
      "description": "<specific high-impact intervention>",
      "score": <65-97>,
      "improvements": ["<concrete tactic 1>", "<concrete tactic 2>", "<concrete tactic 3>"]
    },
    {
      "rank": 2,
      "description": "<specific mid-impact intervention>",
      "score": <60-90>,
      "improvements": ["<concrete tactic 1>", "<concrete tactic 2>", "<concrete tactic 3>"]
    },
    {
      "rank": 3,
      "description": "<specific complementary intervention>",
      "score": <55-85>,
      "improvements": ["<concrete tactic 1>", "<concrete tactic 2>", "<concrete tactic 3>"]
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
  businessContext?: string | null,
): Promise<ContentSummary> {
  const contentDesc = url ? `URL: ${url} (type: ${contentType})` : `Content type: ${contentType}`;
  const dominantNetwork = tribeOutput.dominantNetwork;
  const sentiment = miroFishOutput.sentimentScore > 0.65 ? "positive" : miroFishOutput.sentimentScore > 0.4 ? "neutral" : "negative";
  const contextBlock = businessContext
    ? `\n\nBUSINESS/WEBSITE CONTEXT (use this as the primary source to describe what this content is about):\n${businessContext}`
    : "";

  return callJson<ContentSummary>(
    `You are a content analyst summarizing marketing content for a virality analysis report.
Based on the content type, URL (if provided), scraped website context, and neural analysis outputs,
produce a structured plain-language summary. The "topic" field MUST accurately describe the actual
business, product, or service — not a generic description. If business context is provided, use it
as the ground truth for what this content is about. Return ONLY valid JSON with no markdown.`,
    `Analyze this content and produce a structured summary:
${contentDesc}${contextBlock}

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
  businessContext?: string | null,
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
    const tribeOutput = await runTribeStage(contentType, url, businessContext);
    const miroFishOutput = await runMiroFishStage(tribeOutput, contentType, businessContext);
    const [autoResearchOutput, contentSummary] = await Promise.all([
      runAutoResearchStage(tribeOutput, miroFishOutput, contentType, businessContext),
      runContentSummaryStage(contentType, url, tribeOutput, miroFishOutput, businessContext).catch(() => deterministicContentSummaryFallback(contentType)),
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
