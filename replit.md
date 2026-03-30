# NeuralViral

**AI-powered viral potential predictor for ads and social content.**

Upload a video, image, or URL and get a NeuralViral Score (0–100) from three real AI models running in sequence:
1. **TRIBE v2** — Meta FAIR's 980M-param multimodal brain encoding model (facebookresearch/tribev2 + facebook/tribev2 HuggingFace)
2. **MiroFish-Offline** — nikmcfly/MiroFish-Offline multi-agent social simulation (Flask+Neo4j architecture, LLM-driven)
3. **AutoResearch** — karpathy/autoresearch autonomous GPU optimization loop for content variant generation

## Monorepo Structure

```
artifacts/
  api-server/         — Express API server (TypeScript, port 8080)
  neural-virality/    — React + Vite frontend (port 22908, previewPath /)
  mockup-sandbox/     — Design canvas preview server

lib/
  api-spec/           — OpenAPI 3.1 spec + orval codegen config
  api-client-react/   — Generated React Query hooks (do NOT edit directly)
  api-zod/            — Generated Zod schemas (do NOT edit directly)
  db/                 — Drizzle ORM + PostgreSQL schema
  replit-auth-web/    — Shared useAuth hook for frontend

modal-services/       — Python Modal Labs GPU services (deploy separately)
  tribe_v2_service.py
  mirofish_service.py
  autoresearch_service.py
  deploy.sh           — Deploy all Modal services

scripts/              — One-off scripts (seed data, etc.)
```

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, TailwindCSS v4, Shadcn UI, Recharts, Framer Motion |
| Backend | Express 5, TypeScript, Drizzle ORM |
| Database | PostgreSQL (Replit managed) |
| Auth | Replit OIDC (openid-client, cookie sessions in PostgreSQL) |
| Billing | Stripe (Replit native connector, stripe-replit-sync) |
| GPU Inference | Modal Labs serverless A10G endpoints |
| AI Models | TRIBE v2, MiroFish-Offline, karpathy/autoresearch |

## API Endpoints

| Method | Path | Description |
|---|---|---|
| GET | /api/healthz | Health check |
| GET | /api/auth/user | Get current user (or null) |
| GET | /api/auth/login | Initiate Replit OIDC login |
| GET | /api/auth/callback | OIDC callback |
| GET | /api/auth/logout | Logout |
| POST | /api/upload | Upload file or URL for simulation |
| POST | /api/simulate | Start simulation |
| GET | /api/simulations | List user's simulations |
| GET | /api/simulations/:id | Get simulation details + result |
| GET | /api/simulations/:id/status | Poll simulation status |
| GET | /api/usage | Get user's monthly usage |
| GET | /api/videos | List all marketing videos (public) |
| GET | /api/videos/:id | Get single marketing video |
| POST | /api/videos/render | Trigger Remotion server-side render for a composition |
| POST | /api/storage/uploads/request-url | Request presigned URL for file upload |
| GET | /api/storage/objects/* | Serve uploaded object entities |
| GET | /api/storage/public-objects/* | Serve public assets (unconditional) |
| GET | /api/stripe/publishable-key | Get Stripe publishable key |
| GET | /api/stripe/products-with-prices | List Stripe products |
| POST | /api/stripe/checkout | Create checkout session |
| POST | /api/stripe/portal | Create customer portal session |
| GET | /api/stripe/subscription | Get user subscription |
| POST | /api/stripe/webhook | Stripe webhook (raw body, pre-json) |
| GET | /api/postiz/connection | Get Postiz connection status + channels |
| POST | /api/postiz/connection | Save Postiz API key and validate |
| DELETE | /api/postiz/connection | Remove Postiz connection |
| POST | /api/publish | Publish a content variant via Postiz |
| POST | /api/publish/:variantId/sync | Sync real engagement analytics for a variant |
| GET | /api/publish/simulation/:id | Get all published variants for a simulation |
| GET | /api/calibration | Get user's calibration profile |

## Simulation Pipeline

```
Upload (file/URL) → POST /api/upload → {uploadId}
                 → POST /api/simulate {uploadId} → {simulationId}
                 → Poll GET /api/simulations/:id/status every 2s:
                     pending → running_tribe → running_mirofish → running_autoresearch → completed
                 → GET /api/simulations/:id → full results
```

When `MODAL_TOKEN_ID` is set, the pipeline calls real Modal GPU services.
Without it (development), deterministic demo results are returned.

## Database Schema

- **sessions** — Replit OIDC sessions (mandatory)
- **users** — Users with Stripe fields (stripe_customer_id, tier, usage_this_month)
- **uploads** — Uploaded content (file path or URL)
- **simulations** — Simulation records with JSONB results
- **postiz_connections** — Per-user Postiz API key + cached channel list
- **published_variants** — Published content variants with Postiz post ID + frozen predicted metrics + real engagement data
- **user_calibration** — Per-user calibration profile (aggregated delta history for predicted vs actual metrics)
- **marketing_videos** — NeuralVirality promo video metadata (title, description, aesthetic, video_url, thumbnail_url, duration_seconds, rendered_at)
- Plus stripe-replit-sync managed tables (stripe_*)

## Social Publishing & Calibration (Task 5)

- **Settings page**: Users can enter their Postiz API key to connect. The key is validated against Postiz API and connected channels are displayed.
- **Result page**: Each variant card in AutoResearch Optimizations has a "Launch to Social" button. Clicking it opens a publisher panel showing predicted metrics, channel selection, optional schedule time, and submit.
- **Publishing**: POST /api/publish calls Postiz API to create the post and saves the variant with a frozen snapshot of predicted metrics.
- **Polling**: Background job (every 15 min) queries Postiz for real engagement analytics (impressions, shares, CTR, reach) for all published posts.
- **Real-World Performance**: When real data is available, a "Real-World Performance" section appears on each published variant card showing side-by-side predicted vs actual metrics with color-coded deltas and plain-language verdicts.
- **Calibration**: After real data arrives, a per-user calibration profile is built from all published simulations. New simulations apply the calibration offsets to displayed scores. A "Calibration Confidence" badge shows how many real campaigns back the adjustment.

## AI Video Generation & Social Publishing (Task 18)

Closes the full loop from AutoResearch suggestions to published social content via Veo 3.

### Feature Overview
- Each AutoResearch suggestion card on the Result page has a **"Generate 3 Videos"** button (Pro only)
- Clicking it expands an in-card panel showing 3 auto-constructed Veo 3 prompts (LLM-generated using [Camera/Shot] + [Subject] + [Action] + [Setting] + [Style/Lighting] + [Audio/SFX] formula, 75-125 words)
- User can review and edit prompts via "Edit Prompts" toggle before submitting
- 3 video variants are generated async with per-variant SSE progress (Queued → Generating → Ready)
- Generated videos play inline in a 3-column card grid
- Each card shows its re-scored NeuralViral Score and delta vs original (e.g., "+14 pts")
- "Post to Social" on each card opens the existing PublisherPanel, pre-filled with caption, platform hook, and a "Veo 3 video attached" indicator
- Generated variants are stored in `generated_variants` DB table

### New API Endpoints
| Method | Path | Description |
|---|---|---|
| GET | /api/simulations/:id/generate-variants/prompts | Build/return 3 editable Veo 3 prompts for a suggestion |
| POST | /api/simulations/:id/generate-variants | Start async Veo 3 generation (SSE stream) |
| GET | /api/simulations/:id/generated-variants | Load all stored generated variants |

### Veo 3 API Integration
- Set `GOOGLE_AI_STUDIO_API_KEY` (or `VEO3_API_KEY`) to enable real Veo 3 generation
- Model: `veo-3.0-generate-001` via `predictLongRunning` (async polling pattern, up to 8 min)
- Generated videos are uploaded to Replit Object Storage; a 7-day signed URL is stored in DB
- Without the API key, falls back to simulation mode using a public sample video URL
- Prompt building uses the OpenAI-compatible LLM (AI_INTEGRATIONS_OPENAI_BASE_URL) when available, else deterministic fallback

### New DB Table: `generated_variants`
Fields: id, simulationId, userId, suggestionIndex, variantIndex, prompt, status (queued/generating/ready/failed), videoUrl, thumbnailUrl, predictedScore, originalScore, errorMessage, timestamps

### New Component: `VideoGeneratorPanel.tsx`
Located in `artifacts/neural-virality/src/components/VideoGeneratorPanel.tsx`

## Multi-Video Comparison (Task 17)

Users can compare 2–3 videos side-by-side on the Simulate page.

- **Mode toggle** on `/simulate`: "Analyze 1 Video" (default) or "Compare up to 3 Videos" (requires auth)
- **Comparison mode UI**: Paste 2–3 URLs in URL slots; optional 3rd slot via "+ Add a 3rd video" button
- **Parallel simulation**: `POST /api/compare` accepts `uploadIds[]` (2–3), creates a `comparison_sessions` record, and fires simulations in parallel
- **Comparison dashboard**: `/compare/:comparisonId` polls all simulations, shows:
  - Progress cards while running
  - Metric cards per video (NVS, CTR, Share Prob, Velocity, Sentiment) once complete
  - Overlaid radar chart for all videos on the same axes
  - Per-metric winner row with trophy icon highlighting the best video per metric
  - Overall recommendation callout with composite virality score analysis
- **Individual report links**: Each video card links via `/results/:id?comparisonId=<id>`
- **Back to Comparison breadcrumb**: On Result pages opened from a comparison, the nav link becomes "Back to Comparison"

New DB table: `comparison_sessions` (id, userId, simulationIds JSONB, labels JSONB, createdAt)
New API routes: `POST /api/compare`, `GET /api/compare/:id`

## Video Gallery

The `/videos` page shows 6 NeuralVirality marketing video compositions:
1. **Cortical Pulse** — Dark cinematic brain-scan aesthetic
2. **Swarm Intelligence** — Abstract particle/swarm motion, 500+ AI personas
3. **Creator Hook** — Fast-paced TikTok-energy creator aesthetic
4. **Agency Pitch** — Clean data-forward agency/brand aesthetic
5. **Score Reveal** — Cinematic product demo with virality score counter
6. **Mind Science** — Editorial brain-science explainer

Each composition is a live React+Framer Motion animation embedded as a video card thumbnail. The full-screen player modal supports play/pause, seek, rewind 10s, forward 10s, replay, and download (when MP4 is available).

Server-side rendering via `POST /api/videos/render` uses `@remotion/renderer` to render MP4s when Chromium+ffmpeg are available, uploading results to Replit Object Storage.

Object storage is provisioned (DEFAULT_OBJECT_STORAGE_BUCKET_ID set). Files served via `/api/storage/objects/*`.

## Auth Flow

- Cookie-based sessions stored in PostgreSQL
- `useAuth()` from `@workspace/replit-auth-web` → hits `/api/auth/user`
- Login: redirect to `/api/auth/login?returnTo=/`
- OIDC callback: `/api/auth/callback`
- Logout: `/api/auth/logout`

## Billing

- Free: 5 simulations/month
- Pro: $49/month (Stripe subscription)
- Stripe connected via Replit native integration (no hardcoded keys)
- Webhook: POST /api/stripe/webhook (registered BEFORE express.json())

## Environment Variables (Required for Production)

| Variable | Source | Description |
|---|---|---|
| DATABASE_URL | Replit managed | PostgreSQL connection string |
| REPL_ID | Replit auto | Used as OIDC client_id |
| REPLIT_CONNECTORS_HOSTNAME | Replit auto | For Stripe connector |
| MODAL_TOKEN_ID | modal.com → Settings | Modal API token (for real GPU) |
| MODAL_TOKEN_SECRET | modal.com → Settings | Modal API secret |
| VEO3_API_KEY | Google AI Studio | Veo 3 video generation API key (optional; uses simulation if absent) |
| VEO3_ENDPOINT_URL | Google AI Studio | Veo 3 endpoint URL (required with VEO3_API_KEY) |

## Deploying Modal GPU Services

```bash
pip install modal
modal token set --token-id $MODAL_TOKEN_ID --token-secret $MODAL_TOKEN_SECRET
modal secret create neuralviral-hf-token HF_TOKEN=<your-hf-token>
bash modal-services/deploy.sh
```

After deploying, set `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` in Replit secrets.

## Key Development Notes

- **Never edit** `lib/api-client-react/` or `lib/api-zod/` — they are generated
- **After OpenAPI changes**: run `pnpm --filter @workspace/api-spec run codegen`
- **After DB schema changes**: run `pnpm --filter @workspace/db run push`
- **Stripe webhook MUST** be registered before `express.json()` in app.ts
- The frontend uses `wouter` for routing (not react-router-dom)
- Vite config uses `BASE_URL` for path-based routing under the proxy
