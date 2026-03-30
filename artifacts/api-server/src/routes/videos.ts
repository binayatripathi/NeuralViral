import { Router, type Request, type Response } from "express";
import { db, marketingVideosTable } from "@workspace/db";
import { eq, asc } from "drizzle-orm";
import { ObjectStorageService, objectStorageClient } from "../lib/objectStorage";
import fs from "fs";
import path from "path";
import os from "os";

export const videosRouter = Router();

const objectStorageService = new ObjectStorageService();

// GET /videos — list all marketing videos
videosRouter.get("/videos", async (_req: Request, res: Response) => {
  try {
    const videos = await db
      .select()
      .from(marketingVideosTable)
      .orderBy(asc(marketingVideosTable.createdAt));
    res.json({ videos });
  } catch (err) {
    console.error("List videos error:", err);
    res.status(500).json({ error: "Failed to list videos" });
  }
});

// GET /videos/:id — get single video
videosRouter.get("/videos/:id", async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const [video] = await db
      .select()
      .from(marketingVideosTable)
      .where(eq(marketingVideosTable.id, id));
    if (!video) {
      res.status(404).json({ error: "Video not found" });
      return;
    }
    res.json({ video });
  } catch (err) {
    console.error("Get video error:", err);
    res.status(500).json({ error: "Failed to get video" });
  }
});

// POST /videos/render — trigger server-side Remotion rendering for a composition
// Renders the composition to MP4, uploads to object storage, saves metadata to DB
videosRouter.post("/videos/render", async (req: Request, res: Response) => {
  try {
    const { compositionId } = req.body as { compositionId?: string };
    if (!compositionId) {
      res.status(400).json({ error: "compositionId is required" });
      return;
    }

    const VIDEO_METADATA: Record<string, { title: string; description: string; aesthetic: string; durationSeconds: number }> = {
      "cortical-pulse": {
        title: "Cortical Pulse",
        description: "Dark, cinematic brain-scan aesthetic. Visualizes AI reading brain response to content.",
        aesthetic: "cinematic-dark",
        durationSeconds: 30,
      },
      "swarm-intelligence": {
        title: "Swarm Intelligence",
        description: "Abstract particle/swarm motion representing 500+ AI personas reacting to content.",
        aesthetic: "abstract-technical",
        durationSeconds: 30,
      },
      "creator-hook": {
        title: "Creator Hook",
        description: "Fast-paced creator-culture aesthetic. Speaks directly to creators trying to go viral.",
        aesthetic: "kinetic-creator",
        durationSeconds: 30,
      },
      "agency-pitch": {
        title: "Agency Pitch",
        description: "Clean, confident, data-forward. Speaks to marketing agencies and brands.",
        aesthetic: "data-forward",
        durationSeconds: 30,
      },
      "score-reveal": {
        title: "Score Reveal",
        description: "Cinematic product demo: content analyzed, Neural Virality Score animates up, optimizations appear.",
        aesthetic: "product-demo",
        durationSeconds: 30,
      },
      "mind-science": {
        title: "Mind Science",
        description: "Educational/editorial tone. Explains the brain science angle in authoritative visual style.",
        aesthetic: "editorial-scientific",
        durationSeconds: 30,
      },
    };

    const meta = VIDEO_METADATA[compositionId];
    if (!meta) {
      res.status(400).json({
        error: `Unknown compositionId "${compositionId}". Valid: ${Object.keys(VIDEO_METADATA).join(", ")}`,
      });
      return;
    }

    // Check if already rendered
    const [existing] = await db
      .select()
      .from(marketingVideosTable)
      .where(eq(marketingVideosTable.aesthetic, meta.aesthetic));

    if (existing?.videoUrl) {
      res.json({ message: "Already rendered", video: existing });
      return;
    }

    // Attempt server-side Remotion rendering
    // This requires Chromium + ffmpeg — will fail gracefully if not available
    let videoUrl: string | null = null;
    let thumbnailUrl: string | null = null;

    try {
      const { renderMedia, selectComposition } = await import("@remotion/renderer");
      const bundleLocation = path.join(process.cwd(), "remotion-bundle");

      if (fs.existsSync(bundleLocation)) {
        const tmpDir = os.tmpdir();
        const outputPath = path.join(tmpDir, `${compositionId}-${Date.now()}.mp4`);
        const thumbnailPath = path.join(tmpDir, `${compositionId}-thumb-${Date.now()}.jpg`);

        const composition = await selectComposition({
          serveUrl: bundleLocation,
          id: compositionId,
          inputProps: {},
        });

        await renderMedia({
          composition,
          serveUrl: bundleLocation,
          codec: "h264",
          outputLocation: outputPath,
          inputProps: {},
        });

        // Extract thumbnail
        const { renderStill } = await import("@remotion/renderer");
        await renderStill({
          composition,
          serveUrl: bundleLocation,
          output: thumbnailPath,
          inputProps: {},
          frame: Math.floor(composition.fps * 2),
          imageFormat: "jpeg",
        });

        // Upload MP4 to object storage
        const videoBuffer = fs.readFileSync(outputPath);
        const videoSignedUrl = await objectStorageService.getObjectEntityUploadURL();
        await fetch(videoSignedUrl, {
          method: "PUT",
          body: videoBuffer,
          headers: { "Content-Type": "video/mp4" },
        });
        videoUrl = objectStorageService.normalizeObjectEntityPath(videoSignedUrl);

        // Upload thumbnail
        const thumbBuffer = fs.readFileSync(thumbnailPath);
        const thumbSignedUrl = await objectStorageService.getObjectEntityUploadURL();
        await fetch(thumbSignedUrl, {
          method: "PUT",
          body: thumbBuffer,
          headers: { "Content-Type": "image/jpeg" },
        });
        thumbnailUrl = objectStorageService.normalizeObjectEntityPath(thumbSignedUrl);

        // Cleanup temp files
        fs.unlinkSync(outputPath);
        fs.unlinkSync(thumbnailPath);
      }
    } catch (renderErr) {
      console.warn(`Remotion render failed for ${compositionId} (Chromium/ffmpeg may not be available):`, renderErr);
    }

    // Upsert video record in DB
    let video;
    if (existing) {
      const [updated] = await db
        .update(marketingVideosTable)
        .set({
          videoUrl: videoUrl ?? existing.videoUrl,
          thumbnailUrl: thumbnailUrl ?? existing.thumbnailUrl,
          renderedAt: videoUrl ? new Date() : existing.renderedAt,
        })
        .where(eq(marketingVideosTable.id, existing.id))
        .returning();
      video = updated;
    } else {
      const [inserted] = await db
        .insert(marketingVideosTable)
        .values({
          title: meta.title,
          description: meta.description,
          aesthetic: meta.aesthetic,
          videoUrl: videoUrl ?? null,
          thumbnailUrl: thumbnailUrl ?? null,
          durationSeconds: meta.durationSeconds,
          renderedAt: videoUrl ? new Date() : null,
        })
        .returning();
      video = inserted;
    }

    res.json({
      message: videoUrl ? "Render complete" : "Render queued (Chromium not available — video URL pending)",
      video,
    });
  } catch (err) {
    console.error("Render video error:", err);
    res.status(500).json({ error: "Failed to render video" });
  }
});

// ─── Promo Video Definitions ─────────────────────────────────────────────────

const PROMO_VIDEOS = [
  {
    slug: "see-the-score",
    title: "See the Score",
    description: "Opens on a creator's screen showing a virality score jumping to 94/100 — the moment NeuralViral reveals content's true potential.",
    prompt: `Extreme close-up macro lens slowly dollying back from a glowing smartphone screen. On screen: a NeuralViral dashboard with a bold circular score meter animating from 47 to 94 out of 100, surrounded by pulsing cyan and purple data rings. The creator's fingers hover over the phone in soft focus. Subject: a creator's hand and phone screen. Action: score meter climbs in real-time, numbers blur then snap sharp. Setting: dark cinematic desk environment, single key light from above right casting sharp shadows. Style: deep blacks, vivid cyan (#00f0ff) and violet (#a855f7) accents, shallow depth of field, slight chromatic aberration at frame edges. Audio: low cinematic hum building to a sharp electronic chime as score locks at 94, crowd-roar effect fades in. 9:16 portrait format, 8 seconds.`,
    aesthetic: "promo-score",
    durationSeconds: 8,
  },
  {
    slug: "200-minds",
    title: "200 Minds",
    description: "Cinematic swarm of 200 glowing AI agents reacting to an ad — social signals cascade like a digital synaptic storm.",
    prompt: `Overhead bird's-eye tracking shot descending into a bioluminescent swarm of 200 glowing orbs, each a unique AI agent persona. The orbs pulse and cascade in reaction waves — first hesitant amber, then surging cyan and violet as engagement erupts. Center of frame: a small glowing advertisement thumbnail that the swarm orbits and reacts to. Subject: abstract AI-agent swarm representing NeuralViral's 200-persona simulation engine. Action: orbs ripple outward in engagement burst patterns, social signal icons — hearts, shares, fire emojis — erupt from cluster peaks. Setting: infinite dark void with subtle grid lines, deep space cinematic scale. Style: volumetric god rays in cyan and purple, lens flares, sci-fi data visualization aesthetic. Audio: deep sub-bass drone, ascending electronic cascade, final high-frequency social ping. 9:16 portrait, 8 seconds.`,
    aesthetic: "promo-swarm",
    durationSeconds: 8,
  },
  {
    slug: "before-you-post",
    title: "Before You Post",
    description: "A creator is about to hit publish, pauses, checks NeuralViral, then smiles at a 91/100 score — confidence before posting.",
    prompt: `Handheld medium close-up shot of a young creator sitting at a glowing monitor in a dark room, finger poised over a keyboard. Subject: confident creator in their late 20s, relaxed streetwear, backlit by monitor glow. Action: finger hovers over POST button, creator glances left, opens NeuralViral on phone, watches score animate to 91, smiles and hits post with certainty. Setting: moody creator studio — neon signs softly lit in background, bokeh lights, cinematic dark atmosphere. Style: golden-hour warm skin tones contrasted with cool cyan monitor glow, shallow depth of field, documentary-cinematic hybrid, subtle vignette. Camera: slow push-in as score reveals, rack focus from keyboard to phone screen to creator smile. Audio: ambient lo-fi beat drops as score lands, soft notification chime, upbeat resolution swell. 9:16 portrait, 8 seconds.`,
    aesthetic: "promo-creator",
    durationSeconds: 8,
  },
];

// ─── Veo 3 generation helpers (local to this route) ──────────────────────────

const VEO3_MODEL_PROMO = "veo-3.0-generate-001";
const GEMINI_BASE_PROMO = "https://generativelanguage.googleapis.com/v1beta";

async function uploadPromoVideoToStorage(variantId: string, videoBuffer: Buffer): Promise<string> {
  const privateObjectDir = process.env.PRIVATE_OBJECT_DIR;
  if (!privateObjectDir) {
    throw new Error("PRIVATE_OBJECT_DIR not configured");
  }

  const trimmed = privateObjectDir.startsWith("/") ? privateObjectDir.slice(1) : privateObjectDir;
  const parts = trimmed.split("/");
  const bucketName = parts[0];
  const dirPrefix = parts.slice(1).join("/");
  const objectName = dirPrefix
    ? `${dirPrefix}/promo-videos/${variantId}.mp4`
    : `promo-videos/${variantId}.mp4`;

  const bucket = objectStorageClient.bucket(bucketName);
  const file = bucket.file(objectName);

  await file.save(videoBuffer, {
    metadata: { contentType: "video/mp4" },
    resumable: false,
  });

  // Return normalized stable path (/objects/...) rather than a time-limited signed URL.
  // This matches how other routes store object paths for long-lived gallery access.
  const gcsPath = `/${bucketName}/${objectName}`;
  return objectStorageService.normalizeObjectEntityPath(`https://storage.googleapis.com${gcsPath}`);
}

async function generatePromoVeo3Video(prompt: string, slug: string): Promise<string> {
  const apiKey = process.env.GOOGLE_AI_STUDIO_API_KEY ?? process.env.VEO3_API_KEY;

  if (!apiKey) {
    throw new Error(`No Veo 3 API key configured (GOOGLE_AI_STUDIO_API_KEY or VEO3_API_KEY required) — cannot generate "${slug}"`);
  }

  const createResp = await fetch(
    `${GEMINI_BASE_PROMO}/models/${VEO3_MODEL_PROMO}:predictLongRunning?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: { aspectRatio: "9:16", durationSeconds: 8 },
      }),
      signal: AbortSignal.timeout(30_000),
    },
  );

  if (!createResp.ok) {
    const errText = await createResp.text();
    throw new Error(`Veo 3 submit failed ${createResp.status}: ${errText.slice(0, 300)}`);
  }

  const operation = await createResp.json() as { name?: string; done?: boolean };
  const opName = operation.name;
  if (!opName) throw new Error("Veo 3 returned no operation name");

  console.log(`[PromoVideos] Veo 3 operation started for "${slug}": ${opName}`);

  const maxWaitMs = 10 * 60 * 1000;
  const pollIntervalMs = 5_000;
  const startTime = Date.now();

  while (Date.now() - startTime < maxWaitMs) {
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));

    const pollResp = await fetch(`${GEMINI_BASE_PROMO}/${opName}?key=${apiKey}`, {
      signal: AbortSignal.timeout(30_000),
    });

    if (!pollResp.ok) {
      const errText = await pollResp.text();
      throw new Error(`Veo 3 poll error ${pollResp.status}: ${errText.slice(0, 200)}`);
    }

    const pollData = await pollResp.json() as {
      done?: boolean;
      error?: { message?: string };
      response?: {
        generateVideoResponse?: {
          generatedSamples?: Array<{ video?: { videoBytes?: string; uri?: string } }>;
          raiMediaFilteredCount?: number;
          raiMediaFilteredReasons?: string[];
        };
      };
    };

    if (pollData.error) {
      throw new Error(`Veo 3 generation error: ${pollData.error.message ?? "unknown"}`);
    }

    if (!pollData.done) {
      console.log(`[PromoVideos] "${slug}" still generating (${Math.round((Date.now() - startTime) / 1000)}s)...`);
      continue;
    }

    const videoResponse = pollData.response?.generateVideoResponse;
    if (!videoResponse) throw new Error("Veo 3 done but no generateVideoResponse");

    if (videoResponse.raiMediaFilteredCount && videoResponse.raiMediaFilteredCount > 0) {
      throw new Error(`Video blocked by safety filters: ${videoResponse.raiMediaFilteredReasons?.join(", ")}`);
    }

    const samples = videoResponse.generatedSamples;
    if (!samples?.length) throw new Error("Veo 3 returned no generated samples");

    const video = samples[0].video;
    if (!video) throw new Error("Veo 3 sample contains no video object");

    const variantId = `promo-${slug}-${Date.now()}`;

    if (video.uri && !video.videoBytes) {
      const downloadUrl = video.uri.includes("?") ? `${video.uri}&key=${apiKey}` : `${video.uri}?key=${apiKey}`;
      const downloadResp = await fetch(downloadUrl, { signal: AbortSignal.timeout(120_000) });
      if (!downloadResp.ok) throw new Error(`Failed to download video from Files API: ${downloadResp.status}`);
      const arrayBuffer = await downloadResp.arrayBuffer();
      const videoBuffer = Buffer.from(arrayBuffer);
      return await uploadPromoVideoToStorage(variantId, videoBuffer);
    }

    if (!video.videoBytes) throw new Error("Veo 3 returned no video bytes");
    const videoBuffer = Buffer.from(video.videoBytes, "base64");
    return await uploadPromoVideoToStorage(variantId, videoBuffer);
  }

  throw new Error("Veo 3 generation timed out after 10 minutes");
}

// ─── Admin auth helper ────────────────────────────────────────────────────────
// Verifies X-Admin-Secret header matches ADMIN_SECRET env var.
// In production (NODE_ENV=production) ADMIN_SECRET is required; no fallback.
// In non-production, falls back to checking Replit session auth for convenience.
function isAdminRequest(req: Request): boolean {
  const adminSecret = process.env.ADMIN_SECRET;
  const headerSecret = req.headers["x-admin-secret"] as string | undefined;

  if (adminSecret) {
    return headerSecret === adminSecret;
  }

  // In production without ADMIN_SECRET configured, deny all access to prevent
  // accidental exposure of expensive Veo 3 generation endpoints.
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  // In non-production without ADMIN_SECRET, require session auth as fallback.
  return req.isAuthenticated();
}

// ─── POST /videos/generate-promo — generate all 3 Veo 3 promo videos ─────────
// Admin-level endpoint. Submits all 3 prompts to Veo 3 sequentially,
// polls until complete, uploads to Object Storage, upserts records into the DB.

videosRouter.post("/videos/generate-promo", async (req: Request, res: Response) => {
  if (!isAdminRequest(req)) {
    res.status(401).json({ error: "Unauthorized — admin access required" });
    return;
  }

  try {
    const results: Array<{ slug: string; title: string; status: string; videoUrl?: string | null; error?: string }> = [];

    for (const promo of PROMO_VIDEOS) {
      console.log(`[PromoVideos] Processing "${promo.title}"...`);

      // Check if already exists with a video URL
      const [existing] = await db
        .select()
        .from(marketingVideosTable)
        .where(eq(marketingVideosTable.aesthetic, promo.aesthetic));

      if (existing?.videoUrl) {
        console.log(`[PromoVideos] "${promo.title}" already has a video URL, skipping generation.`);
        results.push({ slug: promo.slug, title: promo.title, status: "already_exists", videoUrl: existing.videoUrl });
        continue;
      }

      let videoUrl: string | null = null;
      let genError: string | undefined;

      try {
        videoUrl = await generatePromoVeo3Video(promo.prompt, promo.slug);
        console.log(`[PromoVideos] "${promo.title}" generated successfully.`);
      } catch (err) {
        genError = err instanceof Error ? err.message : String(err);
        console.error(`[PromoVideos] Failed to generate "${promo.title}":`, genError);
      }

      // Upsert into DB
      if (existing) {
        await db
          .update(marketingVideosTable)
          .set({
            videoUrl: videoUrl ?? existing.videoUrl,
            renderedAt: videoUrl ? new Date() : existing.renderedAt,
          })
          .where(eq(marketingVideosTable.id, existing.id));
      } else {
        await db.insert(marketingVideosTable).values({
          title: promo.title,
          description: promo.description,
          aesthetic: promo.aesthetic,
          category: "promo",
          videoUrl: videoUrl ?? null,
          durationSeconds: promo.durationSeconds,
          renderedAt: videoUrl ? new Date() : null,
        });
      }

      results.push({
        slug: promo.slug,
        title: promo.title,
        status: videoUrl ? "generated" : "failed",
        videoUrl,
        error: genError,
      });
    }

    res.json({ results });
  } catch (err) {
    console.error("[PromoVideos] generate-promo error:", err);
    res.status(500).json({ error: "Failed to generate promo videos" });
  }
});

// ─── POST /videos/seed-promo — seed promo video DB records (no generation) ───
// Admin-level endpoint. Seeds DB with promo metadata immediately (no Veo 3 call).
// Use generate-promo to actually generate and attach video URLs.

videosRouter.post("/videos/seed-promo", async (req: Request, res: Response) => {
  if (!isAdminRequest(req)) {
    res.status(401).json({ error: "Unauthorized — admin access required" });
    return;
  }

  try {
    const seeded: string[] = [];
    const skipped: string[] = [];

    for (const promo of PROMO_VIDEOS) {
      const [existing] = await db
        .select()
        .from(marketingVideosTable)
        .where(eq(marketingVideosTable.aesthetic, promo.aesthetic));

      if (existing) {
        skipped.push(promo.slug);
        continue;
      }

      await db.insert(marketingVideosTable).values({
        title: promo.title,
        description: promo.description,
        aesthetic: promo.aesthetic,
        category: "promo",
        videoUrl: null,
        durationSeconds: promo.durationSeconds,
        renderedAt: null,
      });

      seeded.push(promo.slug);
    }

    res.json({ seeded, skipped, message: `Seeded ${seeded.length} promo videos, skipped ${skipped.length} existing.` });
  } catch (err) {
    console.error("[PromoVideos] seed-promo error:", err);
    res.status(500).json({ error: "Failed to seed promo videos" });
  }
});
