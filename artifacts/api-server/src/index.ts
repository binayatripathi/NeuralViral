import app from "./app";
import { logger } from "./lib/logger";
import { getStripeSecretKey } from "./stripeClient";
import { runMigrations } from "stripe-replit-sync";
import { seedAndRenderVideos } from "./lib/videoSeed";

// Validate TRIBE_ENDPOINT_URL points to the live app (neuralviral-tribe), not the stale one.
const tribeUrl = process.env.TRIBE_ENDPOINT_URL;
if (tribeUrl) {
  const isStaleApp = tribeUrl.includes("neuralvirality-tribe") && !tribeUrl.includes("neuralviral-tribe-");
  if (isStaleApp) {
    logger.warn(
      { tribeUrl },
      "TRIBE_ENDPOINT_URL appears to point to the stopped 'neuralvirality-tribe' app. " +
      "Update it to https://binayatripathi--neuralviral-tribe-predict.modal.run"
    );
  } else if (!tribeUrl.includes("neuralviral-tribe")) {
    logger.warn(
      { tribeUrl },
      "TRIBE_ENDPOINT_URL does not match expected 'neuralviral-tribe' app pattern. " +
      "Expected: https://binayatripathi--neuralviral-tribe-predict.modal.run"
    );
  }
}

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Run stripe-replit-sync DB migrations (creates stripe_* tables if needed)
// Wrapped in try/catch so the server starts even if Stripe is not connected
getStripeSecretKey()
  .then(() =>
    runMigrations({ databaseUrl: process.env.DATABASE_URL! }),
  )
  .then(() => logger.info("stripe-replit-sync migrations applied"))
  .catch((err) =>
    logger.warn({ err }, "Stripe migrations skipped (Stripe not connected?)"),
  );

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Background: seed video rows + render two MP4s after server is up
  seedAndRenderVideos().catch((err) => {
    logger.error({ err }, "seedAndRenderVideos encountered an unhandled error");
  });
});
