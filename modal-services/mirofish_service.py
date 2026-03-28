"""MiroFish-Offline Modal Service — multi-agent social simulation for NeuralVirality.

Director → Coordinator → Executor → Critic pipeline powered by OpenAI chat completions
and Neo4j AuraDB social graph. No HF pipeline; no fallback LLM loop.

Required secrets (Modal):
  neuralvirality-openai: OPENAI_API_KEY, OPENAI_BASE_URL (Replit AI Integration proxy)
  neuralvirality-neo4j (optional): NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD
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
        "openai>=1.0.0",
        "neo4j>=5.0.0",
        "requests>=2.31.0",
        "pydantic>=2.0.0",
    )
    .run_commands(
        "git clone --depth=1 https://github.com/nikmcfly/MiroFish-Offline.git /opt/mirofish "
        "|| echo 'WARNING: MiroFish-Offline repo unavailable'"
    )
    .env({"PYTHONPATH": "/opt/mirofish"})
)

neo4j_secret = modal.Secret.from_name("neuralvirality-neo4j", required=False)

PERSONAS = [
    {"name": "Alex",   "archetype": "Early Adopter",   "age": 24},
    {"name": "Morgan", "archetype": "Pragmatist",       "age": 32},
    {"name": "Jordan", "archetype": "Skeptic",          "age": 45},
    {"name": "Casey",  "archetype": "Gen-Z Influencer", "age": 19},
    {"name": "Riley",  "archetype": "Value Seeker",     "age": 28},
]


@app.cls(
    image=image,
    secrets=[
        modal.Secret.from_name("neuralvirality-openai"),
        neo4j_secret,
    ],
    timeout=300,
    container_idle_timeout=60,
)
class MiroFishService:
    @modal.enter()
    def setup(self):
        from openai import OpenAI

        api_key = os.environ.get("OPENAI_API_KEY")
        if not api_key:
            raise RuntimeError("OPENAI_API_KEY secret required for MiroFish agent simulation.")

        self.client = OpenAI(
            api_key=api_key,
            base_url=os.environ.get("OPENAI_BASE_URL") or None,
        )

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
                print(f"Neo4j connection failed (running without graph): {e}")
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
        director_params = self._run_director(content_type, content_description, tribe_score)
        swarm_results = self._run_executors(content_type, content_description, tribe_score, director_params)
        critic_output = self._run_critic(swarm_results, tribe_score, director_params)

        cascade = self._query_neo4j_cascade(tribe_score, critic_output["mean_share"])

        return {
            "virality_velocity": critic_output["virality_velocity"],
            "share_probability": critic_output["mean_share"],
            "swarm_personas": swarm_results,
            "cascade_depth": cascade["depth"],
            "peak_hour": cascade["peak_hour"],
            "sentiment_score": critic_output["sentiment_score"],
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
            "You are the MiroFish Director agent. Based on neural activation scores from TRIBE v2, "
            "you calibrate simulation weights for the Executor agent swarm. "
            'Respond with JSON only: {"emotional_weight": 0-1, "virality_threshold": 0-1, "dominant_emotion": "str"}'
        )
        user = (
            f"Content type: {content_type}\n"
            f"Content: {content_description}\n"
            f"TRIBE neural activation score: {tribe_score:.1f}/100"
        )
        raw = self._chat(system, user, max_tokens=128)
        try:
            m = re.search(r"\{[^}]+\}", raw, re.DOTALL)
            return json.loads(m.group()) if m else {"emotional_weight": tribe_score / 100, "virality_threshold": 0.5, "dominant_emotion": "curiosity"}
        except Exception:
            return {"emotional_weight": tribe_score / 100, "virality_threshold": 0.5, "dominant_emotion": "curiosity"}

    def _run_executors(self, content_type: str, content_description: str, tribe_score: float, director_params: dict) -> list:
        system_tmpl = (
            "You are the MiroFish Executor agent for persona {archetype} ({name}, age {age}). "
            "Evaluate the given content and decide whether to share it. "
            "Director emotional_weight={ew:.2f}. "
            "Respond with JSON only: {{\"reaction\": \"<1-sentence reaction>\", \"share_prob\": 0.0-1.0}}"
        )
        results = []
        ew = director_params.get("emotional_weight", tribe_score / 100)
        for p in PERSONAS:
            system = system_tmpl.format(archetype=p["archetype"], name=p["name"], age=p["age"], ew=ew)
            user = (
                f"Content type: {content_type}\n"
                f"Content: {content_description}\n"
                f"TRIBE neural score: {tribe_score:.1f}/100"
            )
            raw = self._chat(system, user, max_tokens=128)
            try:
                m = re.search(r"\{[^}]+\}", raw, re.DOTALL)
                parsed = json.loads(m.group()) if m else {}
                share_prob = float(parsed.get("share_prob", ew * 0.8))
                reaction = parsed.get("reaction", f"{p['archetype']} evaluated the content.")
            except Exception:
                share_prob = ew * 0.8
                reaction = f"{p['archetype']} evaluated the content."

            share_prob = min(1.0, max(0.0, share_prob))
            results.append({
                "name": p["name"],
                "age": p["age"],
                "archetype": p["archetype"],
                "reaction": reaction[:250],
                "shareProb": round(share_prob, 3),
            })
        return results

    def _run_critic(self, swarm_results: list, tribe_score: float, director_params: dict) -> dict:
        mean_share = sum(r["shareProb"] for r in swarm_results) / len(swarm_results)
        system = (
            "You are the MiroFish Critic agent. Aggregate Executor outputs into final virality metrics. "
            'Respond with JSON only: {"virality_velocity": 0.0-3.0, "sentiment_score": 0.0-1.0, "peak_hour": 0-23}'
        )
        user = (
            f"Mean share probability: {mean_share:.3f}\n"
            f"TRIBE score: {tribe_score:.1f}/100\n"
            f"Director emotional_weight: {director_params.get('emotional_weight', 0.7):.2f}\n"
            f"Persona reactions:\n" +
            "\n".join(f"- {r['archetype']}: {r['reaction']} (share_prob={r['shareProb']})" for r in swarm_results)
        )
        raw = self._chat(system, user, max_tokens=128)
        try:
            m = re.search(r"\{[^}]+\}", raw, re.DOTALL)
            parsed = json.loads(m.group()) if m else {}
            vv = float(parsed.get("virality_velocity", mean_share * (tribe_score / 100) * 3.0))
            ss = float(parsed.get("sentiment_score", mean_share))
            ph = int(parsed.get("peak_hour", 19 if tribe_score > 75 else 14))
        except Exception:
            vv = min(3.0, mean_share * (tribe_score / 100) * 3.0)
            ss = mean_share
            ph = 19 if tribe_score > 75 else 14

        return {
            "virality_velocity": round(min(3.0, vv), 3),
            "mean_share": round(mean_share, 3),
            "sentiment_score": round(min(1.0, ss), 3),
            "peak_hour": ph,
        }

    def _query_neo4j_cascade(self, tribe_score: float, mean_share: float) -> dict:
        if self.neo4j_driver is None:
            depth = max(1, int(mean_share * (tribe_score / 100) * 12))
            return {"depth": depth, "peak_hour": 19 if tribe_score > 75 else 14}

        try:
            with self.neo4j_driver.session() as session:
                result = session.run(
                    """
                    MATCH (u:User)
                    WITH count(u) AS total
                    RETURN total, $tribe_score * $mean_share AS expected_reach
                    """,
                    tribe_score=tribe_score,
                    mean_share=mean_share,
                )
                record = result.single()
                total = record["total"] if record else 1000
                depth = max(1, int((tribe_score / 100) * mean_share * (total ** 0.3)))
        except Exception as e:
            print(f"Neo4j cascade query failed: {e}")
            depth = max(1, int(mean_share * (tribe_score / 100) * 12))

        return {"depth": depth, "peak_hour": 19 if tribe_score > 75 else 14}


@app.function(
    image=image,
    secrets=[
        modal.Secret.from_name("neuralvirality-openai"),
        neo4j_secret,
    ],
    timeout=120,
)
@modal.web_endpoint(method="POST")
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
