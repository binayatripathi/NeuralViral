# NeuralViral — Deployment Guide

This document is the operator runbook for taking NeuralViral from a working
workspace to a production deploy. It covers the manual steps that the
agent cannot perform on its own (platform/.replit edits, secret review)
plus the post-deploy smoke test.

## 1. Pre-flight checklist

Before clicking **Publish**, confirm each of the following.

### 1.1 Required production secrets

The API server runs `validateRequiredEnv()` at boot and **exits non-zero**
if any of these are missing in production. Set them in **Deployments →
Secrets**:

| Secret                       | Notes                                                     |
| ---------------------------- | --------------------------------------------------------- |
| `DATABASE_URL`               | Postgres connection string (Replit DB is fine).           |
| `REPL_ID`                    | OIDC client ID for Replit Auth.                           |
| `STATE_SIGNING_SECRET`       | 32+ random chars, used to sign OAuth state.               |
| `PRIVATE_OBJECT_DIR`         | Object-storage path for private uploads/videos.           |
| `PUBLIC_OBJECT_SEARCH_PATHS` | Comma-separated public object storage paths.              |
| `GOOGLE_AI_STUDIO_API_KEY`   | Google AI key used for Veo3 video generation.             |
| `MODAL_TOKEN_ID`             | Modal Labs auth token ID for GPU endpoints.               |
| `MODAL_TOKEN_SECRET`         | Modal Labs auth token secret for GPU endpoints.           |
| `TRIBE_ENDPOINT_URL`         | Modal endpoint URL for TRIBE v2 brain inference.          |
| `MIROFISH_ENDPOINT_URL`      | Modal endpoint URL for MiroFish swarm simulation.         |
| `AUTORESEARCH_ENDPOINT_URL`  | Modal endpoint URL for AutoResearch optimisation.         |

Optional but recommended:

- `TRIBE_HEALTH_URL`, `MIROFISH_HEALTH_URL`, `AUTORESEARCH_HEALTH_URL` —
  health probe URLs used by `/api/gpu-status`. The API logs warnings at
  boot if these don't match the expected `neuralviral-*-health.modal.run`
  shape (see `validateModalEndpoints()` in `lib/envValidation.ts`).
- `PRODUCTION_ORIGIN` — extra origin to allow through CORS / CSRF, e.g.
  a custom domain. Replit `*.replit.app` and `*.replit.dev` are
  pre-allowed.

Also required in production (boot will hard-fail if missing):

| Var                       | Why                                                                       |
| ------------------------- | ------------------------------------------------------------------------- |
| `STRIPE_SECRET_KEY`       | Credit-pack checkout sessions and customer portal (must start `sk_`).     |
| `STRIPE_WEBHOOK_SECRET`   | Verifying `checkout.session.completed` events (must start `whsec_`).      |
| `CSRF_SECRET`             | HMAC secret (32+ chars) used to sign double-submit CSRF cookies. See §4.  |

### 1.2 Modal endpoint sanity check

`validateModalEndpoints()` runs at boot and logs a warning per stale or
malformed Modal URL. After deploy, search the logs for
`Modal endpoint ... does not match expected pattern` — if you see one,
the deploy is pointing at an old Modal app and needs the env var
updated.

### 1.3 Deployment artifact registration

The published deployment includes whichever artifacts are listed under
`[[artifacts]]` in `.replit`. **Operator action required**: ensure the
list contains exactly the deployable artifacts:

```toml
[[artifacts]]
id = "artifacts/api-server"

[[artifacts]]
id = "artifacts/neural-virality"
```

The `mockup-sandbox` artifact is a local design canvas and should NOT
ship to production — remove its `[[artifacts]]` entry if present.

The agent cannot edit `.replit` directly (platform-managed file) — make
this change yourself before clicking Publish, or it will deploy the
wrong set of artifacts.

### 1.4 Database migrations / indexes

Drizzle schema includes new indexes (added in this hardening pass) on
`simulations.userId`, `generated_variants.simulationId`,
`published_variants.simulationId`, `usage_events.userId`, and
`rate_limit_events.userId`. They are created automatically the next time
`pnpm --filter @workspace/db push` runs against the production DB, which
happens as part of the deploy build. Confirm via:

```sql
SELECT indexname FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname LIKE '%_idx';
```

### 1.5 Stripe webhook

If credit purchases will be enabled in production:

1. In the Stripe dashboard, create a webhook endpoint pointing at
   `https://<your-domain>/api/stripe/webhook`.
2. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
3. The webhook route is exempt from CSRF and reads the raw body —
   no extra wiring needed.

### 1.6 Dev verification — last known good

The Modal services were redeployed and re-verified on 2026-04-18 against
real GPUs. Captured payloads live in
`modal-services/verification/*.json` and reproduce as:

```bash
# Aggregated status (API server fans out to all 3 Modal health probes
# in parallel; `available` is true only when every service is OK).
curl -fsS http://localhost:$PORT/api/gpu-status
# → {"available":true,"mode":"gpu","provider":"Modal Labs",
#    "services":{"tribe":{"ok":true},
#                "mirofish":{"ok":true},
#                "autoresearch":{"ok":true}}}

# Per-service deep health
curl -fsS https://binayatripathi--neuralviral-tribe-health.modal.run
# → {"service":"tribe-v2","status":"ok","gpu":"a10g",
#    "gated_models":{"facebook/tribev2":"ok",
#                    "meta-llama/Llama-3.2-3B":"ok"},
#    "hf_token_present":true}

curl -fsS https://binayatripathi--neuralviral-mirofish-health.modal.run
# → {"service":"mirofish","status":"ok"}

curl -fsS https://binayatripathi--neuralviral-autoresearch-health.modal.run
# → {"service":"autoresearch","status":"ok","gpu":"a10g"}
```

A real end-to-end TRIBE predict (POST to the predict web endpoint with a
direct mp4 URL) ran the full pipeline on A10G — model weights loaded,
12 video segments encoded, dataloader built, predictions returned
("Predicted 6 / 100 segments"). Confirms the original `uvx`/Llama-3.2-3B
blockers are resolved end-to-end, not just at the health-probe layer.

## 2. Publish

Use **Publish** in the workspace. The deploy:

1. Runs the repo-root build hook (from `.replit` `deployment.build`).
2. Builds each registered artifact:
   - `artifacts/api-server` → built JS, run as a long-lived process.
   - `artifacts/neural-virality` → built static SPA, served at the root.
3. Starts the API server. Boot order:
   - `validateRequiredEnv()` — exits non-zero if a secret is missing.
   - `validateModalEndpoints()` — warns on stale Modal URLs.
   - Process-level `unhandledRejection` / `uncaughtException` handlers
     are installed so the supervisor restarts cleanly on a crash
     instead of leaving the process hung.
   - `runMigrations()` for `stripe-replit-sync`.
   - `app.listen(PORT)`.

## 3. Post-deploy smoke test

Run these in order against the live URL. Fail fast — if anything is red,
roll back before continuing.

1. **API health**
   ```bash
   curl -fsS https://<your-domain>/api/healthz
   # → {"status":"ok"}
   ```
2. **GPU status** (Modal endpoints reachable)
   ```bash
   curl -fsS https://<your-domain>/api/gpu-status
   # → { "available": true, "mode": "gpu", ... }
   ```
3. **Frontend loads**: visit the root URL. The SPA should render the
   landing screen. If you see a generic "Something went wrong" page,
   the React error boundary caught a render exception — check browser
   console + server logs.
4. **Auth round-trip**: sign in via Replit Auth. The `/api/me` endpoint
   should return a user object after redirect.
5. **Run a demo simulation**: from the dashboard, run a short demo URL.
   The SSE stream (`/api/simulations/<id>/stream`) should emit progress
   events and end with `status: completed`.
6. **Credits page** (if Stripe is configured): visit Credits, kick off
   a Stripe Checkout. Use a test card to confirm the webhook lands
   (server logs show `stripe webhook` processed) and the balance
   increments.
7. **Background pollers**: tail logs for ~15 minutes after deploy. You
   should see exactly one `[PostizPoller]` and one `[AbTestPoller]`
   tick per interval (skipped ticks log at `debug` so they're hidden by
   default). The new `PublicFrameCleanup` poller runs every 6h.

## 4. CSRF / security headers

- `helmet()` is enabled with a default policy. CSP is intentionally off
  here because the SPA is served by a separate static artifact — wire
  CSP into the SPA's static config instead if you want one.
- `csrfGuard` enforces **two layers** for state-changing
  cookie-authenticated requests:
  1. `Origin` / `Referer` must match the allow list (Replit dev, .replit.app,
     or `PRODUCTION_ORIGIN`). This is the OWASP-recommended baseline check.
  2. **Double-submit CSRF token** (`csrf-csrf`): the SPA fetches a token
     from `GET /api/csrf-token` at startup and echoes it back in the
     `x-csrf-token` header on every POST/PUT/PATCH/DELETE. The signed
     cookie + matching header pair cannot be forged from a malicious
     origin. The SPA's `installCsrfFetch()` wrapper handles this
     transparently — application code keeps using plain `fetch`.
- Bearer-token requests (mobile, public share links) and the Stripe
  webhook (signature-verified on raw body) and the auth-callback /
  mobile-auth-token entry routes are exempt — they don't ride on the
  session cookie.
- **`CSRF_SECRET`** must be set in production (32+ char random string).
  In development the middleware silently falls back to `SESSION_SECRET`,
  but production deploys hard-fail at startup if it's missing — set it
  in Deployments → Secrets before the first deploy.

## 5. What to do if it breaks

- **Boot loop**: check the deploy logs for `Startup env check FAILED` —
  the missing secret name is in the message.
- **5xx on every request**: probably an upstream Modal or DB outage.
  Check `/api/healthz` (DB-free) vs `/api/gpu-status` (Modal-dependent).
- **Blank SPA**: the React error boundary should never let this happen.
  If the page is truly blank, the asset path is wrong — confirm
  `artifacts/neural-virality/.replit-artifact/artifact.toml`
  `services.production.publicDir` is `dist`.
- **Cross-origin POST rejected**: the request's `Origin` is not on the
  CSRF allow list. Add the origin to `PRODUCTION_ORIGIN` env var and
  redeploy.
