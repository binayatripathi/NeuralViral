import { logger } from "./logger";

/**
 * Required-secret manifest for production. Each entry has the env var name
 * and a one-line description used by the failure log to help operators
 * fix what's missing before the supervisor restarts us.
 */
const REQUIRED_PROD_SECRETS: Array<{ name: string; description: string }> = [
  { name: "DATABASE_URL", description: "Postgres connection string" },
  { name: "REPL_ID", description: "OIDC client ID for Replit Auth" },
  {
    name: "STATE_SIGNING_SECRET",
    description:
      "HMAC secret (32+ chars) used to sign OAuth state — set explicitly in production",
  },
  {
    name: "PRIVATE_OBJECT_DIR",
    description: "Object-storage path for private uploads/videos",
  },
  {
    name: "PUBLIC_OBJECT_SEARCH_PATHS",
    description: "Comma-separated public object storage paths",
  },
  {
    name: "GOOGLE_AI_STUDIO_API_KEY",
    description: "Google AI key used for Veo3 video generation",
  },
  {
    name: "MODAL_TOKEN_ID",
    description: "Modal Labs auth token ID for GPU endpoints",
  },
  {
    name: "MODAL_TOKEN_SECRET",
    description: "Modal Labs auth token secret for GPU endpoints",
  },
  {
    name: "TRIBE_ENDPOINT_URL",
    description: "Modal endpoint URL for TRIBE v2 brain inference",
  },
  {
    name: "MIROFISH_ENDPOINT_URL",
    description: "Modal endpoint URL for MiroFish swarm simulation",
  },
  {
    name: "AUTORESEARCH_ENDPOINT_URL",
    description: "Modal endpoint URL for AutoResearch optimisation",
  },
  {
    name: "STRIPE_SECRET_KEY",
    description:
      "Stripe API secret (sk_live_…) — required for credit-pack checkout sessions and the customer portal",
  },
  {
    name: "STRIPE_WEBHOOK_SECRET",
    description:
      "Stripe webhook signing secret (whsec_…) — required to verify checkout.session.completed events",
  },
  {
    name: "CSRF_SECRET",
    description:
      "HMAC secret (32+ chars) used to sign double-submit CSRF cookies — set explicitly in production so tokens survive restarts",
  },
];

/**
 * Modal endpoints we sanity-check at boot. Each must be a valid URL whose
 * hostname matches the expected `<workspace>--<app>-<endpoint>.modal.run`
 * shape. Mismatches log a warning but do not block boot, so a temporary
 * config drift surfaces in logs without an outage.
 */
const MODAL_ENDPOINTS: Array<{ env: string; expectedSubstr: string }> = [
  { env: "TRIBE_ENDPOINT_URL", expectedSubstr: "neuralviral-tribe-" },
  { env: "MIROFISH_ENDPOINT_URL", expectedSubstr: "neuralviral-mirofish-" },
  { env: "AUTORESEARCH_ENDPOINT_URL", expectedSubstr: "neuralviral-autoresearch-" },
  { env: "TRIBE_HEALTH_URL", expectedSubstr: "neuralviral-tribe-health" },
  { env: "MIROFISH_HEALTH_URL", expectedSubstr: "neuralviral-mirofish-health" },
  { env: "AUTORESEARCH_HEALTH_URL", expectedSubstr: "neuralviral-autoresearch-health" },
];

function isProduction(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.REPLIT_DEPLOYMENT === "1"
  );
}

/**
 * Validate that every required production secret is present and minimally
 * well-formed. In production, missing secrets log the failure and exit
 * non-zero so the supervisor surfaces it instead of silently starting a
 * half-broken server. In development we only log a warning.
 */
export function validateRequiredEnv(): void {
  const missing: Array<{ name: string; description: string }> = [];
  for (const entry of REQUIRED_PROD_SECRETS) {
    const v = process.env[entry.name];
    if (!v || v.trim().length === 0) {
      missing.push(entry);
    }
  }

  // STATE_SIGNING_SECRET must also be long enough to be useful.
  const stateSecret = process.env.STATE_SIGNING_SECRET;
  if (stateSecret && stateSecret.length < 16) {
    missing.push({
      name: "STATE_SIGNING_SECRET",
      description:
        "Must be at least 16 chars; the configured value is too short to safely sign OAuth state",
    });
  }
  // CSRF_SECRET must also be long enough to be useful.
  const csrfSecret = process.env.CSRF_SECRET;
  if (csrfSecret && csrfSecret.length < 32) {
    missing.push({
      name: "CSRF_SECRET",
      description:
        "Must be at least 32 chars; the configured value is too short to safely sign CSRF tokens",
    });
  }
  // Stripe key shape sanity-check — wrong-environment keys fail at first
  // checkout call, but catching them at boot saves a confusing user-facing
  // error report.
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (stripeKey && !stripeKey.startsWith("sk_")) {
    missing.push({
      name: "STRIPE_SECRET_KEY",
      description:
        "Does not start with 'sk_' — this looks like the wrong key (publishable or webhook secret pasted by mistake)",
    });
  }
  const stripeWebhook = process.env.STRIPE_WEBHOOK_SECRET;
  if (stripeWebhook && !stripeWebhook.startsWith("whsec_")) {
    missing.push({
      name: "STRIPE_WEBHOOK_SECRET",
      description:
        "Does not start with 'whsec_' — this is not a valid Stripe webhook signing secret",
    });
  }

  if (missing.length === 0) {
    logger.info("Startup env check: all required secrets present");
    return;
  }

  const lines = missing
    .map((m) => `  - ${m.name}: ${m.description}`)
    .join("\n");
  const summary =
    `Startup env check FAILED — ${missing.length} required secret(s) missing or invalid:\n${lines}\n` +
    `Set these in Deployments → Secrets and redeploy.`;

  if (isProduction()) {
    logger.fatal({ missing: missing.map((m) => m.name) }, summary);
    // eslint-disable-next-line no-console
    console.error(summary);
    process.exit(1);
  } else {
    logger.warn({ missing: missing.map((m) => m.name) }, summary);
  }
}

/**
 * Sanity-check Modal endpoint URLs. Logs a warning per offending URL but
 * never blocks boot — the `/api/gpu-status` endpoint is the live signal.
 */
export function validateModalEndpoints(): void {
  for (const { env, expectedSubstr } of MODAL_ENDPOINTS) {
    const raw = process.env[env];
    if (!raw) {
      logger.warn({ env }, `Modal endpoint ${env} is not set`);
      continue;
    }
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      logger.warn({ env, value: raw }, `Modal endpoint ${env} is not a valid URL`);
      continue;
    }
    if (!url.hostname.endsWith(".modal.run")) {
      logger.warn(
        { env, hostname: url.hostname },
        `Modal endpoint ${env} hostname does not end in .modal.run`,
      );
    }
    if (!url.hostname.includes(expectedSubstr)) {
      logger.warn(
        { env, hostname: url.hostname, expectedSubstr },
        `Modal endpoint ${env} hostname does not match expected pattern — it may point to a stale or wrong app`,
      );
    }
  }
}
