import { Router, type Request, type Response } from "express";
import { db, marketingVideosTable } from "@workspace/db";
import { eq, asc } from "drizzle-orm";
import { ObjectStorageService } from "../lib/objectStorage";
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
