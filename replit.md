# NeuralViral — Commercial Ad-Review Platform

NeuralViral is a single-flow product that gives marketers a free neural review of any video or visual ad and lets them spend credits on AI-driven improvements (Veo 3 variants, A/B tests, winner verdicts) shaped by their personal Winning Ads Fingerprint.

## Product flow

1. **Free review** — User uploads a file or pastes a URL on `/`. The simulator runs Modal-only GPU inference and shows the NeuralViral Score, brain-region heatmap, swarm insights, and a Fingerprint similarity badge if the user has marked any prior wins.
2. **Mark as Winner** — One click on the Result page folds the ad into the user's `winning_fingerprints` aggregate. Future reviews are biased by cosine similarity to that fingerprint.
3. **Improve (paid)** — User generates two Veo 3 variants for any insight (2 credits per Improve action). Variants stream in with queue / generating / ready status.
4. **Publish & A/B (paid)** — Generated variants can be published to Postiz channels, grouped into an A/B test, and the background poller selects a winner using a configurable threshold.

## Architecture

Monorepo (pnpm workspaces). Three artifacts:

| Artifact | Path | Role |
|----------|------|------|
| `neural-virality` | `artifacts/neural-virality` | Vite + React frontend (single-page review/result/settings). |
| `api-server` | `artifacts/api-server` | Express API, SSE pipeline runner, Stripe webhooks, Postiz proxy, A/B test poller. |
| `mockup-sandbox` | `artifacts/mockup-sandbox` | Internal design canvas. |

Shared packages live in `lib/`:
- `@workspace/db` — Drizzle ORM schema + Postgres pool. Tables: `users`, `sessions`, `simulations`, `postiz_connections`, `published_variants`, `user_calibration`, `generated_variants`, `winning_fingerprints`, `ab_tests`, `winner_decisions`.
- `@workspace/replit-auth-*` — Replit auth helpers.
- `@workspace/api-*` — OpenAPI spec + generated React Query client.

## Inference posture (Modal-only)

`simulate.ts` uses Modal Labs GPU inference exclusively. There is **no LLM fallback**. If Modal is unreachable the simulation status is set to `failed` with the message `"GPU temporarily unavailable"`. The only exception is the demo path (`uploadId` absent), which returns deterministic sample data so visitors can see the product without signing in.

`fingerprintSimilarity` (cosine over brain-region scores vs the user's aggregate) is added to the result JSON when the user has at least one Winner.

## Commercial model

- **Reviews are free and unlimited** for signed-in users.
- **Improvement Credits** (`users.improvement_credits_balance`) are consumed at 1 credit per Veo 3 variant. Each Improve action generates 2 variants, so it costs 2 credits.
- Credit packs are sold via Stripe Checkout (`POST /api/credits/checkout` with `pack` ∈ `starter | growth | pro`). The webhook credits the user on `checkout.session.completed` when `metadata.type === "credits"`.
- Legacy `tier`/`simulationsUsedThisMonth` columns are kept for historical data but no longer enforce limits.

## Winning Ads Fingerprint

- `POST /api/simulations/:id/mark-winner` — flags a sim as winner and updates the user's `winning_fingerprints` row using an incremental mean over the brain-region vector and NVS.
- `GET /api/fingerprint` — returns the current aggregate (sample count, avg NVS, region vector, updated_at).
- Frontend: Result page shows a "Mark as Winner" button + similarity badge; Settings page surfaces the fingerprint card.

## A/B testing

- `POST /api/ab-tests` (variants from a sim) and `GET /api/ab-tests/:id`.
- A 10-minute background poller (`pollAbTestDecisions`) reads Postiz analytics, applies the configured threshold, and writes a `winner_decisions` row. Tests time out at 24 h (interim) and 72 h (hard).

## Important API endpoints

| Method | Path | Purpose |
|--------|------|---------|
| POST | /api/upload | Upload or register a URL for review |
| POST | /api/simulate | Start a Modal review (free) |
| GET  | /api/simulations/:id/stream | SSE for review progress |
| GET  | /api/simulations/:id/result | Final result JSON (incl. fingerprintSimilarity) |
| POST | /api/simulations/:id/mark-winner | Add to fingerprint |
| GET  | /api/fingerprint | Current user fingerprint |
| GET  | /api/usage | `{ credits, tier, used, limit }` |
| GET  | /api/credits | Balance + pack catalog |
| POST | /api/credits/checkout | Stripe Checkout for a credit pack |
| POST | /api/video/generate | Generate Veo 3 variants (charges credits) |
| GET  | /api/postiz/connection | Postiz status + channels |
| POST | /api/ab-tests | Create A/B test |
| GET  | /api/ab-tests/:id | Status + winner decision |

## Removed surfaces

The following pages, components, schema tables, and routes have been removed in this revamp:

- Pages: `Landing.tsx`, `Dashboard.tsx`, `Compare.tsx`, `Videos.tsx`, `Pricing.tsx`.
- Components: `videos/`, `VideoModal.tsx`, `VideoPublishModal.tsx`.
- API routes: `compare.ts`, `videos.ts`.
- Schema tables: `comparison_sessions`, `marketing_videos`, `usage_limits`.
- LLM-fallback pipeline (`ai-virality-analysis.ts`, `videoSeed.ts`).

Legacy URL paths (`/dashboard`, `/pricing`, `/videos`, `/compare/:id`) redirect to the new single flow.

## Production deployment

The app deploys to **Replit Autoscale** (`.replit` → `deploymentTarget = "autoscale"`).
Autoscale spins instances up and down at will, so the app must be stateless across
processes. Three guarantees that keep it safe:

1. **OAuth state is stateless** — `lib/auth.ts` signs the PKCE verifier + nonce + returnTo
   into the `state` parameter using HMAC-SHA256. The callback verifies the signature so
   any instance can complete the login.
2. **Background pollers use Postgres advisory locks** — `pollPublishedPosts` (15-min)
   and `pollAbTestDecisions` (10-min) wrap their tick body in
   `pg_try_advisory_lock(...)` via `lib/advisoryLock.ts`. Only one instance per tick
   actually runs the work; the others skip immediately.
3. **Uploads go straight to object storage** — `multer.memoryStorage()` buffers the
   request body, `simulate.ts → uploadBufferToStorage` streams it to the private
   bucket, and the storage path is stored on `uploads.file_path`. The simulation
   pipeline reads from object storage on whichever instance picks up the work.

### Rate limiting

Cross-instance limits are enforced by the `rate_limit_events` Postgres table
(`middlewares/rateLimit.ts`).

| Endpoint | Free | Pro |
|----------|------|-----|
| `POST /api/simulate` | 5/min, 50/day | 20/min, 500/day |
| `POST /api/simulations/:id/generate-variants` | 2/min, 20/day | 10/min, 200/day |

Exceeding a limit returns `HTTP 429` with a `Retry-After` header.

### Required production environment variables

The variables below are needed by the deployed app. **Anything in the
"shared" environment scope is automatically inherited by production — do
NOT mirror those into Deployments → Secrets.** Only the values that are
not already in shared scope (notably the live Stripe keys) need to be
added explicitly to **Deployments → Secrets** before clicking Publish.

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | Postgres connection string (auto-set by Replit Postgres). |
| `REPL_ID` | OIDC client ID for Replit Auth. |
| `STATE_SIGNING_SECRET` | Random 32+ byte secret used to HMAC-sign OAuth state. Falls back to `SESSION_SECRET` then `REPL_ID` — set explicitly in production. |
| `SESSION_SECRET` | Optional second secret used for session signing. |
| `ISSUER_URL` | OIDC issuer (defaults to `https://replit.com/oidc`). |
| `PRODUCTION_ORIGIN` | The frontend origin allowed by CORS (e.g. `https://neuralviral.replit.app`). |
| `AI_INTEGRATIONS_OPENAI_API_KEY` | OpenAI proxy key for prompt building & re-scoring. |
| `GOOGLE_AI_STUDIO_API_KEY` | Google AI key used for Veo3 video generation. |
| `MODAL_TOKEN_ID` / `MODAL_TOKEN_SECRET` | Modal Labs auth token for the GPU Modal endpoints. |
| `HF_TOKEN` | HuggingFace token used inside Modal containers to download gated models (`facebook/tribev2`, `meta-llama/Llama-3.2-3B`). Both gated repos must be approved for the token's account or TRIBE will return HTTP 500. |
| `CSRF_SECRET` | Random 32+ byte secret used to HMAC double-submit CSRF tokens. |
| `TRIBE_ENDPOINT_URL` | Modal endpoint for TRIBE v2 inference (host: `binayatripathi--neuralviral-tribe-predict.modal.run`). |
| `TRIBE_HEALTH_URL` | Modal health probe for the GPU status banner. |
| `MIROFISH_ENDPOINT_URL` | Modal endpoint for MiroFish swarm sim (host: `binayatripathi--neuralviral-mirofish-predict.modal.run`). |
| `MIROFISH_HEALTH_URL` | Modal health probe. |
| `AUTORESEARCH_ENDPOINT_URL` | Modal endpoint for AutoResearch optimisation (host: `binayatripathi--neuralviral-autoresearch-predict.modal.run`). |
| `AUTORESEARCH_HEALTH_URL` | Modal health probe. |

| `PRIVATE_OBJECT_DIR` | Object-storage path for private uploads/videos (e.g. `/<bucket>/private`). |
| `PUBLIC_OBJECT_SEARCH_PATHS` | Comma-separated public object paths. |
| `STRIPE_SECRET_KEY` | Stripe secret key (live mode for production). |
| `STRIPE_PUBLISHABLE_KEY` | Stripe publishable key (live mode for production). |
| `STRIPE_WEBHOOK_SECRET` | Endpoint signing secret for `/api/stripe/webhook`. |
| `PORT` | Set automatically by Autoscale. |

> **Secret posture (current):** All Modal/HF tokens, endpoint URLs, plus
> `STATE_SIGNING_SECRET` and `CSRF_SECRET` are stored in the **shared**
> environment scope, so both dev and prod inherit them automatically — no
> separate Deployments → Secrets mirroring needed for these. Stripe live
> keys must still be added to the **production** scope before enabling paid
> Improve / credit purchases.

### Smoke test (after each deploy)

1. `curl https://<app>.replit.app/api/healthz` → `{"status":"ok"}`.
2. Open the deployed URL, click **Log in**, complete the OIDC flow on iOS Safari.
   The callback should land back on `/` (no `Auth callback failed` toast).
3. Upload a small image, run a simulation, watch the SSE stream complete.
4. Generate one Veo3 variant via the **Improve** action.
5. Connect Postiz and publish the variant; confirm a `published_variants` row appears.

## Licensing

See `LICENSE_TRIBE_V2.md` for the TRIBE v2 commercial-use posture.
