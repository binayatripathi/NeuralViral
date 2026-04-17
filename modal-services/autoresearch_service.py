"""AutoResearch Modal Service — NeuralViral

Rule-based virality variant generator that produces ranked content suggestions
without any outbound LLM or OpenAI calls.

Architecture:
  - Uses input metrics (neural_score, virality_velocity, share_probability)
    and swarm_reactions to derive variant improvement strategies.
  - Applies content-type-specific heuristic templates to generate actionable variants.
  - Scores each variant deterministically based on improvement potential.

No external network calls required — all logic is self-contained.
No OpenAI or other LLM secrets needed.
"""

import modal
import math
import random
import hashlib

app = modal.App("neuralviral-autoresearch")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "numpy>=1.26.0",
    )
)

model_cache = modal.Volume.from_name("neuralviral-model-cache", create_if_missing=True)


@app.cls(
    image=image,
    volumes={"/cache": model_cache},
    timeout=300,
    scaledown_window=60,
    min_containers=1,
)
class AutoResearchService:
    @modal.enter()
    def setup(self):
        print("AutoResearch: rule-based variant generator initialised")

    @modal.method()
    def optimize(
        self,
        content_type: str = "image",
        neural_score: float = 70.0,
        virality_velocity: float = 0.5,
        share_probability: float = 0.4,
        swarm_reactions: list | None = None,
        num_variants: int = 3,
        iterations: int = 2,
    ) -> dict:
        return _generate_variants(
            content_type=content_type,
            neural_score=neural_score,
            virality_velocity=virality_velocity,
            share_probability=share_probability,
            swarm_reactions=swarm_reactions or [],
            num_variants=num_variants,
            iterations=iterations,
        )


# ── Rule-based variant generation ─────────────────────────────────────────────

_CONTENT_STRATEGIES = {
    "video": [
        {
            "strategy": "Hook Optimization",
            "description": "Recut the opening 3 seconds to lead with the highest-emotion moment. Viewers decide within the first frame.",
            "improvements": ["Front-load emotional peak", "Remove slow intro sequence", "Add motion blur on first cut"],
            "score_delta": 8.5,
        },
        {
            "strategy": "Pacing Acceleration",
            "description": "Increase edit frequency by 40% and add rhythm cuts aligned with audio beats to sustain attention.",
            "improvements": ["Match cuts to music tempo", "Shorten static shots below 2s", "Use J-cuts for audio lead"],
            "score_delta": 6.2,
        },
        {
            "strategy": "Emotional Arc Restructure",
            "description": "Reorder scenes to follow tension-release-resolution pattern that triggers dopamine response cycles.",
            "improvements": ["Build anticipation in first third", "Place payoff at 70% mark", "Add social proof moment"],
            "score_delta": 7.1,
        },
        {
            "strategy": "Caption & Accessibility Layer",
            "description": "Add bold, high-contrast captions and a sound-off viewing mode. 85% of social video is watched muted.",
            "improvements": ["Bold subtitles on high-contrast background", "Visual storytelling without audio dependency", "Text overlays for key claims"],
            "score_delta": 5.4,
        },
        {
            "strategy": "Platform-Native Format",
            "description": "Reformat to vertical 9:16 for mobile-first platforms with native UI elements preserved.",
            "improvements": ["Vertical crop optimisation", "Safe zone text placement", "Thumbnail A/B test"],
            "score_delta": 4.8,
        },
    ],
    "image": [
        {
            "strategy": "Visual Hierarchy Redesign",
            "description": "Apply F-pattern eye-tracking principles. Place the primary message at the top-left entry point.",
            "improvements": ["Dominant focal point at F-pattern origin", "Contrast ratio ≥ 4.5:1 for readability", "Single clear CTA"],
            "score_delta": 7.8,
        },
        {
            "strategy": "Color Psychology Application",
            "description": "Shift palette to high-arousal colors (red/orange for urgency) or high-trust (blue/green for credibility) based on brand goal.",
            "improvements": ["Accent color contrast increased", "Emotional color temperature aligned to message", "Background decluttered"],
            "score_delta": 6.5,
        },
        {
            "strategy": "Human Face Integration",
            "description": "Feature a human face with direct eye contact. Faces increase engagement by 38% vs product-only imagery.",
            "improvements": ["Direct-gaze human subject", "Emotion-congruent expression", "Face at one-third grid line"],
            "score_delta": 9.1,
        },
        {
            "strategy": "Social Proof Overlay",
            "description": "Add user-count badge, star rating, or testimonial snippet directly in the creative.",
            "improvements": ["Trust indicator visible within 2s", "Number specificity (e.g. 47,293 users)", "Verified badge element"],
            "score_delta": 5.9,
        },
        {
            "strategy": "Scarcity & Urgency Signals",
            "description": "Incorporate countdown timer graphic or limited-quantity visual to trigger loss-aversion response.",
            "improvements": ["Time-limited offer indicator", "Stock scarcity signal", "Urgency CTA (Claim Now vs Learn More)"],
            "score_delta": 6.8,
        },
    ],
    "audio": [
        {
            "strategy": "Sonic Branding Hook",
            "description": "Introduce a 3-note mnemonic in the first 2 seconds that repeats at the end. Creates subconscious brand association.",
            "improvements": ["Distinctive audio logo", "Earworm melody structure", "Consistent pitch-to-brand mapping"],
            "score_delta": 7.3,
        },
        {
            "strategy": "Voice Pacing Calibration",
            "description": "Slow narration to 140 wpm (optimal for retention) and add 200ms pause before key claims.",
            "improvements": ["Reduced words-per-minute to retention range", "Strategic pause before CTA", "Breath-point alignment"],
            "score_delta": 5.6,
        },
        {
            "strategy": "Binaural Engagement Layer",
            "description": "Add subtle stereo-panning background texture that keeps the auditory cortex engaged without cognitive load.",
            "improvements": ["Stereo width increased on beds", "High-frequency shimmer for alertness", "Subfrequency reduced for clarity"],
            "score_delta": 4.9,
        },
        {
            "strategy": "Emotional Music Alignment",
            "description": "Synchronise music tempo (BPM) with content emotional arc — 120 BPM for excitement, 60-80 BPM for trust.",
            "improvements": ["BPM matched to message tone", "Key signature aligned to brand emotion", "Dynamic range compression for mobile"],
            "score_delta": 6.1,
        },
    ],
    "text": [
        {
            "strategy": "AIDA Copywriting Framework",
            "description": "Restructure text using Attention → Interest → Desire → Action sequence for maximum conversion.",
            "improvements": ["Attention-grabbing headline (≤8 words)", "Benefit-first body copy", "Single imperative CTA"],
            "score_delta": 8.2,
        },
        {
            "strategy": "Power Word Density Increase",
            "description": "Replace weak modifiers with high-arousal power words. Increase sensory language by 25%.",
            "improvements": ["Remove hedge words (might, could, perhaps)", "Add sensory verbs (feel, see, discover)", "Specificity in numbers and claims"],
            "score_delta": 6.4,
        },
        {
            "strategy": "Social Proof Integration",
            "description": "Embed a specific social proof data point (user count, expert endorsement, or metric) in the first 20 words.",
            "improvements": ["Specific number in headline", "Named authority quote", "User-generated testimonial snippet"],
            "score_delta": 7.0,
        },
        {
            "strategy": "Curiosity Gap Engineering",
            "description": "Open with an incomplete information loop that the reader must continue to close (Zeigarnik effect).",
            "improvements": ["Open-loop headline", "Teaser first sentence", "Pay-off buried in middle section"],
            "score_delta": 5.7,
        },
        {
            "strategy": "Formatting for Skim Reading",
            "description": "Break walls of text into scannable chunks: bold key phrases, add bullet points, limit paragraph to ≤3 sentences.",
            "improvements": ["Bold the single most important phrase per paragraph", "Bullet points for benefits list", "White space ratio ≥ 40%"],
            "score_delta": 4.5,
        },
    ],
}

_DEFAULT_STRATEGIES = _CONTENT_STRATEGIES["image"]


def _generate_variants(
    content_type: str,
    neural_score: float,
    virality_velocity: float,
    share_probability: float,
    swarm_reactions: list,
    num_variants: int,
    iterations: int,
) -> dict:
    strategies = _CONTENT_STRATEGIES.get(content_type, _DEFAULT_STRATEGIES)

    seed_str = f"{content_type}{neural_score:.1f}{virality_velocity:.3f}{share_probability:.3f}"
    rng = random.Random(hashlib.md5(seed_str.encode()).hexdigest())

    # Shuffle so we don't always pick the first N strategies
    shuffled = strategies[:]
    rng.shuffle(shuffled)
    chosen = shuffled[:num_variants]

    # Simulate iterative refinement — each iteration slightly amplifies the score delta
    iteration_boost = sum(
        (1.0 + 0.08 * i) for i in range(iterations)
    ) / max(iterations, 1)

    # Sentiment signal from swarm reactions shifts score deltas
    positive_reactions = sum(
        1 for r in swarm_reactions if isinstance(r, dict) and r.get("sentiment") == "positive"
    )
    sentiment_boost = 0.0
    if swarm_reactions:
        sentiment_ratio = positive_reactions / len(swarm_reactions)
        sentiment_boost = (sentiment_ratio - 0.5) * 4.0  # ±2.0 range

    unranked = []
    for strategy in chosen:
        base_delta = strategy["score_delta"] * iteration_boost + sentiment_boost
        jitter = rng.gauss(0, 0.8)
        raw_score = neural_score + base_delta + jitter
        variant_score = round(float(min(99.0, max(neural_score, raw_score))), 1)

        unranked.append({
            "description": f"[{strategy['strategy']}] {strategy['description']}",
            "score": variant_score,
            "improvements": strategy["improvements"],
        })

    # Sort descending by score so rank 1 is always the best variant
    unranked.sort(key=lambda v: v["score"], reverse=True)
    variants = [{"rank": i + 1, **v} for i, v in enumerate(unranked)]

    best_score = max((v["score"] for v in variants), default=neural_score)

    iteration_log = [
        {
            "iteration": i + 1,
            "best_score": round(neural_score + (best_score - neural_score) * (i + 1) / iterations, 1),
            "strategy_applied": chosen[min(i, len(chosen) - 1)]["strategy"] if chosen else "baseline",
        }
        for i in range(iterations)
    ]

    return {
        "content_variants": variants,
        "optimized_virality_score": round(float(best_score), 1),
        "predicted_ctr": round(min(0.25, best_score / 100.0 * 0.22), 4),
        "iteration_log": iteration_log,
    }


# ── Health endpoint ───────────────────────────────────────────────────────────
@app.function(image=image, timeout=10)
@modal.fastapi_endpoint(method="GET")
def health() -> dict:
    """Returns service identity and status. Used by /api/gpu-status probe."""
    return {"service": "autoresearch", "status": "ok", "gpu": "none"}


# ── Web endpoint (called by NeuralViral API server) ───────────────────────────
@app.function(
    image=image,
    volumes={"/cache": model_cache},
    timeout=120,
)
@modal.fastapi_endpoint(method="POST")
def optimize(body: dict) -> dict:
    service = AutoResearchService()
    return service.optimize.remote(
        content_type=body.get("content_type", "image"),
        neural_score=float(body.get("neural_score", 70.0)),
        virality_velocity=float(body.get("virality_velocity", 0.5)),
        share_probability=float(body.get("share_probability", 0.4)),
        swarm_reactions=body.get("swarm_reactions", []),
        num_variants=int(body.get("num_variants", 3)),
        iterations=int(body.get("iterations", 2)),
    )
