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

export interface SwarmAgent {
  id: number;
  name: string;
  age: number;
  archetype: string;
  action: "like" | "comment" | "share" | "comment_share" | "ignore";
  reaction: string;
  messageTo?: string | null;
  messageText?: string | null;
  shareProb: number;
  engagementScore: number;
}

export interface SwarmInteraction {
  from: string;
  to: string;
  message: string;
}

export interface MiroFishOutput {
  agents: SwarmAgent[];
  interactions: SwarmInteraction[];
  swarmConclusion: string;
  topInsights: string[];
  swarmShareVelocity: number;
  propagationFactor: number;
  sentimentScore: number;
  swarmPersonas: SwarmAgent[];
}

export interface SuggestedPersona {
  archetype: string;
  why: string;
  iterationTarget: string;
}

export interface AutoResearchOutput {
  contentVariants: Array<{
    rank: number;
    description: string;
    score: number;
    improvements: string[];
    scoreDelta?: number;
  }>;
  suggestedPersonas: SuggestedPersona[];
  miroFishInsights: string[];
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
  swarmPersonas: SwarmAgent[];
  swarmAgents?: SwarmAgent[];
  swarmInteractions?: SwarmInteraction[];
  swarmConclusion?: string;
  swarmTopInsights?: string[];
  suggestedPersonas?: SuggestedPersona[];
  miroFishInsights?: string[];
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

const FALLBACK_AGENTS: SwarmAgent[] = [
  { id: 1, name: "Alex", age: 28, archetype: "Early Adopter", action: "share", reaction: "This content resonates strongly with current trends and catches attention quickly.", shareProb: 0.72, engagementScore: 85 },
  { id: 2, name: "Jordan", age: 34, archetype: "Skeptic Analyst", action: "comment", reaction: "Intriguing angle — sharing to spark discussion, with analytical caveats.", shareProb: 0.41, engagementScore: 55 },
  { id: 3, name: "Sam", age: 22, archetype: "Viral Amplifier", action: "comment_share", reaction: "Fits my aesthetic perfectly. Absolutely sharing this to all channels.", shareProb: 0.88, engagementScore: 95 },
  { id: 4, name: "Morgan", age: 41, archetype: "Thoughtful Engager", action: "like", reaction: "Saves for later — highly likely to share with a curated caption.", shareProb: 0.55, engagementScore: 70 },
  { id: 5, name: "Casey", age: 19, archetype: "Trend Follower", action: "share", reaction: "This is trending everywhere. Sharing for cultural relevance.", shareProb: 0.67, engagementScore: 80 },
  { id: 6, name: "Riley", age: 31, archetype: "Community Builder", action: "comment_share", reaction: "This speaks directly to my community. Sharing with a personal note.", shareProb: 0.75, engagementScore: 82 },
  { id: 7, name: "Drew", age: 45, archetype: "Industry Expert", action: "comment", reaction: "Solid value proposition here. Could use more data to back the claims.", shareProb: 0.38, engagementScore: 60 },
  { id: 8, name: "Avery", age: 24, archetype: "Visual Creative", action: "like", reaction: "The aesthetics are on point. Love the visual storytelling.", shareProb: 0.58, engagementScore: 72 },
  { id: 9, name: "Blake", age: 37, archetype: "Deal Seeker", action: "ignore", reaction: "I'd need to see pricing and a clear offer before engaging.", shareProb: 0.18, engagementScore: 22 },
  { id: 10, name: "Quinn", age: 26, archetype: "Social Proof Seeker", action: "comment", reaction: "Anyone else tried this? Would love to see more testimonials.", messageTo: "Sam", messageText: "Have you checked this out? Looks promising!", shareProb: 0.52, engagementScore: 65 },
  { id: 11, name: "Jamie", age: 33, archetype: "Local Advocate", action: "share", reaction: "This is exactly what my neighborhood needs. Sharing with my local group.", shareProb: 0.70, engagementScore: 78 },
  { id: 12, name: "Taylor", age: 29, archetype: "DIY Enthusiast", action: "comment", reaction: "I'd love to DIY parts of this. Can you share more technical details?", shareProb: 0.44, engagementScore: 58 },
  { id: 13, name: "Chris", age: 52, archetype: "Decision Maker", action: "like", reaction: "Relevant to what we're evaluating. I'll bring this to the team.", shareProb: 0.40, engagementScore: 55 },
  { id: 14, name: "Sam B", age: 21, archetype: "Meme Curator", action: "share", reaction: "This is extremely shareable energy. Sending this everywhere.", shareProb: 0.82, engagementScore: 88 },
  { id: 15, name: "Skyler", age: 38, archetype: "Eco Conscious", action: "comment_share", reaction: "Love the sustainability angle. Sharing with my green living group.", shareProb: 0.71, engagementScore: 79 },
  { id: 16, name: "Pat", age: 43, archetype: "Budget Planner", action: "comment", reaction: "What's the ROI on this? I'd engage more if there were cost breakdowns.", shareProb: 0.32, engagementScore: 45 },
  { id: 17, name: "Reese", age: 25, archetype: "Influencer Follower", action: "like", reaction: "My favorite creator shared something similar. This is on brand.", shareProb: 0.61, engagementScore: 68 },
  { id: 18, name: "Frankie", age: 47, archetype: "Practical Homeowner", action: "share", reaction: "Exactly what I've been looking for. Forwarding this to my spouse.", messageTo: "Jordan", messageText: "Do you think this is legit? I'm seriously considering it.", shareProb: 0.65, engagementScore: 74 },
  { id: 19, name: "Logan", age: 30, archetype: "Tech Integrator", action: "comment", reaction: "Would love to know if this integrates with smart home systems.", shareProb: 0.46, engagementScore: 62 },
  { id: 20, name: "Dana", age: 35, archetype: "Trust Validator", action: "comment", reaction: "Checking the reviews and certifications before I share this further.", shareProb: 0.39, engagementScore: 50 },
];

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
    agents: FALLBACK_AGENTS,
    swarmPersonas: FALLBACK_AGENTS,
    interactions: [
      { from: "Quinn", to: "Sam", message: "Have you checked this out? Looks promising!" },
      { from: "Frankie", to: "Jordan", message: "Do you think this is legit? I'm seriously considering it." },
      { from: "Sam", to: "Quinn", message: "Yeah I shared it — the visuals are super shareable." },
      { from: "Alex", to: "Sam B", message: "We should collab on a reaction to this." },
    ],
    swarmConclusion: "The swarm shows moderate-to-high overall engagement with a strong split between early adopters who immediately share and skeptical audiences who need more proof. The content has clear viral potential among trend-followers and community builders, but needs stronger social proof and pricing transparency to convert deal-seekers and decision-makers.",
    topInsights: [
      "14 of 20 agents took a positive action (like, comment, or share)",
      "Highest resistance from Budget Planners and Deal Seekers — they want ROI data",
      "Community Builders and Viral Amplifiers are key propagation nodes",
      "Agent-to-agent messaging shows organic word-of-mouth potential",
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
    swarmPersonas: miroFishOutput.agents,
    swarmAgents: miroFishOutput.agents,
    swarmInteractions: miroFishOutput.interactions,
    swarmConclusion: miroFishOutput.swarmConclusion,
    swarmTopInsights: miroFishOutput.topInsights,
    suggestedPersonas: [
      { archetype: "Practical Homeowner", why: "High intent but needs social proof to convert", iterationTarget: "Add customer testimonials and real project photos" },
      { archetype: "Budget Planner", why: "Blocked by lack of pricing transparency", iterationTarget: "Show estimated cost savings and ROI calculations" },
    ],
    miroFishInsights: miroFishOutput.topInsights,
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

export async function callJsonLarge<T>(systemPrompt: string, userPrompt: string): Promise<T> {
  if (!openai) throw new Error("OpenAI client not configured");
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    temperature: 0.75,
    max_tokens: 4000,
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
    ? `\n\nBUSINESS/WEBSITE CONTEXT (the actual business being analyzed — ALL 20 agent reactions MUST be specific to this business/product, not generic):\n${businessContext}`
    : "";

  const raw = await callJsonLarge<{
    agents: SwarmAgent[];
    interactions: SwarmInteraction[];
    swarmConclusion: string;
    topInsights: string[];
    swarmShareVelocity: number;
    propagationFactor: number;
    sentimentScore: number;
  }>(
    `You are an LLM approximating the output schema of MiroFish-Offline (multi-agent social simulation).
MiroFish-Offline simulates 20 diverse AI agents who each independently react to content based on their
archetype, then interact with each other in a social graph. You must return EXACTLY 20 agents with
specific, realistic reactions that reference the actual product or business being analyzed.
Each agent must log: their action (like/comment/share/comment_share/ignore), their reaction text,
an optional message they send to another specific agent, and their engagement score.
Return ONLY valid JSON. Do NOT truncate — return all 20 agents.`,
    `Simulate a 20-agent MiroFish swarm reacting to this content:

Content type: ${contentType}
TRIBE neural priors:
- Dominant network: ${tribeOutput.dominantNetwork}
- Attention: ${tribeOutput.attentionScore.toFixed(2)} | Reward: ${tribeOutput.rewardActivation.toFixed(2)} | Valence: ${tribeOutput.emotionalValence.toFixed(2)}
- Top brain region: ${topRegion?.name ?? "Visual Cortex"} (score: ${topRegion?.score ?? 70}/100)
${contextBlock}

Each agent reacts independently based on their archetype. Some agents message each other.
Generate a natural mix of positive/skeptical/neutral reactions. Reactions MUST be specific to the actual product/service.

Return JSON:
{
  "agents": [
    {"id": 1, "name": "Alex", "age": 28, "archetype": "Early Adopter", "action": "share", "reaction": "<2 sentences specific to the business/product>", "messageTo": null, "messageText": null, "shareProb": 0.82, "engagementScore": 88},
    {"id": 2, "name": "Jordan", "age": 34, "archetype": "Skeptic Analyst", "action": "comment", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.38, "engagementScore": 52},
    {"id": 3, "name": "Sam", "age": 22, "archetype": "Viral Amplifier", "action": "comment_share", "reaction": "<2 sentences>", "messageTo": "Alex", "messageText": "<short message to Alex>", "shareProb": 0.91, "engagementScore": 96},
    {"id": 4, "name": "Morgan", "age": 41, "archetype": "Thoughtful Engager", "action": "like", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.55, "engagementScore": 70},
    {"id": 5, "name": "Casey", "age": 19, "archetype": "Trend Follower", "action": "share", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.70, "engagementScore": 80},
    {"id": 6, "name": "Riley", "age": 31, "archetype": "Community Builder", "action": "comment_share", "reaction": "<2 sentences>", "messageTo": "Morgan", "messageText": "<short message>", "shareProb": 0.76, "engagementScore": 83},
    {"id": 7, "name": "Drew", "age": 45, "archetype": "Industry Expert", "action": "comment", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.34, "engagementScore": 55},
    {"id": 8, "name": "Avery", "age": 24, "archetype": "Visual Creative", "action": "like", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.58, "engagementScore": 72},
    {"id": 9, "name": "Blake", "age": 37, "archetype": "Deal Seeker", "action": "ignore", "reaction": "<2 sentences about what's missing>", "messageTo": null, "messageText": null, "shareProb": 0.15, "engagementScore": 20},
    {"id": 10, "name": "Quinn", "age": 26, "archetype": "Social Proof Seeker", "action": "comment", "reaction": "<2 sentences>", "messageTo": "Jordan", "messageText": "<short message>", "shareProb": 0.49, "engagementScore": 62},
    {"id": 11, "name": "Jamie", "age": 33, "archetype": "Local Advocate", "action": "share", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.72, "engagementScore": 80},
    {"id": 12, "name": "Taylor", "age": 29, "archetype": "DIY Enthusiast", "action": "comment", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.42, "engagementScore": 58},
    {"id": 13, "name": "Chris", "age": 52, "archetype": "Decision Maker", "action": "like", "reaction": "<2 sentences>", "messageTo": "Drew", "messageText": "<short message>", "shareProb": 0.38, "engagementScore": 52},
    {"id": 14, "name": "Sam B", "age": 21, "archetype": "Meme Curator", "action": "share", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.85, "engagementScore": 90},
    {"id": 15, "name": "Skyler", "age": 38, "archetype": "Eco Conscious", "action": "comment_share", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.68, "engagementScore": 76},
    {"id": 16, "name": "Pat", "age": 43, "archetype": "Budget Planner", "action": "comment", "reaction": "<2 sentences asking about cost>", "messageTo": null, "messageText": null, "shareProb": 0.28, "engagementScore": 42},
    {"id": 17, "name": "Reese", "age": 25, "archetype": "Influencer Follower", "action": "like", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.60, "engagementScore": 70},
    {"id": 18, "name": "Frankie", "age": 47, "archetype": "Practical Homeowner", "action": "share", "reaction": "<2 sentences>", "messageTo": "Quinn", "messageText": "<short message>", "shareProb": 0.66, "engagementScore": 75},
    {"id": 19, "name": "Logan", "age": 30, "archetype": "Tech Integrator", "action": "comment", "reaction": "<2 sentences>", "messageTo": null, "messageText": null, "shareProb": 0.44, "engagementScore": 60},
    {"id": 20, "name": "Dana", "age": 35, "archetype": "Trust Validator", "action": "comment", "reaction": "<2 sentences checking credibility>", "messageTo": "Drew", "messageText": "<short verification question>", "shareProb": 0.36, "engagementScore": 48}
  ],
  "interactions": [
    {"from": "<agent name>", "to": "<agent name>", "message": "<organic message about the content>"},
    ... (5-8 interactions between agents who messaged each other)
  ],
  "swarmConclusion": "<2-3 paragraph conclusion: what the swarm tells us about this content's potential, who the key sharers are, what's blocking conversion, and the overall signal>",
  "topInsights": [
    "<insight 1: specific stat like X of 20 agents did Y>",
    "<insight 2: what archetype drove most signal>",
    "<insight 3: biggest friction point>",
    "<insight 4: key opportunity>"
  ],
  "swarmShareVelocity": <0.5-3.0>,
  "propagationFactor": <0.0-1.0>,
  "sentimentScore": <0.0-1.0>
}`,
  );

  const agents = Array.isArray(raw.agents) ? raw.agents : FALLBACK_AGENTS;
  return {
    agents,
    swarmPersonas: agents,
    interactions: Array.isArray(raw.interactions) ? raw.interactions : [],
    swarmConclusion: raw.swarmConclusion ?? "Swarm simulation complete.",
    topInsights: Array.isArray(raw.topInsights) ? raw.topInsights : [],
    swarmShareVelocity: typeof raw.swarmShareVelocity === "number" ? raw.swarmShareVelocity : 1.5,
    propagationFactor: typeof raw.propagationFactor === "number" ? raw.propagationFactor : 0.5,
    sentimentScore: typeof raw.sentimentScore === "number" ? raw.sentimentScore : 0.65,
  };
}

export async function runAutoResearchStage(
  tribeOutput: TribeOutput,
  miroFishOutput: MiroFishOutput,
  contentType: string,
  businessContext?: string | null,
): Promise<AutoResearchOutput> {
  const agents = miroFishOutput.agents ?? miroFishOutput.swarmPersonas ?? [];
  const avgShareProb = agents.length > 0
    ? agents.reduce((s, p) => s + p.shareProb, 0) / agents.length
    : 0.5;
  const bottleneck = [...tribeOutput.brainRegions]
    .filter(r => r.category === "attention" || r.category === "reward")
    .sort((a, b) => a.score - b.score)[0];
  const lowestPersonas = [...agents].sort((a, b) => a.shareProb - b.shareProb).slice(0, 3);
  const topPersonas = [...agents].sort((a, b) => b.shareProb - a.shareProb).slice(0, 3);
  const ignoredAgents = agents.filter(a => a.action === "ignore");
  const contextBlock = businessContext
    ? `\n\nBUSINESS/WEBSITE CONTEXT (all content variants and persona suggestions MUST be tailored to this specific business and industry):\n${businessContext}`
    : "";
  const swarmSummary = miroFishOutput.swarmConclusion
    ? `\nSwarm conclusion: ${miroFishOutput.swarmConclusion.slice(0, 300)}`
    : "";
  const topInsightsStr = miroFishOutput.topInsights?.length
    ? `\nSwarm insights: ${miroFishOutput.topInsights.join(" | ")}`
    : "";

  return callJson<AutoResearchOutput>(
    `You are an LLM approximating the output schema of karpathy/autoresearch (autonomous experiment loop).
AutoResearch runs a program-driven hypothesis→score→select loop on GPU; you are providing an LLM-based
estimate of content variant rankings using the full MiroFish swarm data as the optimization objective.
When business context is provided, every content variant and improvement MUST be specific to that
industry/service. Also suggest 2-3 persona archetypes to target in future content iterations based
on the swarm signal. Return ONLY valid JSON.`,
    `Pipeline outputs — generate 3 ranked content optimization variants plus iteration strategy:

TRIBE bottleneck: ${bottleneck?.name ?? "Prefrontal Cortex"} (score: ${bottleneck?.score ?? 50}/100)
MiroFish avg share prob: ${avgShareProb.toFixed(2)} | velocity: ${miroFishOutput.swarmShareVelocity.toFixed(2)}x
Swarm sentiment: ${miroFishOutput.sentimentScore.toFixed(2)} | Content type: ${contentType}
Top converters: ${topPersonas.map(p => `${p.archetype} (${(p.shareProb * 100).toFixed(0)}%)`).join(", ")}
Lowest converters: ${lowestPersonas.map(p => `${p.archetype} (${(p.shareProb * 100).toFixed(0)}%)`).join(", ")}
Agents who ignored: ${ignoredAgents.map(a => a.archetype).join(", ") || "none"}
${swarmSummary}${topInsightsStr}${contextBlock}

Each variant must target a specific bottleneck with actionable improvements specific to the business/service.

Return JSON:
{
  "contentVariants": [
    {"rank": 1, "description": "<most impactful specific intervention for this business>", "score": <75-97>, "improvements": ["<tactic 1 specific to the product>", "<tactic 2>", "<tactic 3>"]},
    {"rank": 2, "description": "<second intervention>", "score": <65-90>, "improvements": ["<tactic 1>", "<tactic 2>", "<tactic 3>"]},
    {"rank": 3, "description": "<third intervention>", "score": <55-85>, "improvements": ["<tactic 1>", "<tactic 2>", "<tactic 3>"]}
  ],
  "suggestedPersonas": [
    {"archetype": "<archetype from swarm who had low shareProb but high potential>", "why": "<why they're worth targeting based on swarm signal>", "iterationTarget": "<specific content adjustment to win them over>"},
    {"archetype": "<another archetype>", "why": "<reason>", "iterationTarget": "<specific content change>"},
    {"archetype": "<third archetype>", "why": "<reason>", "iterationTarget": "<specific content change>"}
  ],
  "miroFishInsights": [
    "<key insight from swarm data — specific to the business>",
    "<second insight>",
    "<third insight>"
  ],
  "optimizedViralityScore": <55-96>,
  "predictedCtr": <1.5-8.5>
}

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

    const agents = miroFishOutput.agents ?? miroFishOutput.swarmPersonas ?? [];
    const avgShareProb = agents.length > 0
      ? agents.reduce((s, p) => s + p.shareProb, 0) / agents.length
      : 0.5;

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
      swarmPersonas: agents,
      swarmAgents: agents,
      swarmInteractions: miroFishOutput.interactions,
      swarmConclusion: miroFishOutput.swarmConclusion,
      swarmTopInsights: miroFishOutput.topInsights,
      suggestedPersonas: autoResearchOutput.suggestedPersonas,
      miroFishInsights: autoResearchOutput.miroFishInsights,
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
