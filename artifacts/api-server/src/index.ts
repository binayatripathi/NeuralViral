import app from "./app";
import { logger } from "./lib/logger";
import { getStripeSync } from "./stripeClient";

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

// Initialize StripeSync (creates stripe_* tables if needed)
getStripeSync()
  .then((sync) => sync.initDb())
  .then(() => logger.info("StripeSync DB initialized"))
  .catch((err) => logger.warn({ err }, "StripeSync init skipped (no Stripe connection?)"));

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
