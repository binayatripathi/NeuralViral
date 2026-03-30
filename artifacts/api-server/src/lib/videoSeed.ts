import path from "path";
import fs from "fs";
import os from "os";
import { fileURLToPath } from "url";
import { db, marketingVideosTable } from "@workspace/db";
import { eq, count, or } from "drizzle-orm";
import { ObjectStorageService } from "./objectStorage";
import { logger } from "./logger";

function findBrowserExecutable(): string | undefined {
  if (process.env.CHROME_EXECUTABLE_PATH) {
    const p = process.env.CHROME_EXECUTABLE_PATH;
    if (fs.existsSync(p)) return p;
  }

  const remotionShell = "/home/runner/workspace/artifacts/api-server/node_modules/.remotion/chrome-headless-shell/linux64/chrome-headless-shell-linux64/chrome-headless-shell";
  if (fs.existsSync(remotionShell)) return remotionShell;

  return undefined;
}

const objectStorageService = new ObjectStorageService();

const VIDEO_METADATA = [
  {
    compositionId: "cortical-pulse",
    title: "Cortical Pulse",
    description: "Dark, cinematic brain-scan aesthetic. Visualizes AI reading brain response to content.",
    aesthetic: "cinematic-dark",
    durationSeconds: 30,
  },
  {
    compositionId: "swarm-intelligence",
    title: "Swarm Intelligence",
    description: "Abstract particle/swarm motion representing 500+ AI personas reacting to content.",
    aesthetic: "abstract-technical",
    durationSeconds: 30,
  },
  {
    compositionId: "creator-hook",
    title: "Creator Hook",
    description: "Fast-paced creator-culture aesthetic. Speaks directly to creators trying to go viral.",
    aesthetic: "kinetic-creator",
    durationSeconds: 30,
  },
  {
    compositionId: "agency-pitch",
    title: "Agency Pitch",
    description: "Clean, confident, data-forward. Speaks to marketing agencies and brands.",
    aesthetic: "data-forward",
    durationSeconds: 30,
  },
  {
    compositionId: "score-reveal",
    title: "Score Reveal",
    description: "Cinematic product demo: content analyzed, Neural Virality Score animates up, optimizations appear.",
    aesthetic: "product-demo",
    durationSeconds: 30,
  },
  {
    compositionId: "mind-science",
    title: "Mind Science",
    description: "Educational/editorial tone. Explains the brain science angle in authoritative visual style.",
    aesthetic: "editorial-scientific",
    durationSeconds: 30,
  },
] as const;

const RENDER_COMPOSITION_IDS = ["cortical-pulse", "swarm-intelligence"] as const;

async function seedVideoRows(): Promise<void> {
  const [{ count: existingCount }] = await db
    .select({ count: count() })
    .from(marketingVideosTable);

  if (Number(existingCount) > 0) {
    logger.info({ existingCount }, "marketing_videos already seeded, skipping insert");
    return;
  }

  logger.info("Seeding 6 marketing_videos rows");
  await db.insert(marketingVideosTable).values(
    VIDEO_METADATA.map(({ title, description, aesthetic, durationSeconds }) => ({
      title,
      description,
      aesthetic,
      durationSeconds,
      videoUrl: null,
      thumbnailUrl: null,
      renderedAt: null,
    }))
  );
  logger.info("marketing_videos seeded successfully");
}

async function renderComposition(
  compositionId: string,
  bundleLocation: string
): Promise<void> {
  logger.info({ compositionId }, "Starting Remotion render");

  const { renderMedia, selectComposition, renderStill } = await import("@remotion/renderer");

  const browserExecutable = findBrowserExecutable();
  if (browserExecutable) {
    logger.info({ compositionId, browserExecutable }, "Using browser executable");
  } else {
    logger.info({ compositionId }, "No browser executable found, Remotion will download/use its own");
  }

  const tmpDir = os.tmpdir();
  const outputPath = path.join(tmpDir, `${compositionId}-${Date.now()}.mp4`);
  const thumbnailPath = path.join(tmpDir, `${compositionId}-thumb-${Date.now()}.jpg`);

  const composition = await selectComposition({
    serveUrl: bundleLocation,
    id: compositionId,
    inputProps: {},
    ...(browserExecutable ? { browserExecutable } : {}),
  });

  await renderMedia({
    composition,
    serveUrl: bundleLocation,
    codec: "h264",
    outputLocation: outputPath,
    inputProps: {},
    ...(browserExecutable ? { browserExecutable } : {}),
    onProgress: ({ progress }) => {
      if (Math.round(progress * 100) % 20 === 0) {
        logger.info({ compositionId, progress: Math.round(progress * 100) }, "Render progress");
      }
    },
  });

  logger.info({ compositionId }, "Render complete, extracting thumbnail");

  await renderStill({
    composition,
    serveUrl: bundleLocation,
    output: thumbnailPath,
    inputProps: {},
    frame: Math.floor(composition.fps * 2),
    imageFormat: "jpeg",
    ...(browserExecutable ? { browserExecutable } : {}),
  });

  logger.info({ compositionId }, "Uploading MP4 to object storage");

  const videoBuffer = fs.readFileSync(outputPath);
  const videoSignedUrl = await objectStorageService.getObjectEntityUploadURL();
  const videoUploadResp = await fetch(videoSignedUrl, {
    method: "PUT",
    body: videoBuffer,
    headers: { "Content-Type": "video/mp4" },
  });
  if (!videoUploadResp.ok) {
    throw new Error(`MP4 upload failed: HTTP ${videoUploadResp.status} ${videoUploadResp.statusText}`);
  }
  const videoUrl = objectStorageService.normalizeObjectEntityPath(videoSignedUrl);

  const thumbBuffer = fs.readFileSync(thumbnailPath);
  const thumbSignedUrl = await objectStorageService.getObjectEntityUploadURL();
  const thumbUploadResp = await fetch(thumbSignedUrl, {
    method: "PUT",
    body: thumbBuffer,
    headers: { "Content-Type": "image/jpeg" },
  });
  if (!thumbUploadResp.ok) {
    throw new Error(`Thumbnail upload failed: HTTP ${thumbUploadResp.status} ${thumbUploadResp.statusText}`);
  }
  const thumbnailUrl = objectStorageService.normalizeObjectEntityPath(thumbSignedUrl);

  fs.unlinkSync(outputPath);
  fs.unlinkSync(thumbnailPath);

  const meta = VIDEO_METADATA.find((v) => v.compositionId === compositionId);
  if (!meta) throw new Error(`Unknown compositionId: ${compositionId}`);

  const [existing] = await db
    .select()
    .from(marketingVideosTable)
    .where(
      or(
        eq(marketingVideosTable.aesthetic, meta.aesthetic),
        eq(marketingVideosTable.title, meta.title)
      )
    );

  if (existing) {
    await db
      .update(marketingVideosTable)
      .set({ videoUrl, thumbnailUrl, renderedAt: new Date() })
      .where(eq(marketingVideosTable.id, existing.id));
    logger.info({ compositionId, videoUrl }, "DB record updated with video URL");
  } else {
    logger.warn({ compositionId }, "No DB row found to update after render — skipping update");
  }
}

export async function seedAndRenderVideos(): Promise<void> {
  try {
    await seedVideoRows();
  } catch (err) {
    logger.error({ err }, "Failed to seed video rows — continuing without seeding");
    return;
  }

  const compositionsToRender: string[] = [];
  for (const compositionId of RENDER_COMPOSITION_IDS) {
    const meta = VIDEO_METADATA.find((v) => v.compositionId === compositionId)!;
    const [existing] = await db
      .select()
      .from(marketingVideosTable)
      .where(
        or(
          eq(marketingVideosTable.aesthetic, meta.aesthetic),
          eq(marketingVideosTable.title, meta.title)
        )
      );

    if (existing?.videoUrl) {
      logger.info({ compositionId }, "Video already rendered, skipping");
    } else {
      compositionsToRender.push(compositionId);
    }
  }

  if (compositionsToRender.length === 0) {
    logger.info("All compositions already rendered");
    return;
  }

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const remotionEntryPoint = path.resolve(__dirname, "../remotion/Root.tsx");

  logger.info({ remotionEntryPoint, compositionsToRender }, "Bundling Remotion compositions");

  let bundleLocation: string;
  try {
    const { bundle } = await import("@remotion/bundler");
    bundleLocation = await bundle({
      entryPoint: remotionEntryPoint,
      onProgress: (progress) => {
        if (progress % 25 === 0) {
          logger.info({ bundleProgress: progress }, "Bundle progress");
        }
      },
    });
    logger.info({ bundleLocation }, "Bundle complete");
  } catch (err) {
    logger.error({ err }, "Remotion bundle failed — all composition renders skipped");
    return;
  }

  for (const compositionId of compositionsToRender) {
    try {
      logger.info({ compositionId, bundleLocation }, "Starting render");
      await renderComposition(compositionId, bundleLocation);
    } catch (err) {
      logger.error({ err, compositionId }, "Failed to render composition — video preview will be used instead");
    }
  }
}
