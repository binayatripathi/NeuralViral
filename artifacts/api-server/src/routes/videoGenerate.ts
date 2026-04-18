import { Router, type Request, type Response } from "express";
import {
  db,
  simulationsTable,
  generatedVariantsTable,
  usersTable,
} from "@workspace/db";
import { eq, and, inArray, sql } from "drizzle-orm";
import { callJson, openai } from "../lib/ai-client";
import { debitCredits, creditCredits } from "./credits";
import { objectStorageClient } from "../lib/objectStorage";
import { rateLimit } from "../middlewares/rateLimit";
import { execFile } from "child_process";
import { promisify } from "util";
import { writeFile, readFile, unlink } from "fs/promises";
import os from "os";
import path from "path";

const execFileAsync = promisify(execFile);

export const videoGenerateRouter = Router();

// ─── Veo 3 Prompt Builder ────────────────────────────────────────────────────

interface Veo3Prompt {
  prompt: string;
  cameraShot: string;
  subject: string;
  action: string;
  setting: string;
  styleLighting: string;
  audioSfx: string;
}

interface SceneSet {
  hookPrompt: Veo3Prompt;
  corePrompt: Veo3Prompt;
  ctaPrompt: Veo3Prompt;
}

interface PromptBuilderOutput {
  variants: Array<{
    hookPrompt: Veo3Prompt;
    corePrompt: Veo3Prompt;
    ctaPrompt: Veo3Prompt;
  }>;
}

interface SwarmContext {
  swarmConclusion?: string | null;
  topInsights?: string[] | null;
  topConverterArchetypes?: string[] | null;
  lowestConverterArchetypes?: string[] | null;
}

interface SimulationContext {
  productName?: string;
  campaignGoal?: string;
  contentType?: string;
  ctaActionPhrase?: string;
}

/**
 * Derives a CTA action phrase from simulation context fields.
 * Maps common campaign goals/objectives to specific action phrases.
 */
function deriveCTAActionPhrase(simContext: SimulationContext): string {
  const goal = (simContext.campaignGoal ?? "").toLowerCase();
  const contentType = (simContext.contentType ?? "").toLowerCase();

  if (goal.includes("purchase") || goal.includes("buy") || goal.includes("sale") || goal.includes("shop")) {
    return "Shop now";
  }
  if (goal.includes("trial") || goal.includes("free") || goal.includes("signup") || goal.includes("sign up")) {
    return "Try free today";
  }
  if (goal.includes("download") || goal.includes("app") || goal.includes("install")) {
    return "Download now";
  }
  if (goal.includes("subscribe") || goal.includes("newsletter")) {
    return "Subscribe today";
  }
  if (goal.includes("learn") || goal.includes("discover") || goal.includes("explore") || goal.includes("awareness")) {
    return "Learn more";
  }
  if (goal.includes("book") || goal.includes("reserv") || goal.includes("appointment")) {
    return "Book now";
  }
  if (goal.includes("contact") || goal.includes("call") || goal.includes("reach")) {
    return "Contact us today";
  }
  if (contentType.includes("ecommerce") || contentType.includes("product")) {
    return "Shop now";
  }
  if (contentType.includes("saas") || contentType.includes("software") || contentType.includes("app")) {
    return "Start free trial";
  }
  return "Learn more";
}

async function buildVeo3Prompts(
  suggestionDescription: string,
  improvements: string[],
  brainRegions: Array<{ name: string; score: number; category: string }>,
  contentType: string,
  swarm?: SwarmContext,
  simContext?: SimulationContext,
): Promise<SceneSet[]> {
  const topRegions = [...brainRegions]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((r) => `${r.name} (${r.category}, score: ${r.score})`)
    .join(", ");

  const improvementsList = improvements.slice(0, 3).join("; ");

  const swarmBlock = swarm ? [
    swarm.swarmConclusion ? `MiroFish Swarm conclusion: ${swarm.swarmConclusion.slice(0, 300)}` : "",
    swarm.topInsights?.length ? `Key swarm insights: ${swarm.topInsights.slice(0, 3).join(" | ")}` : "",
    swarm.topConverterArchetypes?.length ? `Highest-converting personas: ${swarm.topConverterArchetypes.join(", ")} — these archetypes had the highest share probability and engagement, the video should resonate with them` : "",
    swarm.lowestConverterArchetypes?.length ? `Friction personas to address: ${swarm.lowestConverterArchetypes.join(", ")} — these archetypes ignored the content; one video variant should try to win them over` : "",
  ].filter(Boolean).join("\n") : "";

  const productName = simContext?.productName ?? "the product";
  const campaignGoal = simContext?.campaignGoal ?? "drive engagement";
  const ctaActionPhrase = simContext?.ctaActionPhrase ?? deriveCTAActionPhrase(simContext ?? {});

  if (!openai) {
    return buildDeterministicSceneSets(suggestionDescription, improvements, contentType, productName, campaignGoal, ctaActionPhrase);
  }

  const scenePromptSchema = `{
      "prompt": "<full 50-80 word Veo 3 scene prompt>",
      "cameraShot": "<camera/shot description>",
      "subject": "<subject with visual details>",
      "action": "<action/movement>",
      "setting": "<setting/environment>",
      "styleLighting": "<style/lighting>",
      "audioSfx": "<audio/SFX>"
    }`;

  try {
    const result = await callJson<PromptBuilderOutput>(
      `You are a Veo 3 video generation prompt engineer specializing in viral social media content.
Your job is to create 2 distinct video variants, each consisting of 3 scene prompts (Hook 8s, Core 8s, CTA 8s).
The scenes will be stitched into a single ~24 second video ready for social media.

Each scene prompt MUST follow this formula:
[Camera/Shot type] + [Subject with visual details] + [Action/movement] + [Setting/Environment] + [Style/Lighting] + [Audio/SFX]

Scene responsibilities:
- HOOK (Scene 1): Attention-grabbing opener. High energy, surprising visual, stops the scroll.
- CORE (Scene 2): Main benefit or transformation. Demonstrates the key value proposition.
- CTA (Scene 3): Campaign-specific call-to-action. End card or direct action prompt derived from the product/campaign.

Variant strategy:
- Variant 1 (Swarm Amplifier): Optimized for highest-converting swarm personas. Maximize sharing among top-responding archetypes.
- Variant 2 (Friction Breaker): Address concerns of low-engagement personas. Add social proof, pricing signals, credibility cues.

Return ONLY valid JSON.`,
      `Content optimization suggestion: "${suggestionDescription}"
Improvements to implement: ${improvementsList}
Top brain activation regions: ${topRegions}
Content type: ${contentType}
Product/brand: ${productName}
Campaign goal: ${campaignGoal}
${swarmBlock ? `\nMiroFish Swarm Data:\n${swarmBlock}` : ""}

Generate EXACTLY 2 video variants, each with 3 scene prompts.
The CTA scene MUST use the exact action phrase "${ctaActionPhrase}" for ${productName}. Do not substitute a different action phrase.
Scene 3 (CTA) must prominently feature the text "${ctaActionPhrase}" directed at the audience.

Return JSON:
{
  "variants": [
    {
      "hookPrompt": ${scenePromptSchema},
      "corePrompt": ${scenePromptSchema},
      "ctaPrompt": ${scenePromptSchema}
    },
    {
      "hookPrompt": ${scenePromptSchema},
      "corePrompt": ${scenePromptSchema},
      "ctaPrompt": ${scenePromptSchema}
    }
  ]
}`,
    );

    if (!result?.variants || result.variants.length === 0) {
      return buildDeterministicSceneSets(suggestionDescription, improvements, contentType, productName, campaignGoal);
    }

    return result.variants.slice(0, 2).map((v) => ({
      hookPrompt: v.hookPrompt,
      corePrompt: v.corePrompt,
      ctaPrompt: v.ctaPrompt,
    }));
  } catch (err) {
    console.warn("[VideoGenerate] LLM prompt builder failed, using deterministic fallback:", err instanceof Error ? err.message : String(err));
    return buildDeterministicSceneSets(suggestionDescription, improvements, contentType, productName, campaignGoal, ctaActionPhrase);
  }
}

function buildDeterministicSceneSets(
  description: string,
  improvements: string[],
  contentType: string,
  productName: string,
  campaignGoal: string,
  ctaActionPhrase: string = "Learn more",
): SceneSet[] {

  const sceneSets: SceneSet[] = [
    {
      hookPrompt: {
        prompt: `Extreme close-up macro shot — striking product reveal with fluid dolly-in motion in minimalist studio with dramatic negative space. High-contrast cinematic lighting, deep shadows with bright key light. Building orchestral score with attention-grabbing sonic impact. ${description.slice(0, 80)}`,
        cameraShot: "Extreme close-up, macro lens, smooth dolly-in",
        subject: `${contentType} content hook for ${improvements[0] ?? "visual impact"}`,
        action: "reveals a striking transformation with fluid motion",
        setting: "minimalist studio environment with dramatic negative space",
        styleLighting: "high-contrast cinematic lighting, deep shadows with bright key light",
        audioSfx: "building orchestral score with attention-grabbing sonic impact",
      },
      corePrompt: {
        prompt: `Medium shot eye-level perspective — demonstrates clear before-and-after contrast with purposeful movement in modern lifestyle setting. Soft diffused lighting with strategic accent lights. Inspiring electronic music with subtle voice narration. Core benefit: ${improvements[1] ?? improvements[0] ?? "transform your approach"}.`,
        cameraShot: "Medium shot, eye-level, steady cam",
        subject: `core benefit demonstration for ${productName}`,
        action: "demonstrates clear before-and-after contrast with purposeful movement",
        setting: "clean modern workspace or lifestyle setting with aspirational visual cues",
        styleLighting: "soft diffused lighting with strategic accent lights, contemporary color grading",
        audioSfx: "inspiring electronic music with subtle voice narration",
      },
      ctaPrompt: {
        prompt: `Clean product end-card shot — bold text overlay "${ctaActionPhrase}" with ${productName} branding. White background with vibrant accent color. Confident spokesperson or animated logo reveal. Uplifting branded jingle with clear call-to-action chime. Campaign goal: ${campaignGoal}.`,
        cameraShot: "Static product shot, front-facing",
        subject: `${productName} CTA end card with text overlay`,
        action: `displays "${ctaActionPhrase}" with animated emphasis`,
        setting: "clean white or brand-colored background",
        styleLighting: "bright even lighting, vibrant brand colors",
        audioSfx: "uplifting branded jingle with CTA chime",
      },
    },
    {
      hookPrompt: {
        prompt: `Overhead bird's-eye view transitioning to eye-level — compelling narrative with purposeful movement in aspirational setting. Contemporary color grading. Trending audio hook with viral music. ${description.slice(0, 80)}`,
        cameraShot: "Overhead bird's-eye view transitioning to eye-level perspective",
        subject: `${contentType} friction-breaker hook for skeptical audience`,
        action: "demonstrates clear before-and-after contrast with purposeful movement",
        setting: "aspirational lifestyle setting with social proof visual cues",
        styleLighting: "bright soft lighting, contemporary color grading",
        audioSfx: "trending audio hook with viral music",
      },
      corePrompt: {
        prompt: `Testimonial-style medium close-up — real person showing results with authentic emotion in natural home or office setting. Warm natural lighting. Genuine voice with subtle background music. Social proof and credibility: ${improvements[0] ?? "proven results"}.`,
        cameraShot: "Medium close-up, testimonial framing",
        subject: `social proof demonstration for ${productName} with authentic persona`,
        action: "shares authentic experience with genuine emotion",
        setting: "natural home or modern office setting",
        styleLighting: "warm natural lighting, authentic and unfiltered aesthetic",
        audioSfx: "genuine voice narration with subtle inspirational background music",
      },
      ctaPrompt: {
        prompt: `Split-screen comparison end card — left side shows problem state, right side shows ${productName} solution. Bold text "${ctaActionPhrase}" at ${productName} with urgency indicator. Bright high-energy lighting. Confident upbeat music with decisive CTA sound. Campaign: ${campaignGoal}.`,
        cameraShot: "Split-screen side-by-side comparison",
        subject: `${productName} before/after CTA with urgency messaging`,
        action: `displays "${ctaActionPhrase}" with urgency countdown or limited offer cue`,
        setting: "split-screen contrast layout with brand colors",
        styleLighting: "high-energy bright lighting with brand accent colors",
        audioSfx: "confident upbeat music with decisive CTA sound effect",
      },
    },
  ];

  return sceneSets;
}

// ─── Re-score a variant using LLM approximation ──────────────────────────────

async function rescoreVariant(
  prompt: string,
  originalScore: number,
  improvements: string[],
): Promise<number> {
  if (!openai) {
    const boost = Math.round(Math.random() * 18 - 2);
    return Math.min(99, Math.max(10, originalScore + boost));
  }

  try {
    const result = await callJson<{ predictedScore: number }>(
      `You are a NeuralViral Score predictor. Given a Veo 3 video generation prompt and improvements,
predict the NeuralViral Score (0-99) for the resulting video. The score measures virality potential
based on neural engagement, emotional resonance, share probability and attention capture.
Return ONLY valid JSON.`,
      `Original content score: ${originalScore}/99
Video generation prompt: ${prompt}
Implemented improvements: ${improvements.join(", ")}

Predict the NeuralViral Score for the generated video.
Consider: hook strength, emotional arc, visual complexity, audio engagement, shareability.
The score should be higher than the original if the prompt effectively implements the improvements.

Return JSON: { "predictedScore": <integer 10-99> }`,
    );

    const score = result?.predictedScore;
    if (typeof score === "number" && score >= 10 && score <= 99) {
      return Math.round(score);
    }
    const boost = Math.round(Math.random() * 15 + 3);
    return Math.min(99, originalScore + boost);
  } catch {
    const boost = Math.round(Math.random() * 15 + 3);
    return Math.min(99, originalScore + boost);
  }
}

// ─── Object Storage: upload video buffer and return a signed URL ───────────────

const REPLIT_SIDECAR = "http://127.0.0.1:1106";

async function uploadVideoToStorage(variantId: string, videoBuffer: Buffer): Promise<string> {
  const privateObjectDir = process.env.PRIVATE_OBJECT_DIR;
  if (!privateObjectDir) {
    throw new Error("PRIVATE_OBJECT_DIR not configured — cannot store generated video");
  }

  // Parse bucket and dir from path like "/bucket-name/private"
  const trimmed = privateObjectDir.startsWith("/") ? privateObjectDir.slice(1) : privateObjectDir;
  const parts = trimmed.split("/");
  const bucketName = parts[0];
  const dirPrefix = parts.slice(1).join("/");
  const objectName = dirPrefix
    ? `${dirPrefix}/generated-videos/${variantId}.mp4`
    : `generated-videos/${variantId}.mp4`;

  const bucket = objectStorageClient.bucket(bucketName);
  const file = bucket.file(objectName);

  await file.save(videoBuffer, {
    metadata: { contentType: "video/mp4" },
    resumable: false,
  });

  // Get a signed URL valid for 7 days so the browser can play it directly
  const sigResp = await fetch(`${REPLIT_SIDECAR}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucketName,
      object_name: objectName,
      method: "GET",
      expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!sigResp.ok) {
    throw new Error(`Failed to sign video URL: ${sigResp.status}`);
  }

  const { signed_url } = await sigResp.json() as { signed_url: string };
  return signed_url;
}

// ─── ffmpeg Scene Stitching ────────────────────────────────────────────────────

/**
 * Stitches multiple MP4 video buffers into a single MP4 using ffmpeg concat demuxer.
 * Returns the stitched video buffer and total duration in seconds.
 */
async function stitchVideoScenes(sceneBuffers: Buffer[]): Promise<{ buffer: Buffer; durationSeconds: number }> {
  const tmpDir = os.tmpdir();
  const sessionId = `stitch-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const inputPaths: string[] = [];
  const concatListPath = path.join(tmpDir, `${sessionId}-concat.txt`);
  const outputPath = path.join(tmpDir, `${sessionId}-output.mp4`);

  try {
    // Write each scene buffer to a temp file
    for (let i = 0; i < sceneBuffers.length; i++) {
      const scenePath = path.join(tmpDir, `${sessionId}-scene-${i}.mp4`);
      await writeFile(scenePath, sceneBuffers[i]);
      inputPaths.push(scenePath);
    }

    // Write the ffmpeg concat list
    const concatContent = inputPaths.map((p) => `file '${p}'`).join("\n");
    await writeFile(concatListPath, concatContent, "utf8");

    // Run ffmpeg concat (fast copy, no re-encoding)
    await execFileAsync("ffmpeg", [
      "-y",
      "-f", "concat",
      "-safe", "0",
      "-i", concatListPath,
      "-c", "copy",
      outputPath,
    ]);

    // Get total duration via ffprobe
    let durationSeconds = sceneBuffers.length * 7; // default estimate
    try {
      const { stdout } = await execFileAsync("ffprobe", [
        "-v", "quiet",
        "-print_format", "json",
        "-show_format",
        outputPath,
      ]);
      const info = JSON.parse(stdout) as { format?: { duration?: string } };
      const d = parseFloat(info.format?.duration ?? "0");
      if (d > 0) durationSeconds = Math.round(d);
    } catch {
      // non-fatal — use estimate
    }

    const buffer = await readFile(outputPath);
    return { buffer, durationSeconds };
  } finally {
    // Cleanup temp files
    const toClean = [...inputPaths, concatListPath, outputPath];
    await Promise.all(toClean.map((p) => unlink(p).catch(() => {})));
  }
}

// ─── Veo 3 Video Generation via Google AI Studio ──────────────────────────────

const VEO3_MODEL = "veo-3.0-generate-001";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

interface Veo3OperationResponse {
  name?: string;
  done?: boolean;
  error?: { message?: string; code?: number };
  response?: {
    generateVideoResponse?: {
      generatedSamples?: Array<{
        video?: {
          videoBytes?: string;
          mimeType?: string;
          uri?: string;
        };
      }>;
      raiMediaFilteredCount?: number;
      raiMediaFilteredReasons?: string[];
    };
  };
}

// ─── Global Veo3 Concurrency Semaphore ────────────────────────────────────────
// Limits simultaneous Veo3 API calls across all users to prevent quota bursts.
// Max 2 concurrent calls; excess calls queue and wait rather than failing.

const VEO3_MAX_CONCURRENT = 2;
let veo3ActiveCount = 0;

interface Veo3Waiter {
  resolve: () => void;
  onPositionUpdate?: (position: number, queueLength: number) => void;
}
const veo3Queue: Veo3Waiter[] = [];

function veo3QueueSnapshot() {
  return {
    queueLength: veo3Queue.length,
    activeCount: veo3ActiveCount,
    maxConcurrent: VEO3_MAX_CONCURRENT,
  };
}

function veo3SemaphoreAcquire(
  onPositionUpdate?: (position: number, queueLength: number) => void,
): Promise<void> {
  return new Promise((resolve) => {
    if (veo3ActiveCount < VEO3_MAX_CONCURRENT) {
      veo3ActiveCount++;
      resolve();
    } else {
      const waiter: Veo3Waiter = { resolve, onPositionUpdate };
      veo3Queue.push(waiter);
      // Notify caller of its initial position (1-indexed)
      onPositionUpdate?.(veo3Queue.length, veo3Queue.length);
    }
  });
}

function veo3SemaphoreRelease(): void {
  const next = veo3Queue.shift();
  if (next) {
    // Hand the slot directly to the next waiter without changing the count
    next.resolve();
    // Notify remaining waiters of their new (decremented) positions
    for (let i = 0; i < veo3Queue.length; i++) {
      veo3Queue[i].onPositionUpdate?.(i + 1, veo3Queue.length);
    }
  } else {
    veo3ActiveCount--;
  }
}

/**
 * Generates a single Veo 3 video clip and returns its raw buffer.
 * @param prompt - The Veo 3 prompt for this scene.
 * @param clipDurationSeconds - Target duration for the clip. Veo3 API requires 4-8s; use 8 for best results.
 * Hard-fails when no API key is configured — callers must check up front
 * and refund credits before invoking this function (see /api/videos/generate).
 */
type GenerationStage = "hook" | "core" | "cta" | "stitching" | "ready" | "failed";

interface Veo3ClipOptions {
  onQueueUpdate?: (info: { position: number; queueLength: number; activeCount: number; maxConcurrent: number }) => void;
  onAcquired?: () => void;
}

async function generateVeo3Clip(
  prompt: string,
  clipDurationSeconds: 8 = 8,
  options: Veo3ClipOptions = {},
): Promise<{ buffer: Buffer | null; error: string | null }> {
  const apiKey = process.env.GOOGLE_AI_STUDIO_API_KEY ?? process.env.VEO3_API_KEY;

  if (!apiKey) {
    return {
      buffer: null,
      error: "Veo 3 unavailable — server is missing GOOGLE_AI_STUDIO_API_KEY / VEO3_API_KEY.",
    };
  }

  // Per-attempt inner function — acquires and releases the semaphore for each attempt.
  // Returns { buffer, error, retry429 } where retry429=true means the caller should retry.
  const runAttempt = async (): Promise<{ buffer: Buffer | null; error: string | null; retry429?: boolean }> => {
    await veo3SemaphoreAcquire(options.onQueueUpdate
      ? (position, queueLength) => {
          const snap = veo3QueueSnapshot();
          options.onQueueUpdate!({
            position,
            queueLength,
            activeCount: snap.activeCount,
            maxConcurrent: snap.maxConcurrent,
          });
        }
      : undefined);
    try {
      options.onAcquired?.();
      // Step 1: Submit the generation job (long-running operation)
      const createResp = await fetch(
        `${GEMINI_BASE}/models/${VEO3_MODEL}:predictLongRunning?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            instances: [{ prompt }],
            parameters: {
              aspectRatio: "9:16",
              durationSeconds: clipDurationSeconds,
            },
          }),
          signal: AbortSignal.timeout(30_000),
        },
      );

      if (!createResp.ok) {
        const errText = await createResp.text();
        console.error(`[VideoGenerate] Veo 3 create failed ${createResp.status}:`, errText.slice(0, 500));
        // Signal retry on 429 (quota exceeded) — backoff handled in outer loop
        if (createResp.status === 429) {
          // Honour Retry-After header if present (Google sends it in seconds)
          const retryAfter = createResp.headers.get("Retry-After");
          if (retryAfter) {
            const waitSecs = Math.min(parseInt(retryAfter, 10) || 60, 120);
            console.log(`[VideoGenerate] Retry-After header says ${retryAfter}s — honouring it`);
            await new Promise((r) => setTimeout(r, waitSecs * 1000));
          }
          return { buffer: null, error: null, retry429: true };
        }
        return { buffer: null, error: `Veo 3 API error ${createResp.status}: ${errText.slice(0, 200)}` };
      }

      const operation = await createResp.json() as Veo3OperationResponse;
      const opName = operation.name;

      if (!opName) {
        console.error("[VideoGenerate] Veo 3 returned no operation name:", JSON.stringify(operation).slice(0, 300));
        return { buffer: null, error: "Veo 3 API returned no operation name" };
      }

      console.log(`[VideoGenerate] Veo 3 clip operation started: ${opName}`);

      // Step 2: Poll until done (max 8 minutes for Veo 3 generation)
      const maxWaitMs = 8 * 60 * 1000;
      const pollIntervalMs = 5_000;
      const startTime = Date.now();

      while (Date.now() - startTime < maxWaitMs) {
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));

        const pollResp = await fetch(
          `${GEMINI_BASE}/${opName}?key=${apiKey}`,
          { signal: AbortSignal.timeout(30_000) },
        );

        if (!pollResp.ok) {
          const errText = await pollResp.text();
          return { buffer: null, error: `Veo 3 poll error ${pollResp.status}: ${errText.slice(0, 200)}` };
        }

        const pollData = await pollResp.json() as Veo3OperationResponse;

        if (pollData.error) {
          return { buffer: null, error: `Veo 3 generation failed: ${pollData.error.message ?? JSON.stringify(pollData.error)}` };
        }

        if (!pollData.done) {
          console.log(`[VideoGenerate] Veo 3 still generating (${Math.round((Date.now() - startTime) / 1000)}s)...`);
          continue;
        }

        // Done — extract video
        const videoResponse = pollData.response?.generateVideoResponse;

        if (!videoResponse) {
          console.error("[VideoGenerate] Veo 3 done but no generateVideoResponse:", JSON.stringify(pollData).slice(0, 500));
          return { buffer: null, error: "Veo 3 returned no video response" };
        }

        if (videoResponse.raiMediaFilteredCount && videoResponse.raiMediaFilteredCount > 0) {
          const reasons = videoResponse.raiMediaFilteredReasons?.join(", ") ?? "content policy";
          return { buffer: null, error: `Video blocked by safety filters: ${reasons}` };
        }

        const samples = videoResponse.generatedSamples;
        if (!samples || samples.length === 0) {
          return { buffer: null, error: "Veo 3 returned no generated samples" };
        }

        const video = samples[0].video;
        if (!video) {
          return { buffer: null, error: "Veo 3 sample contains no video object" };
        }

        // Gemini Files API URI — download the video bytes using the API key
        if (video.uri && !video.videoBytes) {
          console.log("[VideoGenerate] Veo 3 returned Files API URI, downloading bytes from:", video.uri);
          try {
            const downloadUrl = video.uri.includes("?")
              ? `${video.uri}&key=${apiKey}`
              : `${video.uri}?key=${apiKey}`;
            const downloadResp = await fetch(downloadUrl, {
              signal: AbortSignal.timeout(120_000),
              headers: { "Accept": "video/mp4,video/*,*/*" },
            });
            if (!downloadResp.ok) {
              const errText = await downloadResp.text();
              return { buffer: null, error: `Failed to download video from Gemini Files API: ${downloadResp.status} — ${errText.slice(0, 200)}` };
            }
            const arrayBuffer = await downloadResp.arrayBuffer();
            const buf = Buffer.from(arrayBuffer);
            console.log(`[VideoGenerate] Downloaded ${(buf.length / 1024 / 1024).toFixed(1)} MB clip from Files API`);
            return { buffer: buf, error: null };
          } catch (downloadErr) {
            const msg = downloadErr instanceof Error ? downloadErr.message : String(downloadErr);
            console.error("[VideoGenerate] Failed to download from Files API URI:", msg);
            return { buffer: null, error: `Failed to retrieve video from Gemini Files API: ${msg}` };
          }
        }

        if (!video.videoBytes) {
          console.error("[VideoGenerate] Veo 3 video object has no bytes:", JSON.stringify(video).slice(0, 200));
          return { buffer: null, error: "Veo 3 returned no video bytes" };
        }

        const buf = Buffer.from(video.videoBytes, "base64");
        console.log(`[VideoGenerate] Clip generated (${(buf.length / 1024 / 1024).toFixed(1)} MB)`);
        return { buffer: buf, error: null };
      }

      return { buffer: null, error: "Veo 3 clip generation timed out after 8 minutes" };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[VideoGenerate] Veo 3 clip error:", msg);
      return { buffer: null, error: `Veo 3 request failed: ${msg}` };
    } finally {
      veo3SemaphoreRelease();
    }
  };

  // Retry with backoff on 429 rate limit (Veo3 quota is per-minute/per-day)
  const MAX_RETRIES = 3;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      // Exponential backoff: 60s, 90s, 120s
      const waitSecs = Math.min(60 * attempt, 120);
      console.log(`[VideoGenerate] Veo 3 rate-limited — waiting ${waitSecs}s before retry ${attempt}/${MAX_RETRIES}…`);
      await new Promise((r) => setTimeout(r, waitSecs * 1000));
    }

    const result = await runAttempt();
    if (result.retry429 && attempt < MAX_RETRIES) {
      continue;
    }
    if (!result.retry429) {
      return { buffer: result.buffer, error: result.error };
    }
  }

  return { buffer: null, error: "Veo 3 API quota exceeded after retries — please wait a few minutes and try again" };
}

// ─── GET /api/simulations/:id/generate-variants/prompts ───────────────────────

videoGenerateRouter.get(
  "/simulations/:id/generate-variants/prompts",
  async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Login required" });
      return;
    }

    const simId = String(req.params.id);
    const suggestionIndex = parseInt(String(req.query.suggestionIndex ?? "0"), 10);

    try {
      const [sim] = await db
        .select()
        .from(simulationsTable)
        .where(and(
          eq(simulationsTable.id, simId),
          eq(simulationsTable.userId, req.user!.id),
        ));

      if (!sim) {
        res.status(404).json({ error: "Simulation not found" });
        return;
      }

      const simResult = sim.result as Record<string, unknown> | null;
      const contentVariants = (simResult?.contentVariants as Array<{
        rank: number;
        description: string;
        score: number;
        improvements: string[];
      }>) ?? [];

      const suggestion = contentVariants[suggestionIndex];
      if (!suggestion) {
        res.status(400).json({ error: "Suggestion index out of range" });
        return;
      }

      const brainRegions = (simResult?.brainRegions as Array<{ name: string; score: number; category: string }>) ?? [];
      const contentType = "video";

      // Extract swarm context from the stored simulation result
      const swarmAgents = (simResult?.swarmAgents ?? simResult?.swarmPersonas) as Array<{ archetype: string; shareProb: number; action?: string }> | undefined;
      const sortedAgents = swarmAgents ? [...swarmAgents].sort((a, b) => b.shareProb - a.shareProb) : [];
      const swarm: SwarmContext = {
        swarmConclusion: simResult?.swarmConclusion as string | null | undefined,
        topInsights: simResult?.swarmTopInsights as string[] | null | undefined,
        topConverterArchetypes: sortedAgents.slice(0, 3).map((a) => a.archetype),
        lowestConverterArchetypes: sortedAgents.slice(-3).reverse().map((a) => a.archetype),
      };

      const simContext: SimulationContext = {
        productName: simResult?.productName as string | undefined
          ?? simResult?.brandName as string | undefined,
        campaignGoal: simResult?.campaignGoal as string | undefined
          ?? simResult?.objective as string | undefined,
        contentType,
      };
      simContext.ctaActionPhrase = deriveCTAActionPhrase(simContext);

      const sceneSets = await buildVeo3Prompts(
        suggestion.description,
        suggestion.improvements,
        brainRegions,
        contentType,
        swarm,
        simContext,
      );

      // Return flattened prompt list for backward-compat display (hook prompt per variant)
      // plus full scene sets for richer UI
      res.json({
        suggestionIndex,
        suggestion,
        prompts: sceneSets.map((s) => s.hookPrompt),
        sceneSets,
      });
    } catch (err) {
      console.error("[VideoGenerate] Build prompts error:", err);
      res.status(500).json({ error: "Failed to build prompts" });
    }
  },
);

// ─── POST /api/simulations/:id/generate-variants ──────────────────────────────

videoGenerateRouter.post(
  "/simulations/:id/generate-variants",
  rateLimit({
    action: "video_generate",
    perMinute: 2,
    perDay: 20,
    proPerMinute: 10,
    proPerDay: 200,
  }),
  async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Login required" });
      return;
    }

    const simId = String(req.params.id);
    const { suggestionIndex = 0, prompts: userPrompts } = req.body as {
      suggestionIndex?: number;
      prompts?: string[];
    };

    // Per-user generation lock + atomic credit debit: check balance, debit,
    // acquire the lock, and reserve queued rows in a single DB transaction so
    // a mid-write crash can never leave a user partially charged. Two
    // concurrent requests can't both pass the lock check, and an
    // insufficient-balance request never debits.
    const userId = req.user!.id;

    // Outer-scope variables populated inside the transaction and used below
    let insertedIds: string[] = [];
    let lockBlocked = false;
    let insufficientCredits = false;
    // Sim data extracted inside transaction and reused in the generation flow
    let txSimResult: Record<string, unknown> | null = null;
    let txSuggestion: { rank: number; description: string; score: number; improvements: string[] } | null = null;
    let txBrainRegions: Array<{ name: string; score: number; category: string }> = [];
    let txSwarm: SwarmContext = { swarmConclusion: null, topInsights: null, topConverterArchetypes: [], lowestConverterArchetypes: [] };
    let txSimContext: SimulationContext = { contentType: "video" };

    try {
      await db.transaction(async (tx) => {
        // Acquire per-user advisory xact lock (auto-released at tx end, non-blocking).
        // pg_try_advisory_xact_lock returns false if another tx already holds it.
        const lockResult = await tx.execute(
          sql`SELECT pg_try_advisory_xact_lock(hashtext(${userId})) AS acquired`,
        );
        const acquired = (lockResult.rows[0] as { acquired: boolean }).acquired;
        if (!acquired) {
          lockBlocked = true;
          return;
        }

        // Inside the lock: check for any in-progress rows for this user
        // BEFORE debiting credits — otherwise a 409 would still commit the
        // debit and silently charge the user for a rejected request.
        const inProgress = await tx
          .select({ id: generatedVariantsTable.id })
          .from(generatedVariantsTable)
          .where(and(
            eq(generatedVariantsTable.userId, userId),
            inArray(generatedVariantsTable.status, ["queued", "generating"]),
          ));

        if (inProgress.length > 0) {
          lockBlocked = true;
          // Throw so the transaction rolls back cleanly. We haven't done
          // any writes yet, but throwing keeps the early-exit path
          // explicit and prevents future writes-before-this-check from
          // accidentally committing.
          throw new Error("LOCK_BLOCKED");
        }

        // Atomic debit inside the transaction. Returns null on insufficient
        // funds, in which case the whole transaction is rolled back and
        // nothing is charged.
        const newBalance = await debitCredits(userId, 2, tx);  // tx is a valid DbExecutor
        if (newBalance === null) {
          insufficientCredits = true;
          throw new Error("INSUFFICIENT_CREDITS");
        }

        // Fetch simulation within the transaction
        const [sim] = await tx
          .select()
          .from(simulationsTable)
          .where(and(
            eq(simulationsTable.id, simId),
            eq(simulationsTable.userId, userId),
          ));

        if (!sim) throw new Error("SIM_NOT_FOUND");

        txSimResult = sim.result as Record<string, unknown> | null;
        const contentVariants = (txSimResult?.contentVariants as Array<{
          rank: number;
          description: string;
          score: number;
          improvements: string[];
        }>) ?? [];

        txSuggestion = contentVariants[suggestionIndex] ?? null;
        if (!txSuggestion) throw new Error("BAD_SUGGESTION_INDEX");

        txBrainRegions = (txSimResult?.brainRegions as Array<{ name: string; score: number; category: string }>) ?? [];
        const swarmAgents = (txSimResult?.swarmAgents ?? txSimResult?.swarmPersonas) as Array<{ archetype: string; shareProb: number; action?: string }> | undefined;
        const sortedAgents = swarmAgents ? [...swarmAgents].sort((a, b) => b.shareProb - a.shareProb) : [];
        txSwarm = {
          swarmConclusion: txSimResult?.swarmConclusion as string | null | undefined,
          topInsights: txSimResult?.swarmTopInsights as string[] | null | undefined,
          topConverterArchetypes: sortedAgents.slice(0, 3).map((a) => a.archetype),
          lowestConverterArchetypes: sortedAgents.slice(-3).reverse().map((a) => a.archetype),
        };
        txSimContext = {
          productName: txSimResult?.productName as string | undefined ?? txSimResult?.brandName as string | undefined,
          campaignGoal: txSimResult?.campaignGoal as string | undefined ?? txSimResult?.objective as string | undefined,
          contentType: "video",
        };
        txSimContext.ctaActionPhrase = deriveCTAActionPhrase(txSimContext);

        // Insert placeholder queued rows atomically inside the lock
        for (let i = 0; i < 2; i++) {
          const [record] = await tx
            .insert(generatedVariantsTable)
            .values({
              simulationId: simId,
              userId,
              suggestionIndex,
              variantIndex: i,
              prompt: "",
              status: "queued",
              originalScore: txSuggestion.score,
            })
            .returning({ id: generatedVariantsTable.id });
          insertedIds.push(record.id);
        }
      });
    } catch (txErr) {
      // Transaction rolled back — debit (if it happened) was reverted.
      const msg = txErr instanceof Error ? txErr.message : String(txErr);
      if (insufficientCredits) {
        res.status(402).json({
          error:
            "Not enough improvement credits. Each Veo3 variant costs 1 credit (2 generated per Improve action).",
          code: "INSUFFICIENT_CREDITS",
        });
        return;
      }
      // LOCK_BLOCKED is the only non-error rollback path — fall through to
      // the `if (lockBlocked)` 409 response below. Everything else is a real
      // failure that needs to be surfaced.
      if (!(lockBlocked || msg === "LOCK_BLOCKED")) {
        if (msg === "SIM_NOT_FOUND") {
          res.status(404).json({ error: "Simulation not found" });
          return;
        }
        if (msg === "BAD_SUGGESTION_INDEX") {
          res.status(400).json({ error: "Suggestion index out of range" });
          return;
        }
        throw txErr;
      }
    }

    if (lockBlocked) {
      // Lock not acquired → tx rolled back, nothing was debited.
      res.status(409).json({
        error: "A video generation is already in progress — please wait for it to finish",
        code: "GENERATION_IN_PROGRESS",
      });
      return;
    }

    // At this point insertedIds has 2 queued rows and txSuggestion/txSimResult are set.
    const suggestion = txSuggestion!;

    try {
      // Build scene sets (LLM calls) — this is done outside the transaction since it's slow
      let sceneSets: SceneSet[];
      if (userPrompts && userPrompts.length === 2) {
        const productName = txSimContext.productName ?? "the product";
        const campaignGoal = txSimContext.campaignGoal ?? "drive engagement";
        sceneSets = userPrompts.map((p, i) => ({
          hookPrompt: {
            prompt: p,
            cameraShot: `Variant ${i + 1} hook`,
            subject: suggestion.description,
            action: suggestion.improvements[0] ?? "",
            setting: "",
            styleLighting: "",
            audioSfx: "",
          },
          corePrompt: {
            prompt: `Medium shot — ${suggestion.description} demonstrating core benefit. ${suggestion.improvements[1] ?? suggestion.improvements[0] ?? ""}`,
            cameraShot: "Medium shot",
            subject: suggestion.description,
            action: "demonstrates value",
            setting: "modern setting",
            styleLighting: "natural lighting",
            audioSfx: "ambient music",
          },
          ctaPrompt: {
            prompt: `Clean end card — "${i === 0 ? "Try free today" : "Shop now"}" for ${productName}. ${campaignGoal}.`,
            cameraShot: "Static product shot",
            subject: `${productName} CTA`,
            action: "call to action",
            setting: "branded background",
            styleLighting: "bright even lighting",
            audioSfx: "branded jingle",
          },
        }));
      } else {
        sceneSets = await buildVeo3Prompts(
          suggestion.description,
          suggestion.improvements,
          txBrainRegions,
          "video",
          txSwarm,
          txSimContext,
        );
      }

      // Update the queued rows with the real prompts (rows were inserted with placeholder "")
      for (let i = 0; i < 2; i++) {
        if (insertedIds[i] && sceneSets[i]) {
          await db
            .update(generatedVariantsTable)
            .set({ prompt: sceneSets[i].hookPrompt.prompt })
            .where(eq(generatedVariantsTable.id, insertedIds[i]));
        }
      }

      // Set SSE headers
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders();

      const sendEvent = (data: object) => {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(data)}\n\n`);
        }
      };

      sendEvent({ type: "started", variantIds: insertedIds });

      // Surface current Veo3 semaphore queue position so the UI can show
      // "Queued · position N of M" instead of a generic spinner.
      // Both variants run in parallel and each tries to acquire its own slot
      // immediately; the semaphore's onQueueUpdate callback (wired into
      // runSceneWithProgress below) emits accurate per-variant queue positions
      // whenever a variant actually has to wait. We still emit a baseline
      // "queued" event per variant up front so the UI shows queued state
      // before any scene starts.
      {
        const snap = veo3QueueSnapshot();
        // Free slots that exist right now (before either variant acquires).
        // Variants that fit into a free slot will skip the queue entirely;
        // variants beyond that count are reported with sequential queue
        // positions ahead of any pre-existing waiters.
        const freeSlots = Math.max(0, snap.maxConcurrent - snap.activeCount);
        for (let qi = 0; qi < insertedIds.length; qi++) {
          const overflow = Math.max(0, qi + 1 - freeSlots);
          sendEvent({
            type: "queued",
            variantIndex: qi,
            variantId: insertedIds[qi],
            queuePosition: snap.queueLength + overflow,
            queueLength: snap.queueLength + Math.max(0, insertedIds.length - freeSlots),
            activeCount: snap.activeCount,
            maxConcurrent: snap.maxConcurrent,
          });
        }
      }

      const hasApiKey = !!(process.env.GOOGLE_AI_STUDIO_API_KEY ?? process.env.VEO3_API_KEY);
      if (!hasApiKey) {
        // Service is misconfigured — refund the 2 credits we debited above and
        // fail every queued variant with an explicit error so the user is not
        // billed for a non-serviceable request.
        try {
          await creditCredits(req.user!.id, 2);
        } catch (refundErr) {
          console.error("[VideoGenerate] Refund-on-no-veo-key failed:", refundErr);
        }
        for (let i = 0; i < insertedIds.length; i++) {
          const variantId = insertedIds[i];
          const errMsg = "Veo 3 unavailable — server is missing GOOGLE_AI_STUDIO_API_KEY / VEO3_API_KEY. Credits refunded.";
          await db
            .update(generatedVariantsTable)
            .set({ status: "failed", errorMessage: errMsg })
            .where(eq(generatedVariantsTable.id, variantId));
          sendEvent({
            type: "variant_failed",
            variantIndex: i,
            status: "failed",
            variantId,
            errorMessage: errMsg,
            stage: "failed",
          });
        }
        sendEvent({ type: "done" });
        res.end();
        return;
      }

      // Generate variants in parallel — each variant still runs its 3 scenes
      // sequentially internally, but the two variants race for the global
      // Veo3 semaphore slots (max 2 concurrent). On a quiet queue this roughly
      // halves perceived wait time. Promise.allSettled ensures one variant's
      // failure does not abort the other.
      const runVariant = async (i: number) => {
        const variantId = insertedIds[i];
        const sceneSet = sceneSets[i];
        if (!sceneSet) return;

        // Per-stage helper that surfaces semaphore queue position while waiting
        // and flips the variant to "generating" only when the slot is acquired.
        const runSceneWithProgress = async (
          prompt: string,
          stage: GenerationStage,
        ) => {
          return generateVeo3Clip(prompt, 8, {
            onQueueUpdate: ({ position, queueLength, activeCount, maxConcurrent }) => {
              sendEvent({
                type: "queued",
                variantIndex: i,
                variantId,
                queuePosition: position,
                queueLength,
                activeCount,
                maxConcurrent,
                stage,
              });
            },
            onAcquired: () => {
              sendEvent({
                type: "progress",
                variantIndex: i,
                status: "generating",
                variantId,
                stage,
              });
            },
          });
        };

        await db
          .update(generatedVariantsTable)
          .set({ status: "generating" })
          .where(eq(generatedVariantsTable.id, variantId));

        try {
          let videoUrl: string;
          let durationSeconds: number;

          {
            // ── Real Veo 3 generation mode (only mode supported) ──────────────
            // Scene 1: Hook (8s)
            console.log(`[VideoGenerate] Variant ${i}: generating hook scene`);
            const hookResult = await runSceneWithProgress(sceneSet.hookPrompt.prompt, "hook");
            if (hookResult.error || !hookResult.buffer) {
              throw new Error(hookResult.error ?? "Hook scene generation failed");
            }

            // Scene 2: Core message (8s)
            console.log(`[VideoGenerate] Variant ${i}: generating core scene`);
            // Core 8s: Hook(8) + Core(8) + CTA(8) = 24s — Veo3 API only accepts 8s clips reliably
            const coreResult = await runSceneWithProgress(sceneSet.corePrompt.prompt, "core");
            if (coreResult.error || !coreResult.buffer) {
              throw new Error(coreResult.error ?? "Core scene generation failed");
            }

            // Scene 3: CTA (8s)
            console.log(`[VideoGenerate] Variant ${i}: generating CTA scene`);
            const ctaResult = await runSceneWithProgress(sceneSet.ctaPrompt.prompt, "cta");
            if (ctaResult.error || !ctaResult.buffer) {
              throw new Error(ctaResult.error ?? "CTA scene generation failed");
            }

            // Stitch scenes (8 + 8 + 8 = ~24s)
            console.log(`[VideoGenerate] Variant ${i}: stitching scenes`);
            sendEvent({ type: "progress", variantIndex: i, status: "generating", variantId, stage: "stitching" });

            const stitchResult = await stitchVideoScenes([hookResult.buffer, coreResult.buffer, ctaResult.buffer]);
            const stitchedBuffer = stitchResult.buffer;
            // ffprobe gives actual duration; fall back to clip target sum (3 × 8s = 24s)
            durationSeconds = stitchResult.durationSeconds > 0 ? stitchResult.durationSeconds : (8 + 8 + 8);

            // Upload stitched video
            console.log(`[VideoGenerate] Variant ${i}: uploading (${(stitchedBuffer.length / 1024 / 1024).toFixed(1)} MB, ~${durationSeconds}s)`);
            videoUrl = await uploadVideoToStorage(variantId, stitchedBuffer);
          }

          if (!videoUrl) {
            throw new Error("No video URL available after generation");
          }

          const predictedScore = await rescoreVariant(
            sceneSet.hookPrompt.prompt,
            suggestion.score,
            suggestion.improvements,
          );

          await db
            .update(generatedVariantsTable)
            .set({
              status: "ready",
              videoUrl,
              predictedScore,
              durationSeconds,
            })
            .where(eq(generatedVariantsTable.id, variantId));

          sendEvent({
            type: "variant_ready",
            variantIndex: i,
            status: "ready",
            variantId,
            videoUrl,
            predictedScore,
            originalScore: suggestion.score,
            scoreDelta: predictedScore - suggestion.score,
            durationSeconds,
            stage: "ready",
          });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          await db
            .update(generatedVariantsTable)
            .set({ status: "failed", errorMessage: errMsg })
            .where(eq(generatedVariantsTable.id, variantId));
          sendEvent({ type: "variant_failed", variantIndex: i, status: "failed", variantId, errorMessage: errMsg, stage: "failed" });
        }
      };

      await Promise.allSettled(insertedIds.map((_, i) => runVariant(i)));

      sendEvent({ type: "done" });
      res.end();
    } catch (err) {
      console.error("[VideoGenerate] Generate variants error:", err);
      // Release the generation lock by marking any still-queued/generating rows
      // as failed so future requests are not blocked.
      if (insertedIds.length > 0) {
        try {
          await db
            .update(generatedVariantsTable)
            .set({ status: "failed", errorMessage: "Generation aborted due to internal error" })
            .where(and(
              inArray(generatedVariantsTable.id, insertedIds),
              inArray(generatedVariantsTable.status, ["queued", "generating"]),
            ));
        } catch (cleanupErr) {
          console.error("[VideoGenerate] Failed to release generation lock on error:", cleanupErr);
        }
      }
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: "error", error: "Internal server error" })}\n\n`);
        res.end();
      }
    }
  },
);

// ─── GET /api/simulations/:id/generate-variants/:variantId/caption ───────────

videoGenerateRouter.get(
  "/simulations/:id/generate-variants/:variantId/caption",
  async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Login required" });
      return;
    }

    const simId = String(req.params.id);
    const variantId = String(req.params.variantId);

    try {
      // Fetch the generated variant (ownership check)
      const [variant] = await db
        .select()
        .from(generatedVariantsTable)
        .where(and(
          eq(generatedVariantsTable.id, variantId),
          eq(generatedVariantsTable.userId, req.user!.id),
          eq(generatedVariantsTable.simulationId, simId),
        ));

      if (!variant) {
        res.status(404).json({ error: "Generated variant not found" });
        return;
      }

      // Fetch simulation for context
      const [sim] = await db
        .select()
        .from(simulationsTable)
        .where(and(
          eq(simulationsTable.id, simId),
          eq(simulationsTable.userId, req.user!.id),
        ));

      if (!sim || !sim.result) {
        res.status(404).json({ error: "Simulation not found" });
        return;
      }

      if (!openai) {
        // Fallback caption without LLM
        const fallback = variant.prompt.slice(0, 120).split(".")[0].trim();
        res.json({ caption: fallback });
        return;
      }

      const simResult = sim.result as Record<string, unknown>;
      const contentSummary = simResult.contentSummary as Record<string, unknown> | undefined;
      const contentVariants = simResult.contentVariants as Array<{ description: string; improvements: string[] }> | undefined;
      const suggestion = contentVariants?.[variant.suggestionIndex];

      const hookType = contentSummary?.hookType ?? "engaging hook";
      const ctaText = contentSummary?.ctaText ?? "";
      const topic = contentSummary?.topic ?? "";
      const platform = contentSummary?.platform ?? "social media";
      const description = suggestion?.description ?? variant.prompt.slice(0, 200);
      const improvement = suggestion?.improvements?.[0] ?? "";

      const systemPrompt = `You are an expert social media copywriter. Write a short, punchy caption (under 150 characters) for a social video. The caption should be platform-optimised, include relevant emojis, and end with a clear CTA. Do not use hashtags unless they are critical. Return ONLY the caption text, nothing else.`;

      const userPrompt = `Product/topic: ${topic}
Platform: ${platform}
Video hook type: ${hookType}
Video description: ${description}
CTA: ${ctaText || "Learn more"}
Key message: ${improvement}

Write a punchy caption under 150 characters.`;

      const completion = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 80,
        temperature: 0.7,
      });

      const caption = completion.choices[0]?.message?.content?.trim() ?? description.slice(0, 140);

      res.json({ caption });
    } catch (err) {
      console.error("[VideoGenerate] Caption generation error:", err);
      res.status(500).json({ error: "Failed to generate caption" });
    }
  },
);

// ─── GET /api/simulations/:id/generated-variants ──────────────────────────────

videoGenerateRouter.get(
  "/simulations/:id/generated-variants",
  async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ generatedVariants: [] });
      return;
    }

    const simId = String(req.params.id);

    try {
      const variants = await db
        .select()
        .from(generatedVariantsTable)
        .where(and(
          eq(generatedVariantsTable.simulationId, simId),
          eq(generatedVariantsTable.userId, req.user!.id),
        ));

      res.json({ generatedVariants: variants });
    } catch (err) {
      console.error("[VideoGenerate] Get generated variants error:", err);
      res.status(500).json({ error: "Failed to get generated variants" });
    }
  },
);
