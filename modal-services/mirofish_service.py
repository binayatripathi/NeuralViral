"""MiroFish-Offline Modal Service — NeuralViral

Deterministic social-simulation heuristic that mirrors the MiroFish architecture
output schema without requiring any outbound LLM/OpenAI calls.

Architecture:
  1. Generate 200 diverse Twitter agent profiles (deterministic from content seed).
  2. Run a probability-weighted swarm simulation across 24 rounds.
  3. Derive NeuralViral output metrics from swarm engagement counts.

No external network calls required at inference time — all logic is self-contained.
No OpenAI or other LLM secrets needed.
"""

import modal
import os
import csv
import math
import random
import hashlib
import tempfile

app = modal.App("neuralviral-mirofish")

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
class MiroFishService:
    @modal.enter()
    def setup(self):
        print("MiroFish: deterministic heuristic simulation pipeline initialised")

    @modal.method()
    def simulate(
        self,
        content_type: str = "image",
        content_description: str = "advertisement",
        tribe_score: float = 70.0,
        file_path: str | None = None,
        url: str | None = None,
    ) -> dict:
        sim_dir = tempfile.mkdtemp(prefix="mirofish_")

        profile_csv = _generate_profile_csv(
            sim_dir=sim_dir,
            content_description=content_description,
            tribe_score=tribe_score,
        )

        sim_results = _run_heuristic_simulation(
            profile_csv=profile_csv,
            content_type=content_type,
            content_description=content_description,
            tribe_score=tribe_score,
        )

        return sim_results


# ── Profile generation ────────────────────────────────────────────────────────

def _generate_profile_csv(sim_dir: str, content_description: str, tribe_score: float) -> str:
    """Generate a deterministic 200-agent OASIS-compatible Twitter profile CSV."""
    profile_path = os.path.join(sim_dir, "twitter_profiles.csv")
    _write_static_profile_csv(profile_path, content_description, tribe_score)
    return profile_path


def _write_static_profile_csv(profile_path: str, content_description: str, tribe_score: float):
    """
    Write an OASIS-compatible Twitter profile CSV with 200 diverse personas.
    Each persona represents a distinct social archetype at a different network scale.
    Fully deterministic — seeded from content_description hash.
    """
    templates = [
        ("Tech Early Adopter",       "Twitter",   1200, 340, 2100,  0.72, "passionate about emerging technology, AI, and startups"),
        ("Gen-Z Creator",            "TikTok",    4800, 890, 1200,  0.85, "creates viral short-form content and drives trends"),
        ("Urban Professional",       "LinkedIn",   650, 210, 3400,  0.58, "career-focused and interested in business and leadership"),
        ("Skeptical Parent",         "Facebook",   280,  80, 1800,  0.34, "cautious consumer who researches before buying"),
        ("Gaming Streamer",          "YouTube",   7200, 1200, 890,  0.61, "live-streams games and reviews tech gadgets"),
        ("Fashion Blogger",          "Instagram", 3100, 560, 4200,  0.78, "covers fashion trends, beauty, and lifestyle"),
        ("Deal Hunter",              "Reddit",     890, 290, 1100,  0.52, "finds and shares the best deals and discounts"),
        ("College Student",          "Instagram", 1100, 450, 2300,  0.69, "budget-conscious with strong social influence in peer group"),
        ("Fitness Enthusiast",       "Instagram",  960, 310, 3100,  0.64, "shares workout routines and health product reviews"),
        ("Eco-Conscious Millennial", "Twitter",    710, 220, 1900,  0.55, "prioritises sustainability and ethical brands"),
        ("Small Business Owner",     "Facebook",   520, 180, 2800,  0.47, "evaluates products for business ROI"),
        ("Political Activist",       "Twitter",   1800, 620, 4500,  0.66, "amplifies messages aligned with social causes"),
        ("Health Professional",      "LinkedIn",   580, 190, 3200,  0.50, "evidence-driven consumer focused on health outcomes"),
        ("Rural Traditionalist",     "Facebook",   190,  60, 1200,  0.28, "values tradition and community recommendations"),
        ("Food and Culture Writer",  "Instagram", 2200, 480, 5100,  0.73, "reviews restaurants and cultural experiences"),
        ("Crypto Native",            "Twitter",   1600, 540, 3800,  0.67, "early adopter in Web3, DeFi, and digital assets"),
        ("Sports Fan",               "Twitter",    870, 280, 2900,  0.57, "follows sports closely and engages with brand sponsorships"),
        ("DIY Maker",                "YouTube",   2800, 610, 2200,  0.62, "builds and reviews tools and maker products"),
        ("Baby Boomer Executive",    "LinkedIn",   420, 130, 1600,  0.40, "senior decision-maker with B2B buying authority"),
        ("Suburban Parent",          "Facebook",   340, 110, 2000,  0.43, "family-oriented shopper focused on safety and value"),
    ]

    rng = random.Random(hashlib.md5(content_description.encode()).hexdigest())
    first_names = ["Alex","Blake","Casey","Dana","Drew","Emery","Finley","Gray","Harper","Indigo",
                   "Jamie","Jordan","Jules","Kit","Logan","Morgan","Parker","Quinn","Riley","Sam",
                   "Skyler","Taylor","Toni","Val","Wren","Alexis","Bailey","Cameron","Charlie","Devon"]
    last_names = ["Chen","Kim","Liu","Park","Rivera","Smith","Torres","Wang","Garcia","Brown",
                  "Davis","Wilson","Moore","Taylor","Anderson","Jackson","White","Harris","Martin","Thompson"]

    rows = []
    uid = 1
    for _round in range(10):
        for archetype, platform, base_followers, base_following, base_statuses, base_share_prob, bio_suffix in templates:
            name = f"{rng.choice(first_names)} {rng.choice(last_names)}"
            username = f"{name.lower().replace(' ', '_')}_{uid}"
            follower_jitter = int(rng.gauss(0, base_followers * 0.15))
            followers = max(50, base_followers + follower_jitter)
            following = max(20, base_following + int(rng.gauss(0, base_following * 0.1)))
            statuses = max(10, base_statuses + int(rng.gauss(0, base_statuses * 0.2)))
            bio = f"{archetype} — {bio_suffix}. Interested in: {content_description[:80]}"
            rows.append({
                "user_id": uid,
                "user_name": username,
                "name": name,
                "bio": bio,
                "follower_count": followers,
                "following_count": following,
                "statuses_count": statuses,
                "_archetype": archetype,
                "_base_share_prob": base_share_prob,
            })
            uid += 1

    fieldnames = ["user_id", "user_name", "name", "bio", "follower_count", "following_count", "statuses_count"]
    with open(profile_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow({k: row[k] for k in fieldnames})

    print(f"MiroFish: wrote {len(rows)} static agent profiles to {profile_path}")
    return rows


# ── Heuristic simulation engine ───────────────────────────────────────────────

_CONTENT_TYPE_BOOST = {
    "video":  0.18,
    "image":  0.10,
    "audio":  0.08,
    "text":   0.05,
}


def _run_heuristic_simulation(
    profile_csv: str,
    content_type: str,
    content_description: str,
    tribe_score: float,
) -> dict:
    """
    Probability-weighted swarm simulation across 24 rounds.
    Each agent independently decides whether to create a post, like, repost, or do nothing
    based on their archetype share probability, the tribe_score, and content_type.
    No LLM calls — entirely deterministic from inputs.
    """
    rng = random.Random(hashlib.md5(f"{content_description}{tribe_score:.1f}".encode()).hexdigest())

    # Re-read rows from file (or regenerate — we embed the profile metadata above)
    agents = _load_agents(profile_csv, content_description, tribe_score)

    content_boost = _CONTENT_TYPE_BOOST.get(content_type, 0.10)
    tribe_multiplier = 0.5 + (tribe_score / 100.0)  # 0.5 → 1.5

    total_posts = 1   # seed post
    total_likes = 0
    total_reposts = 0
    agent_actions: dict[int, int] = {}

    for round_idx in range(24):
        # Viral spread sigmoid: engagement peaks around round 8-12 then decays
        round_factor = math.sin(math.pi * round_idx / 24) * tribe_multiplier

        for agent in agents:
            agent_id = agent["user_id"]
            base_prob = agent["_base_share_prob"]
            p = base_prob * (0.3 + round_factor * 0.7) + content_boost

            roll = rng.random()
            action_count = agent_actions.get(agent_id, 0)

            # Cumulative thresholds — each band is additive so all branches are reachable:
            #   [0, p*0.15)       → CREATE_POST
            #   [p*0.15, p*0.45)  → LIKE_POST   (+0.30 wide)
            #   [p*0.45, p*0.65)  → REPOST      (+0.20 wide)
            #   [p*0.65, 1.0)     → DO_NOTHING
            if roll < p * 0.15:
                total_posts += 1
                agent_actions[agent_id] = action_count + 1
            elif roll < p * 0.45:
                total_likes += 1
                agent_actions[agent_id] = action_count + 1
            elif roll < p * 0.65:
                total_reposts += 1
                agent_actions[agent_id] = action_count + 1
            # else: DO_NOTHING

    n_agents = max(len(agent_actions), 1)
    total_posts = max(total_posts, 1)

    virality_velocity = round(float(total_reposts) / total_posts * (1 + tribe_score / 200), 2)
    engagement_rate = round(
        (total_likes + total_reposts * 3) / (total_posts * n_agents) * 100, 1
    )

    swarm_personas = [
        {
            "persona": f"Agent-{agent_id}",
            "platform": "Twitter",
            "share_probability": round(min(1.0, actions / 5.0), 2),
            "sentiment": "positive" if actions > 3 else "neutral",
        }
        for agent_id, actions in agent_actions.items()
    ]

    avg_share_probability = round(
        sum(p["share_probability"] for p in swarm_personas) / max(len(swarm_personas), 1), 3
    )
    positive_count = sum(1 for p in swarm_personas if p["sentiment"] == "positive")
    sentiment_score = round(positive_count / max(len(swarm_personas), 1), 3)

    peak_hour = max(range(24), key=lambda h: math.sin(math.pi * h / 24) * (1 + h / 48))
    cascade_timeline = []
    cumulative_reach = 0
    for h in range(24):
        hour_shares = max(0, int(total_reposts * math.sin(math.pi * h / 24) * 1.5))
        hour_reach = hour_shares * 450 + total_likes * 30 // 24
        cumulative_reach += hour_reach
        cascade_timeline.append({"hour": h, "shares": hour_shares, "reach": hour_reach})

    return {
        "virality_velocity": virality_velocity,
        "share_probability": avg_share_probability,
        "sentiment_score": sentiment_score,
        "peak_virality_hour": peak_hour,
        "total_projected_reach": cumulative_reach,
        "engagement_rate": engagement_rate,
        "swarm_personas": swarm_personas,
        "cascade_timeline": cascade_timeline,
        "platform_breakdown": {"Twitter": 100.0},
        "sentiment_distribution": {
            "positive": round(sentiment_score * 100, 1),
            "neutral": round((1.0 - sentiment_score) * 70, 1),
            "negative": round((1.0 - sentiment_score) * 30, 1),
        },
    }


def _load_agents(profile_csv: str, content_description: str, tribe_score: float) -> list[dict]:
    """Read agents from CSV and re-attach archetype share_prob metadata."""
    _ARCHETYPE_SHARE_PROB = {
        "Tech Early Adopter":       0.72,
        "Gen-Z Creator":            0.85,
        "Urban Professional":       0.58,
        "Skeptical Parent":         0.34,
        "Gaming Streamer":          0.61,
        "Fashion Blogger":          0.78,
        "Deal Hunter":              0.52,
        "College Student":          0.69,
        "Fitness Enthusiast":       0.64,
        "Eco-Conscious Millennial": 0.55,
        "Small Business Owner":     0.47,
        "Political Activist":       0.66,
        "Health Professional":      0.50,
        "Rural Traditionalist":     0.28,
        "Food and Culture Writer":  0.73,
        "Crypto Native":            0.67,
        "Sports Fan":               0.57,
        "DIY Maker":                0.62,
        "Baby Boomer Executive":    0.40,
        "Suburban Parent":          0.43,
    }
    default_prob = 0.55

    agents = []
    rng = random.Random(hashlib.md5(content_description.encode()).hexdigest())

    with open(profile_csv, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            uid = int(row["user_id"])
            bio = row.get("bio", "")
            matched_prob = default_prob
            for archetype, prob in _ARCHETYPE_SHARE_PROB.items():
                if archetype.lower() in bio.lower():
                    matched_prob = prob
                    break
            agents.append({
                "user_id": uid,
                "_base_share_prob": matched_prob,
            })

    return agents


# ── Health endpoint ───────────────────────────────────────────────────────────
@app.function(image=image, timeout=10)
@modal.fastapi_endpoint(method="GET")
def health() -> dict:
    return {"service": "mirofish", "status": "ok"}


# ── Web endpoint (called by NeuralViral API server) ───────────────────────────
@app.function(
    image=image,
    volumes={"/cache": model_cache},
    timeout=300,
)
@modal.fastapi_endpoint(method="POST")
def simulate(body: dict) -> dict:
    service = MiroFishService()
    return service.simulate.remote(
        content_type=body.get("content_type", "image"),
        content_description=body.get("content_description", "advertisement"),
        tribe_score=float(body.get("tribe_score", 70.0)),
        url=body.get("url"),
    )
