import app from "./app";
import { logger } from "./lib/logger";
import { getStripeSecretKey } from "./stripeClient";
import { runMigrations } from "stripe-replit-sync";
import { validateRequiredEnv, validateModalEndpoints } from "./lib/envValidation";

// Fail fast in production if any required secret is missing.
validateRequiredEnv();

// Sanity-check Modal endpoint URLs (non-fatal).
validateModalEndpoints();

// Process-level safety net. A throw from a background poller, an SSE
// callback, or any unawaited promise that escapes a try/catch would
// otherwise terminate the process silently. Log with context and exit
// non-zero so the supervisor restarts cleanly instead of hanging.
process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "Unhandled promise rejection — exiting for clean restart");
  // Give the logger a moment to flush before exiting.
  setTimeout(() => process.exit(1), 250).unref();
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Uncaught exception — exiting for clean restart");
  setTimeout(() => process.exit(1), 250).unref();
});

const rawPort = process.env["PORT"];
if (!rawPort) throw new Error("PORT environment variable is required but was not provided.");
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) throw new Error(`Invalid PORT value: "${rawPort}"`);

// Run stripe-replit-sync DB migrations
getStripeSecretKey()
  .then(() => runMigrations({ databaseUrl: process.env.DATABASE_URL! }))
  .then(() => logger.info("stripe-replit-sync migrations applied"))
  .catch((err) => logger.warn({ err }, "Stripe migrations skipped (Stripe not connected?)"));

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
});
