import { Router, type Request, type Response } from "express";
import {
  db,
  simulationsTable,
  generatedVariantsTable,
  usersTable,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { callJson } from "../lib/ai-virality-analysis";
import { openai } from "../lib/ai-client";
import { objectStorageClient } from "../lib/objectStorage";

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

interface PromptBuilderOutput {
  variants: Veo3Prompt[];
}

async function buildVeo3Prompts(
  suggestionDescription: string,
  improvements: string[],
  brainRegions: Array<{ name: string; score: number; category: string }>,
  contentType: string,
  originalContentContext?: string | null,
): Promise<Veo3Prompt[]> {
  const topRegions = [...brainRegions]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((r) => `${r.name} (${r.category}, score: ${r.score})`)
    .join(", ");

  const improvementsList = improvements.slice(0, 3).join("; ");

  const originalContextSection = originalContentContext
    ? `\n--- ORIGINAL AD CONTENT ANALYSIS ---\n${originalContentContext}\n--- END ANALYSIS ---\n\nIMPORTANT: Each Veo 3 prompt must be an IMPROVED VERSION of this original ad. Use the visual identity, subject, format, hook style, brand elements, and CTA from the original analysis as the creative foundation, then apply the optimization suggestion to make it better.`
    : "";

  if (!openai) {
    return buildDeterministicPrompts(suggestionDescription, improvements, contentType);
  }

  try {
    const result = await callJson<PromptBuilderOutput>(
      `You are a Veo 3 video generation prompt engineer specializing in viral social media ad content.
Your job is to create 3 distinct, high-quality Veo 3 video generation prompts that are IMPROVED VERSIONS of an original ad asset.

Each prompt MUST follow this exact formula:
[Camera/Shot type] + [Subject with visual details] + [Action/movement] + [Setting/Environment] + [Style/Lighting] + [Audio/SFX]

Requirements:
- Each prompt must be 75-125 words
- Prompts must be diverse (different angles, settings, styles)
- Each should implement a different aspect of the optimization suggestion
- Ground every prompt in the original ad's visual identity: same product/subject, brand style, platform format, and core message — but improved
- If original content analysis is provided, reference its specific elements (hook type, CTA copy, subject appearance, production style) in each prompt
- Make each variant distinct enough to test different creative hypotheses while all being recognizable as improved versions of the same original ad
Return ONLY valid JSON.`,
      `Content optimization suggestion: "${suggestionDescription}"
Improvements to implement: ${improvementsList}
Top brain activation regions: ${topRegions}
Content type: ${contentType}
${originalContextSection}

Generate 3 Veo 3 video prompt variants. Each variant should implement the suggestion differently while being grounded in the original ad's content and identity.

Return JSON:
{
  "variants": [
    {
      "prompt": "<full 75-125 word Veo 3 prompt grounded in original ad identity>",
      "cameraShot": "<camera/shot description>",
      "subject": "<subject with visual details matching original ad>",
      "action": "<action/movement>",
      "setting": "<setting/environment>",
      "styleLighting": "<style/lighting>",
      "audioSfx": "<audio/SFX>"
    },
    { ... same schema for variant 2 ... },
    { ... same schema for variant 3 ... }
  ]
}`,
    );

    if (!result?.variants || result.variants.length === 0) {
      return buildDeterministicPrompts(suggestionDescription, improvements, contentType);
    }

    return result.variants.slice(0, 3);
  } catch (err) {
    console.warn("[VideoGenerate] LLM prompt builder failed, using deterministic fallback:", err instanceof Error ? err.message : String(err));
    return buildDeterministicPrompts(suggestionDescription, improvements, contentType);
  }
}

function buildDeterministicPrompts(
  description: string,
  improvements: string[],
  contentType: string,
): Veo3Prompt[] {
  const angles = [
    {
      cameraShot: "Extreme close-up, macro lens, smooth dolly-in",
      action: "reveals a striking transformation with fluid motion",
      setting: "minimalist studio environment with dramatic negative space",
      styleLighting: "high-contrast cinematic lighting, deep shadows with bright key light, film grain texture",
      audioSfx: "building orchestral score with satisfying reveal sound effect and subtle ambient texture",
    },
    {
      cameraShot: "Dynamic handheld wide shot, quick zoom to medium close-up",
      action: "unfolds in an authentic, energetic sequence capturing real momentum",
      setting: "vibrant urban environment with natural movement and authentic crowd energy",
      styleLighting: "golden hour natural lighting, warm saturated colors, documentary aesthetic",
      audioSfx: "upbeat rhythmic music synced to visual cuts, crowd ambience, and impactful sound design",
    },
    {
      cameraShot: "Overhead bird's-eye view transitioning to eye-level perspective",
      action: "demonstrates clear before-and-after contrast with purposeful movement",
      setting: "clean modern workspace or lifestyle setting with aspirational visual cues",
      styleLighting: "soft diffused lighting with strategic accent lights, contemporary color grading",
      audioSfx: "inspiring electronic music with subtle voice narration and branded sonic logo",
    },
  ];

  return angles.map((angle, i) => {
    const improvement = improvements[i] ?? improvements[0] ?? "enhance visual impact";
    const subject = `a compelling ${contentType} narrative focused on ${improvement.toLowerCase()}`;
    const prompt = `${angle.cameraShot} — ${subject} ${angle.action} in ${angle.setting.toLowerCase()}. ${angle.styleLighting}. ${angle.audioSfx}. The content implements: ${description.slice(0, 60)}...`;

    return {
      prompt: prompt.slice(0, 600),
      cameraShot: angle.cameraShot,
      subject,
      action: angle.action,
      setting: angle.setting,
      styleLighting: angle.styleLighting,
      audioSfx: angle.audioSfx,
    };
  });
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

async function generateVeo3Video(
  prompt: string,
  variantId: string,
): Promise<{ videoUrl: string | null; error: string | null }> {
  const apiKey = process.env.GOOGLE_AI_STUDIO_API_KEY ?? process.env.VEO3_API_KEY;

  if (!apiKey) {
    // Simulation mode: return sample video
    await new Promise((resolve) => setTimeout(resolve, 2000 + Math.random() * 3000));
    return {
      videoUrl: `https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4`,
      error: null,
    };
  }

  try {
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
            durationSeconds: 8,
          },
        }),
        signal: AbortSignal.timeout(30_000),
      },
    );

    if (!createResp.ok) {
      const errText = await createResp.text();
      console.error(`[VideoGenerate] Veo 3 create failed ${createResp.status}:`, errText.slice(0, 500));
      return { videoUrl: null, error: `Veo 3 API error ${createResp.status}: ${errText.slice(0, 200)}` };
    }

    const operation = await createResp.json() as Veo3OperationResponse;
    const opName = operation.name;

    if (!opName) {
      console.error("[VideoGenerate] Veo 3 returned no operation name:", JSON.stringify(operation).slice(0, 300));
      return { videoUrl: null, error: "Veo 3 API returned no operation name" };
    }

    console.log(`[VideoGenerate] Veo 3 operation started: ${opName}`);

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
        return { videoUrl: null, error: `Veo 3 poll error ${pollResp.status}: ${errText.slice(0, 200)}` };
      }

      const pollData = await pollResp.json() as Veo3OperationResponse;

      if (pollData.error) {
        return { videoUrl: null, error: `Veo 3 generation failed: ${pollData.error.message ?? JSON.stringify(pollData.error)}` };
      }

      if (!pollData.done) {
        console.log(`[VideoGenerate] Veo 3 still generating (${Math.round((Date.now() - startTime) / 1000)}s)...`);
        continue;
      }

      // Done — extract video
      const videoResponse = pollData.response?.generateVideoResponse;

      if (!videoResponse) {
        console.error("[VideoGenerate] Veo 3 done but no generateVideoResponse:", JSON.stringify(pollData).slice(0, 500));
        return { videoUrl: null, error: "Veo 3 returned no video response" };
      }

      if (videoResponse.raiMediaFilteredCount && videoResponse.raiMediaFilteredCount > 0) {
        const reasons = videoResponse.raiMediaFilteredReasons?.join(", ") ?? "content policy";
        return { videoUrl: null, error: `Video blocked by safety filters: ${reasons}` };
      }

      const samples = videoResponse.generatedSamples;
      if (!samples || samples.length === 0) {
        return { videoUrl: null, error: "Veo 3 returned no generated samples" };
      }

      const video = samples[0].video;
      if (!video) {
        return { videoUrl: null, error: "Veo 3 sample contains no video object" };
      }

      // Files API URI — download the video buffer using the API key
      if (video.uri && !video.videoBytes) {
        console.log("[VideoGenerate] Veo 3 returned Files API URI, downloading video:", video.uri);
        const downloadUrl = video.uri.includes("?") ? `${video.uri}&key=${apiKey}` : `${video.uri}?key=${apiKey}`;
        const downloadResp = await fetch(downloadUrl, { signal: AbortSignal.timeout(120_000) });
        if (!downloadResp.ok) {
          const errText = await downloadResp.text();
          console.error("[VideoGenerate] Failed to download video from Files API URI:", downloadResp.status, errText.slice(0, 200));
          return { videoUrl: null, error: `Failed to download Veo 3 video from Files API: ${downloadResp.status}` };
        }
        const arrayBuffer = await downloadResp.arrayBuffer();
        const videoBuffer = Buffer.from(arrayBuffer);
        console.log(`[VideoGenerate] Downloaded video from URI (${(videoBuffer.length / 1024 / 1024).toFixed(1)} MB), uploading...`);
        const videoUrl = await uploadVideoToStorage(variantId, videoBuffer);
        console.log(`[VideoGenerate] Video uploaded and signed URL generated for variant ${variantId}`);
        return { videoUrl, error: null };
      }

      if (!video.videoBytes) {
        console.error("[VideoGenerate] Veo 3 video object has no bytes:", JSON.stringify(video).slice(0, 200));
        return { videoUrl: null, error: "Veo 3 returned no video bytes" };
      }

      // Decode and store in Replit Object Storage
      const videoBuffer = Buffer.from(video.videoBytes, "base64");
      console.log(`[VideoGenerate] Video generated (${(videoBuffer.length / 1024 / 1024).toFixed(1)} MB), uploading...`);

      const videoUrl = await uploadVideoToStorage(variantId, videoBuffer);
      console.log(`[VideoGenerate] Video uploaded and signed URL generated for variant ${variantId}`);
      return { videoUrl, error: null };
    }

    return { videoUrl: null, error: "Veo 3 generation timed out after 8 minutes" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[VideoGenerate] Veo 3 error:", msg);
    return { videoUrl: null, error: `Veo 3 request failed: ${msg}` };
  }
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
      const visionAnalysis = (simResult?.visionAnalysis as string | null | undefined) ?? null;

      const prompts = await buildVeo3Prompts(
        suggestion.description,
        suggestion.improvements,
        brainRegions,
        contentType,
        visionAnalysis,
      );

      res.json({
        suggestionIndex,
        suggestion,
        prompts,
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

    // Check Pro tier
    const [user] = await db
      .select({ tier: usersTable.tier })
      .from(usersTable)
      .where(eq(usersTable.id, req.user!.id));

    if (!user || user.tier !== "pro") {
      res.status(403).json({ error: "Pro plan required to generate videos", code: "PRO_REQUIRED" });
      return;
    }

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
      const visionAnalysis = (simResult?.visionAnalysis as string | null | undefined) ?? null;

      // Build or use user-provided prompts
      let prompts: Veo3Prompt[];
      if (userPrompts && userPrompts.length === 3) {
        prompts = userPrompts.map((p, i) => ({
          prompt: p,
          cameraShot: `Variant ${i + 1}`,
          subject: suggestion.description,
          action: suggestion.improvements[0] ?? "",
          setting: "",
          styleLighting: "",
          audioSfx: "",
        }));
      } else {
        prompts = await buildVeo3Prompts(
          suggestion.description,
          suggestion.improvements,
          brainRegions,
          "video",
          visionAnalysis,
        );
      }

      // Insert 3 variant records as "queued"
      const insertedIds: string[] = [];
      for (let i = 0; i < 3; i++) {
        const [record] = await db
          .insert(generatedVariantsTable)
          .values({
            simulationId: simId,
            userId: req.user!.id,
            suggestionIndex,
            variantIndex: i,
            prompt: prompts[i]?.prompt ?? "",
            status: "queued",
            originalScore: suggestion.score,
          })
          .returning({ id: generatedVariantsTable.id });
        insertedIds.push(record.id);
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

      // Generate each variant sequentially (Veo 3 is already async internally)
      for (let i = 0; i < 3; i++) {
        const variantId = insertedIds[i];
        const prompt = prompts[i]?.prompt ?? "";

        await db
          .update(generatedVariantsTable)
          .set({ status: "generating" })
          .where(eq(generatedVariantsTable.id, variantId));

        sendEvent({ type: "progress", variantIndex: i, status: "generating", variantId });

        try {
          const [videoResult, predictedScore] = await Promise.all([
            generateVeo3Video(prompt, variantId),
            rescoreVariant(prompt, suggestion.score, suggestion.improvements),
          ]);

          if (videoResult.error || !videoResult.videoUrl) {
            await db
              .update(generatedVariantsTable)
              .set({ status: "failed", errorMessage: videoResult.error ?? "No video URL returned" })
              .where(eq(generatedVariantsTable.id, variantId));

            sendEvent({ type: "progress", variantIndex: i, status: "failed", variantId, error: videoResult.error });
          } else {
            await db
              .update(generatedVariantsTable)
              .set({
                status: "ready",
                videoUrl: videoResult.videoUrl,
                predictedScore,
              })
              .where(eq(generatedVariantsTable.id, variantId));

            sendEvent({
              type: "progress",
              variantIndex: i,
              status: "ready",
              variantId,
              videoUrl: videoResult.videoUrl,
              predictedScore,
              originalScore: suggestion.score,
              scoreDelta: predictedScore - suggestion.score,
            });
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          await db
            .update(generatedVariantsTable)
            .set({ status: "failed", errorMessage: errMsg })
            .where(eq(generatedVariantsTable.id, variantId));
          sendEvent({ type: "progress", variantIndex: i, status: "failed", variantId, error: errMsg });
        }
      }

      sendEvent({ type: "done" });
      res.end();
    } catch (err) {
      console.error("[VideoGenerate] Generate variants error:", err);
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: "error", error: "Internal server error" })}\n\n`);
        res.end();
      }
    }
  },
);

// ─── POST /api/simulations/:id/generated-variants/:variantId/refresh-url ──────

videoGenerateRouter.post(
  "/simulations/:id/generated-variants/:variantId/refresh-url",
  async (req: Request, res: Response) => {
    if (!req.isAuthenticated()) {
      res.status(401).json({ error: "Login required" });
      return;
    }

    const simId = String(req.params.id);
    const variantId = String(req.params.variantId);

    try {
      const [variant] = await db
        .select()
        .from(generatedVariantsTable)
        .where(and(
          eq(generatedVariantsTable.id, variantId),
          eq(generatedVariantsTable.simulationId, simId),
          eq(generatedVariantsTable.userId, req.user!.id),
        ));

      if (!variant) {
        res.status(404).json({ error: "Variant not found" });
        return;
      }

      if (variant.status !== "ready") {
        res.status(400).json({ error: "Variant is not ready" });
        return;
      }

      const privateObjectDir = process.env.PRIVATE_OBJECT_DIR;
      if (!privateObjectDir) {
        res.status(500).json({ error: "Object storage not configured" });
        return;
      }

      const trimmed = privateObjectDir.startsWith("/") ? privateObjectDir.slice(1) : privateObjectDir;
      const parts = trimmed.split("/");
      const bucketName = parts[0];
      const dirPrefix = parts.slice(1).join("/");
      const objectName = dirPrefix
        ? `${dirPrefix}/generated-videos/${variantId}.mp4`
        : `generated-videos/${variantId}.mp4`;

      const REPLIT_SIDECAR_URL = "http://127.0.0.1:1106";
      const sigResp = await fetch(`${REPLIT_SIDECAR_URL}/object-storage/signed-object-url`, {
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
        const errText = await sigResp.text();
        console.error(`[VideoGenerate] Refresh URL failed ${sigResp.status}:`, errText.slice(0, 200));
        res.status(500).json({ error: "Failed to refresh signed URL" });
        return;
      }

      const { signed_url } = await sigResp.json() as { signed_url: string };

      await db
        .update(generatedVariantsTable)
        .set({ videoUrl: signed_url })
        .where(eq(generatedVariantsTable.id, variantId));

      res.json({ videoUrl: signed_url });
    } catch (err) {
      console.error("[VideoGenerate] Refresh URL error:", err);
      res.status(500).json({ error: "Failed to refresh signed URL" });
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
