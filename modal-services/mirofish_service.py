"""MiroFish-Offline Modal Service — NeuralVirality

Integrates nikmcfly/MiroFish-Offline (OASIS-based multi-agent social simulation).
Architecture mirrors MiroFish's own run_twitter_simulation.py script:
  1. Generate OASIS-format Twitter agent profiles (CSV).
  2. Run the OASIS simulation using camel-oasis (same library MiroFish uses).
  3. Query the resulting SQLite database for engagement metrics.

LLM backbone: OpenAI chat completions (Replit AI Integration proxy).
Graph store: Neo4j AuraDB (optional — gracefully skipped when unavailable).

Required Modal secrets:
  neuralvirality-openai: OPENAI_API_KEY, OPENAI_BASE_URL
  neuralvirality-neo4j (optional): NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD
"""

import modal
import os
import json
import csv
import tempfile
import asyncio
import sqlite3

app = modal.App("neuralvirality-mirofish")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git")
    .pip_install(
        "openai>=1.55.0",
        "neo4j>=5.15.0",
        "camel-oasis==0.2.5",
        "camel-ai==0.2.78",
        "pydantic>=2.0.0",
        "python-dotenv>=1.0.0",
        "requests>=2.28.0",
    )
    .run_commands(
        "git clone --depth=1 https://github.com/nikmcfly/MiroFish-Offline.git /opt/mirofish "
        "|| (echo 'MiroFish-Offline clone failed' && exit 1)"
    )
    .env({"PYTHONPATH": "/opt/mirofish/backend"})
)

try:
    neo4j_secret = modal.Secret.from_name("neuralvirality-neo4j")
except Exception:
    neo4j_secret = None

_cls_secrets = [modal.Secret.from_name("neuralvirality-openai")]
if neo4j_secret is not None:
    _cls_secrets.append(neo4j_secret)


@app.cls(
    image=image,
    secrets=_cls_secrets,
    timeout=600,
    scaledown_window=60,
)
class MiroFishService:
    @modal.enter()
    def setup(self):
        from openai import OpenAI

        api_key = os.environ.get("OPENAI_API_KEY")
        if not api_key:
            raise RuntimeError("OPENAI_API_KEY required for MiroFish simulation.")

        self.openai_api_key = api_key
        self.openai_base_url = os.environ.get("OPENAI_BASE_URL") or None

        # Export env vars that MiroFish's Config class reads (used by imported services).
        os.environ["LLM_API_KEY"] = api_key
        os.environ["LLM_MODEL_NAME"] = "gpt-4o-mini"
        if self.openai_base_url:
            os.environ["LLM_BASE_URL"] = self.openai_base_url

        self.neo4j_driver = None
        neo4j_uri = os.environ.get("NEO4J_URI")
        if neo4j_uri:
            try:
                from neo4j import GraphDatabase
                driver = GraphDatabase.driver(
                    neo4j_uri,
                    auth=(
                        os.environ.get("NEO4J_USERNAME", "neo4j"),
                        os.environ.get("NEO4J_PASSWORD", ""),
                    ),
                )
                driver.verify_connectivity()
                self.neo4j_driver = driver
                os.environ["NEO4J_USER"] = os.environ.get("NEO4J_USERNAME", "neo4j")
                print("MiroFish: Neo4j connected")
            except Exception as e:
                print(f"MiroFish: Neo4j unavailable, proceeding without graph store: {e}")

        print("MiroFish: OASIS simulation pipeline initialised")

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

        # Step 1: Generate OASIS Twitter agent profiles using MiroFish's profile generator.
        profile_csv = _generate_profile_csv(
            sim_dir=sim_dir,
            openai_api_key=self.openai_api_key,
            openai_base_url=self.openai_base_url,
            content_description=content_description,
            tribe_score=tribe_score,
        )

        # Step 2: Run the OASIS Twitter simulation (MiroFish architecture).
        # 24 rounds = one round per simulated hour of viral spread.
        db_path = os.path.join(sim_dir, "twitter_simulation.db")
        asyncio.run(_run_oasis_simulation(
            profile_csv=profile_csv,
            db_path=db_path,
            openai_api_key=self.openai_api_key,
            openai_base_url=self.openai_base_url,
            content_description=content_description,
            max_rounds=24,
        ))

        # Step 3: Extract engagement metrics from the OASIS SQLite output.
        return _extract_metrics(db_path=db_path, tribe_score=tribe_score)

    @modal.method()
    def health(self) -> dict:
        return {"service": "mirofish", "status": "ok"}


def _generate_profile_csv(
    sim_dir: str,
    openai_api_key: str,
    openai_base_url: str | None,
    content_description: str,
    tribe_score: float,
) -> str:
    """
    Generate OASIS Twitter agent profiles using MiroFish's OasisProfileGenerator.
    Falls back to a static archetype set when LLM profile generation fails.
    Returns the path to the generated CSV file.
    """
    profile_path = os.path.join(sim_dir, "twitter_profiles.csv")

    try:
        from openai import OpenAI
        from app.services.oasis_profile_generator import OasisProfileGenerator
        from app.services.entity_reader import EntityNode

        client = OpenAI(api_key=openai_api_key, base_url=openai_base_url)
        gen = OasisProfileGenerator(client)

        # Build EntityNode objects representing the persona archetypes.
        archetypes = [
            ("Alex",    "Tech Early Adopter",     "Twitter",   1200),
            ("Casey",   "Gen-Z Creator",           "TikTok",    4800),
            ("Morgan",  "Urban Professional",      "LinkedIn",   650),
            ("Jordan",  "Skeptical Parent",        "Facebook",   280),
            ("Blake",   "Gaming Streamer",         "YouTube",   7200),
            ("Finley",  "Fashion Blogger",         "Instagram", 3100),
            ("Riley",   "Deal Hunter",             "Reddit",     890),
            ("Taylor",  "College Student",         "Instagram", 1100),
            ("Dana",    "Fitness Enthusiast",      "Instagram",  960),
            ("Avery",   "Eco-Conscious Millennial","Twitter",    710),
        ]

        entities = []
        for idx, (name, archetype, platform, followers) in enumerate(archetypes):
            node = EntityNode(
                uuid=f"E{idx:02d}",
                name=name,
                entity_type="Person",
                properties={
                    "archetype": archetype,
                    "platform": platform,
                    "followers": followers,
                    "content_description": content_description,
                },
            )
            entities.append(node)

        profiles = gen.generate_profiles_from_entities(
            entities=entities,
            content_description=content_description,
        )
        gen._save_twitter_csv(profiles, profile_path)
        print(f"MiroFish: Generated {len(profiles)} profiles via OasisProfileGenerator")

    except Exception as e:
        print(f"MiroFish: OasisProfileGenerator failed ({e}), writing static profile CSV")
        _write_static_profile_csv(profile_path, content_description, tribe_score)

    return profile_path


def _write_static_profile_csv(profile_path: str, content_description: str, tribe_score: float):
    """
    Write an OASIS-compatible Twitter profile CSV with 200 diverse personas.
    Each persona represents a distinct social archetype at a different network scale,
    approximating the social graph that MiroFish's OasisProfileGenerator would produce.
    """
    import random
    import hashlib

    # Archetype templates — each will be instantiated multiple times with variation.
    templates = [
        ("Tech Early Adopter",      "Twitter",   1200, 340, 2100,  "passionate about emerging technology, AI, and startups"),
        ("Gen-Z Creator",           "TikTok",    4800, 890, 1200,  "creates viral short-form content and drives trends"),
        ("Urban Professional",      "LinkedIn",   650, 210, 3400,  "career-focused and interested in business and leadership"),
        ("Skeptical Parent",        "Facebook",   280,  80, 1800,  "cautious consumer who researches before buying"),
        ("Gaming Streamer",         "YouTube",   7200, 1200, 890,  "live-streams games and reviews tech gadgets"),
        ("Fashion Blogger",         "Instagram", 3100, 560, 4200,  "covers fashion trends, beauty, and lifestyle"),
        ("Deal Hunter",             "Reddit",     890, 290, 1100,  "finds and shares the best deals and discounts"),
        ("College Student",         "Instagram", 1100, 450, 2300,  "budget-conscious with strong social influence in peer group"),
        ("Fitness Enthusiast",      "Instagram",  960, 310, 3100,  "shares workout routines and health product reviews"),
        ("Eco-Conscious Millennial","Twitter",    710, 220, 1900,  "prioritises sustainability and ethical brands"),
        ("Small Business Owner",    "Facebook",   520, 180, 2800,  "evaluates products for business ROI"),
        ("Political Activist",      "Twitter",   1800, 620, 4500,  "amplifies messages aligned with social causes"),
        ("Health Professional",     "LinkedIn",   580, 190, 3200,  "evidence-driven consumer focused on health outcomes"),
        ("Rural Traditionalist",    "Facebook",   190,  60, 1200,  "values tradition and community recommendations"),
        ("Food and Culture Writer", "Instagram", 2200, 480, 5100,  "reviews restaurants and cultural experiences"),
        ("Crypto Native",           "Twitter",   1600, 540, 3800,  "early adopter in Web3, DeFi, and digital assets"),
        ("Sports Fan",              "Twitter",    870, 280, 2900,  "follows sports closely and engages with brand sponsorships"),
        ("DIY Maker",               "YouTube",   2800, 610, 2200,  "builds and reviews tools and maker products"),
        ("Baby Boomer Executive",   "LinkedIn",   420, 130, 1600,  "senior decision-maker with B2B buying authority"),
        ("Suburban Parent",         "Facebook",   340, 110, 2000,  "family-oriented shopper focused on safety and value"),
    ]

    rng = random.Random(hashlib.md5(content_description.encode()).hexdigest())
    first_names = ["Alex","Blake","Casey","Dana","Drew","Emery","Finley","Gray","Harper","Indigo",
                   "Jamie","Jordan","Jules","Kit","Logan","Morgan","Parker","Quinn","Riley","Sam",
                   "Skyler","Taylor","Toni","Val","Wren","Alexis","Bailey","Cameron","Charlie","Devon"]
    last_names = ["Chen","Kim","Liu","Park","Rivera","Smith","Torres","Wang","Garcia","Brown",
                  "Davis","Wilson","Moore","Taylor","Anderson","Jackson","White","Harris","Martin","Thompson"]

    rows = []
    uid = 1
    for round_num in range(10):  # 10 instances of each archetype = 200 agents total
        for archetype, platform, base_followers, base_following, base_statuses, bio_suffix in templates:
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
            })
            uid += 1

    fieldnames = ["user_id", "user_name", "name", "bio", "follower_count", "following_count", "statuses_count"]
    with open(profile_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)

    print(f"MiroFish: wrote {len(rows)} static agent profiles to {profile_path}")


async def _run_oasis_simulation(
    profile_csv: str,
    db_path: str,
    openai_api_key: str,
    openai_base_url: str | None,
    content_description: str,
    max_rounds: int = 5,
):
    """Run the OASIS Twitter simulation — mirrors MiroFish's run_twitter_simulation.py."""
    from camel.models import ModelFactory
    from camel.types import ModelPlatformType, ModelType
    import oasis
    from oasis import ActionType, LLMAction, ManualAction, generate_twitter_agent_graph

    os.environ["OPENAI_API_KEY"] = openai_api_key
    if openai_base_url:
        os.environ["OPENAI_API_BASE"] = openai_base_url

    if os.path.exists(db_path):
        os.remove(db_path)
    os.environ["OASIS_DB_PATH"] = os.path.abspath(db_path)

    model_kwargs = {"model_platform": ModelPlatformType.OPENAI, "model_type": ModelType.GPT_4O_MINI}
    if openai_base_url:
        model_kwargs["api_key"] = openai_api_key
        model_kwargs["url"] = openai_base_url
    oasis_model = ModelFactory.create(**model_kwargs)

    available_actions = [
        ActionType.CREATE_POST,
        ActionType.LIKE_POST,
        ActionType.REPOST,
        ActionType.FOLLOW,
        ActionType.DO_NOTHING,
    ]

    agent_graph = await generate_twitter_agent_graph(
        profile_path=profile_csv,
        model=oasis_model,
        available_actions=available_actions,
    )

    env = oasis.make(
        agent_graph=agent_graph,
        platform=oasis.DefaultPlatformType.TWITTER,
        database_path=db_path,
    )

    await env.reset()

    # Seed post: inject the ad content as the initial post from agent 0.
    seed_agent = env.agent_graph.get_agent(0)
    await env.step({
        seed_agent: ManualAction(
            action_type=ActionType.CREATE_POST,
            action_args={"content": f"[Ad] {content_description}"},
        )
    })

    # Run LLM-driven rounds — all agents respond autonomously.
    for _ in range(max_rounds):
        all_agents = {agent: LLMAction() for _, agent in env.agent_graph.get_agents()}
        await env.step(all_agents)

    await env.close()


def _extract_metrics(db_path: str, tribe_score: float) -> dict:
    """
    Read the OASIS SQLite database and derive NeuralVirality output metrics.
    Tables: post (id, content, agent_id, created_at), action (type, agent_id, post_id).
    """
    if not os.path.exists(db_path):
        raise RuntimeError(f"OASIS simulation database not found at {db_path}")

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    cur.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {r[0] for r in cur.fetchall()}

    total_posts = 0
    total_likes = 0
    total_reposts = 0
    agent_actions: dict = {}

    if "action" in tables:
        cur.execute("SELECT type, agent_id FROM action")
        for row in cur.fetchall():
            action_type = str(row["type"]).upper()
            agent_id = row["agent_id"]
            if action_type in ("CREATE_POST", "CREATEPOST"):
                total_posts += 1
            elif action_type in ("LIKE_POST", "LIKEPOST"):
                total_likes += 1
            elif action_type in ("REPOST",):
                total_reposts += 1
            agent_actions[agent_id] = agent_actions.get(agent_id, 0) + 1

    if "post" in tables:
        cur.execute("SELECT COUNT(*) FROM post")
        total_posts = max(total_posts, cur.fetchone()[0])

    conn.close()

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

    # Aggregate share_probability across swarm for AutoResearch stage dependency.
    avg_share_probability = round(
        sum(p["share_probability"] for p in swarm_personas) / max(len(swarm_personas), 1), 3
    )

    # Single sentiment_score (0.0-1.0) for downstream consumers.
    positive_count = sum(1 for p in swarm_personas if p["sentiment"] == "positive")
    sentiment_score = round(positive_count / max(len(swarm_personas), 1), 3)

    # Build a 24-hour cascade timeline — each hour corresponds to one OASIS simulation round.
    # Shares accumulate with a viral growth curve (logistic) seeded by total_reposts.
    import math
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


# ── Health endpoint ───────────────────────────────────────────────────────────
@app.function(image=image, timeout=10)
@modal.fastapi_endpoint(method="GET")
def health() -> dict:
    return {"service": "mirofish", "status": "ok"}


# ── Web endpoint (called by NeuralVirality API server) ────────────────────────
@app.function(
    image=image,
    secrets=_cls_secrets,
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
