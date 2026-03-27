import app from "./app";
import { logger } from "./lib/logger";
import { getStripeSecretKey } from "./stripeClient";
import { runMigrations } from "stripe-replit-sync";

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
});
