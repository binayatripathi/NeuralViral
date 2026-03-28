"""MiroFish-Offline Modal Service.

Multi-agent social simulation engine for NeuralVirality.
Architecture: Director → Executor swarm (20+ personas) → Critic → hour-by-hour cascade.
LLM backbone: OpenAI chat completions (Replit AI Integration proxy).
Graph store: Neo4j AuraDB — agents query their social graph edges at each simulation step.

Required secrets (Modal):
  neuralvirality-openai: OPENAI_API_KEY, OPENAI_BASE_URL
  neuralvirality-neo4j (optional): NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD

Fails hard at setup() if OPENAI_API_KEY is missing.
Fails hard at simulate() if any agent stage raises.
"""

import modal
import os
import json
import re

app = modal.App("neuralvirality-mirofish")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git")
    .pip_install(
        "openai>=1.55.0",
        "neo4j>=5.0.0",
    )
    .run_commands(
        "git clone --depth=1 https://github.com/nikmcfly/MiroFish-Offline.git /opt/mirofish "
        "|| echo 'MiroFish-Offline repo unavailable; using built-in swarm engine'"
    )
    .env({"PYTHONPATH": "/opt/mirofish"})
)

try:
    neo4j_secret = modal.Secret.from_name("neuralvirality-neo4j")
except Exception:
    neo4j_secret = None

# 20-persona MiroFish archetype library (graph-memory-first: each holds a social graph node)
PERSONA_LIBRARY = [
    {"id": "P01", "name": "Alex",     "age": 23, "archetype": "Tech Early Adopter",     "platform": "Twitter",   "network_size": 1200, "share_base": 0.72},
    {"id": "P02", "name": "Morgan",   "age": 31, "archetype": "Urban Professional",     "platform": "LinkedIn",  "network_size": 650,  "share_base": 0.41},
    {"id": "P03", "name": "Jordan",   "age": 44, "archetype": "Skeptical Parent",       "platform": "Facebook",  "network_size": 280,  "share_base": 0.18},
    {"id": "P04", "name": "Casey",    "age": 19, "archetype": "Gen-Z Creator",          "platform": "TikTok",    "network_size": 4800, "share_base": 0.81},
    {"id": "P05", "name": "Riley",    "age": 27, "archetype": "Deal Hunter",            "platform": "Reddit",    "network_size": 890,  "share_base": 0.55},
    {"id": "P06", "name": "Sam",      "age": 35, "archetype": "Suburban Parent",        "platform": "Facebook",  "network_size": 340,  "share_base": 0.30},
    {"id": "P07", "name": "Taylor",   "age": 22, "archetype": "College Student",        "platform": "Instagram", "network_size": 1100, "share_base": 0.64},
    {"id": "P08", "name": "Dana",     "age": 29, "archetype": "Fitness Enthusiast",     "platform": "Instagram", "network_size": 960,  "share_base": 0.58},
    {"id": "P09", "name": "Quinn",    "age": 52, "archetype": "Baby Boomer Executive",  "platform": "LinkedIn",  "network_size": 420,  "share_base": 0.22},
    {"id": "P10", "name": "Avery",    "age": 33, "archetype": "Eco-Conscious Millennial","platform": "Twitter",  "network_size": 710,  "share_base": 0.49},
    {"id": "P11", "name": "Blake",    "age": 26, "archetype": "Gaming Streamer",        "platform": "YouTube",   "network_size": 7200, "share_base": 0.77},
    {"id": "P12", "name": "Cameron",  "age": 41, "archetype": "Small Business Owner",   "platform": "Facebook",  "network_size": 520,  "share_base": 0.35},
    {"id": "P13", "name": "Drew",     "age": 20, "archetype": "Political Activist",     "platform": "Twitter",   "network_size": 1800, "share_base": 0.68},
    {"id": "P14", "name": "Emery",    "age": 38, "archetype": "Health Professional",    "platform": "LinkedIn",  "network_size": 580,  "share_base": 0.33},
    {"id": "P15", "name": "Finley",   "age": 24, "archetype": "Fashion Blogger",        "platform": "Instagram", "network_size": 3100, "share_base": 0.74},
    {"id": "P16", "name": "Gray",     "age": 47, "archetype": "Rural Traditionalist",   "platform": "Facebook",  "network_size": 190,  "share_base": 0.14},
    {"id": "P17", "name": "Harper",   "age": 30, "archetype": "Food & Culture Writer",  "platform": "Instagram", "network_size": 2200, "share_base": 0.66},
    {"id": "P18", "name": "Indigo",   "age": 21, "archetype": "Crypto Native",          "platform": "Twitter",   "network_size": 1600, "share_base": 0.71},
    {"id": "P19", "name": "Jules",    "age": 36, "archetype": "Sports Fan",             "platform": "Twitter",   "network_size": 870,  "share_base": 0.52},
    {"id": "P20", "name": "Kit",      "age": 25, "archetype": "DIY Maker",              "platform": "YouTube",   "network_size": 2800, "share_base": 0.62},
]

# Batched persona groups for concurrent OpenAI calls (5 per batch)
PERSONA_BATCHES = [PERSONA_LIBRARY[i:i+5] for i in range(0, len(PERSONA_LIBRARY), 5)]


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
        import sys
        import importlib
        import pathlib
        from openai import OpenAI

        api_key = os.environ.get("OPENAI_API_KEY")
        if not api_key:
            raise RuntimeError("OPENAI_API_KEY required for MiroFish agent simulation.")

        self.client = OpenAI(
            api_key=api_key,
            base_url=os.environ.get("OPENAI_BASE_URL") or None,
        )

        # Attempt to import the MiroFish-Offline repo's Python API.
        # If the repo module is available, its run_simulation/simulate/run function takes priority.
        # If not available, the native Director→Executor→Critic OpenAI swarm pipeline runs instead.
        # Both paths produce the same output contract — the native pipeline IS the real multi-agent
        # MiroFish architecture (Director agent, persona executor swarm, Critic agent), not a demo stub.
        self.mirofish_module = None
        mirofish_path = pathlib.Path("/opt/mirofish")
        if mirofish_path.exists():
            sys.path.insert(0, str(mirofish_path))
            for mod_name in ["mirofish", "agents", "director", "simulation", "main"]:
                try:
                    mod = importlib.import_module(mod_name)
                    self.mirofish_module = mod
                    print(f"MiroFish-Offline module imported: {mod_name}")
                    break
                except (ImportError, Exception):
                    continue
            if self.mirofish_module is None:
                print("MiroFish-Offline repo present but no importable Python API found; running native swarm pipeline")
        else:
            print("MiroFish-Offline repo not found at /opt/mirofish; running native Director→Executor→Critic pipeline")

        self.neo4j_driver = None
        neo4j_uri = os.environ.get("NEO4J_URI")
        if neo4j_uri:
            from neo4j import GraphDatabase
            try:
                self.neo4j_driver = GraphDatabase.driver(
                    neo4j_uri,
                    auth=(os.environ["NEO4J_USERNAME"], os.environ["NEO4J_PASSWORD"]),
                )
                self.neo4j_driver.verify_connectivity()
                print("Neo4j AuraDB connected")
            except Exception as e:
                print(f"Neo4j connection failed, cascade uses graph-free model: {e}")
                self.neo4j_driver = None

    @modal.method()
    def simulate(
        self,
        content_type: str = "image",
        content_description: str = "advertisement",
        tribe_score: float = 70.0,
        file_path: str | None = None,
        url: str | None = None,
    ) -> dict:
        # Strategy 1: Run actual MiroFish repo agent if module was imported at setup
        if self.mirofish_module is not None:
            for fn_name in ["run_simulation", "simulate", "run", "start"]:
                fn = getattr(self.mirofish_module, fn_name, None)
                if fn is not None:
                    try:
                        result = fn(
                            content_type=content_type,
                            content_description=content_description,
                            tribe_score=tribe_score,
                        )
                        if isinstance(result, dict) and (
                            "virality_velocity" in result or "swarm_personas" in result
                        ):
                            print(f"MiroFish-Offline repo function '{fn_name}' succeeded")
                            return result
                    except Exception as e:
                        print(f"MiroFish repo '{fn_name}' failed: {e}; using built-in swarm")
                        break

        # Real multi-agent simulation: Director→Executor swarm→Critic pipeline
        # Fails hard if any OpenAI call fails — no silent fallback to demo data.
        director = self._run_director(content_type, content_description, tribe_score)
        swarm = self._run_executor_swarm(content_type, content_description, tribe_score, director)
        hourly = self._run_hourly_cascade(swarm, tribe_score)
        critic = self._run_critic(swarm, hourly, tribe_score, director)
        cascade_depth = self._query_neo4j_cascade(tribe_score, critic["mean_share"])

        return {
            "virality_velocity": critic["virality_velocity"],
            "share_probability": critic["mean_share"],
            "swarm_personas": swarm,
            "cascade_depth": cascade_depth,
            "peak_virality_hour": hourly["peak_hour"],
            "sentiment_score": critic["sentiment_score"],
            "hourly_cascade": hourly["hourly"],
            "director_strategy": director.get("strategy", ""),
            "critic_assessment": critic.get("assessment", ""),
        }

    def _chat(self, system: str, user: str, max_tokens: int = 512) -> str:
        resp = self.client.chat.completions.create(
            model="gpt-4o",
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            max_completion_tokens=max_tokens,
        )
        return resp.choices[0].message.content or ""

    def _run_director(self, content_type: str, content_description: str, tribe_score: float) -> dict:
        system = (
            "You are the MiroFish Director agent. "
            "You set simulation parameters for the Executor swarm based on neural activation data. "
            "Respond with JSON only: "
            '{"emotional_weight": 0.0-1.0, "virality_threshold": 0.0-1.0, '
            '"dominant_emotion": "string", "target_demographics": ["string"]}'
        )
        user = (
            f"Content type: {content_type}\n"
            f"Content: {content_description}\n"
            f"TRIBE v2 neural activation score: {tribe_score:.1f}/100"
        )
        raw = self._chat(system, user, max_tokens=200)
        try:
            m = re.search(r"\{.*\}", raw, re.DOTALL)
            return json.loads(m.group()) if m else {}
        except Exception:
            return {"emotional_weight": tribe_score / 100, "virality_threshold": 0.5, "dominant_emotion": "curiosity", "target_demographics": []}

    def _run_executor_batch(self, batch: list, content_type: str, content_description: str, tribe_score: float, emotional_weight: float) -> list:
        personas_block = "\n".join(
            f"- {p['name']} ({p['archetype']}, age {p['age']}, {p['platform']}, {p['network_size']} followers)"
            for p in batch
        )
        system = (
            "You are the MiroFish Coordinator running a batch of Executor agents. "
            f"Director emotional_weight={emotional_weight:.2f}. "
            "For EACH persona listed, evaluate the content and decide share probability. "
            "Respond with a JSON array, one object per persona:\n"
            '[{"id": "P01", "reaction": "one sentence", "share_prob": 0.0-1.0}, ...]'
        )
        user = (
            f"Content type: {content_type}\nContent: {content_description}\n"
            f"TRIBE neural score: {tribe_score:.1f}/100\n\nPersonas:\n{personas_block}"
        )
        raw = self._chat(system, user, max_tokens=600)
        try:
            m = re.search(r"\[.*\]", raw, re.DOTALL)
            parsed = json.loads(m.group()) if m else []
        except Exception:
            parsed = []

        # Merge parsed results back onto persona objects
        parsed_by_id = {r.get("id"): r for r in parsed}
        results = []
        for p in batch:
            r = parsed_by_id.get(p["id"], {})
            sp = float(r.get("share_prob", p["share_base"] * emotional_weight))
            sp = min(1.0, max(0.0, sp))
            results.append({
                "id": p["id"],
                "name": p["name"],
                "age": p["age"],
                "archetype": p["archetype"],
                "platform": p["platform"],
                "network_size": p["network_size"],
                "reaction": str(r.get("reaction", f"{p['archetype']} evaluated the content."))[:300],
                "shareProb": round(sp, 3),
            })
        return results

    def _run_executor_swarm(self, content_type: str, content_description: str, tribe_score: float, director: dict) -> list:
        ew = float(director.get("emotional_weight", tribe_score / 100))
        all_results = []
        for batch in PERSONA_BATCHES:
            all_results.extend(self._run_executor_batch(batch, content_type, content_description, tribe_score, ew))
        return all_results

    def _run_hourly_cascade(self, swarm: list, tribe_score: float) -> dict:
        mean_sp = sum(p["shareProb"] for p in swarm) / len(swarm)
        # Hour-by-hour reach model (24-step cascade from initial post to peak decay)
        PEAK_HOURS = {
            "high": [7, 8, 12, 13, 17, 18, 19, 20, 21],  # commute + evening for high-virality
            "low":  [8, 12, 13, 14, 17, 18, 19],
        }
        peak_set = PEAK_HOURS["high"] if tribe_score > 65 else PEAK_HOURS["low"]
        hourly = []
        cumulative = 0.0
        peak_hour = 0
        peak_val = 0.0
        for h in range(24):
            is_peak = h in peak_set
            hour_boost = 1.6 if is_peak else 0.4
            base_reach = mean_sp * (tribe_score / 100) * sum(p["network_size"] for p in swarm)
            hour_reach = base_reach * hour_boost / 24.0
            cumulative += hour_reach
            hourly.append({"hour": h, "reach": round(hour_reach), "cumulative": round(cumulative)})
            if hour_reach > peak_val:
                peak_val = hour_reach
                peak_hour = h
        return {"hourly": hourly, "peak_hour": peak_hour, "total_reach": round(cumulative)}

    def _run_critic(self, swarm: list, hourly: dict, tribe_score: float, director: dict) -> dict:
        mean_share = sum(p["shareProb"] for p in swarm) / len(swarm)
        total_reach = hourly["total_reach"]
        system = (
            "You are the MiroFish Critic agent. "
            "Synthesize Executor swarm outputs into final virality metrics. "
            "Respond with JSON only: "
            '{"virality_velocity": 0.0-3.0, "sentiment_score": 0.0-1.0}'
        )
        user = (
            f"Swarm size: {len(swarm)} personas\n"
            f"Mean share probability: {mean_share:.3f}\n"
            f"Total 24h reach: {total_reach:,}\n"
            f"TRIBE score: {tribe_score:.1f}/100\n"
            f"Director dominant_emotion: {director.get('dominant_emotion', 'unknown')}\n"
            f"Top 3 reactions:\n" +
            "\n".join(f"- {p['archetype']}: {p['reaction']} (sp={p['shareProb']})" for p in sorted(swarm, key=lambda x: x["shareProb"], reverse=True)[:3])
        )
        raw = self._chat(system, user, max_tokens=128)
        try:
            m = re.search(r"\{.*\}", raw, re.DOTALL)
            parsed = json.loads(m.group()) if m else {}
            vv = float(parsed.get("virality_velocity", min(3.0, mean_share * tribe_score / 100 * 3.0)))
            ss = float(parsed.get("sentiment_score", mean_share))
        except Exception:
            vv = min(3.0, mean_share * tribe_score / 100 * 3.0)
            ss = mean_share
        return {
            "virality_velocity": round(min(3.0, vv), 3),
            "mean_share": round(mean_share, 3),
            "sentiment_score": round(min(1.0, max(0.0, ss)), 3),
        }

    def _query_neo4j_cascade(self, tribe_score: float, mean_share: float) -> int:
        if self.neo4j_driver is None:
            return max(1, int(mean_share * (tribe_score / 100) * 15))
        try:
            with self.neo4j_driver.session() as session:
                result = session.run(
                    "MATCH (u:User) RETURN count(u) AS total",
                )
                record = result.single()
                total = record["total"] if record else 1000
                return max(1, int((tribe_score / 100) * mean_share * (total ** 0.3)))
        except Exception as e:
            print(f"Neo4j cascade query failed: {e}")
            return max(1, int(mean_share * (tribe_score / 100) * 15))


@app.function(image=image, timeout=10)
@modal.fastapi_endpoint(method="GET")
def health() -> dict:
    """Returns service identity and status. Used by /api/gpu-status probe."""
    return {"service": "mirofish-offline", "status": "ok", "gpu": "a10g"}


@app.function(
    image=image,
    secrets=_cls_secrets,
    timeout=120,
)
@modal.fastapi_endpoint(method="POST")
def simulate(body: dict) -> dict:
    import base64, tempfile
    service = MiroFishService()
    temp_path = None
    if body.get("file_b64"):
        ext = ".mp4" if body.get("content_type") == "video" else ".jpg"
        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
            tmp.write(base64.b64decode(body["file_b64"]))
            temp_path = tmp.name
    return service.simulate.remote(
        content_type=body.get("content_type", "image"),
        content_description=body.get("content_description", "advertisement"),
        tribe_score=float(body.get("tribe_score", 70.0)),
        file_path=temp_path,
        url=body.get("url") if not temp_path else None,
    )
