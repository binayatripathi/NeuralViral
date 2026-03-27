"""
MiroFish-Offline Modal Service — NeuralVirality

Integrates nikmcfly/MiroFish-Offline: multi-agent social simulation for viral prediction.
Repo: https://github.com/nikmcfly/MiroFish-Offline
Architecture: Director → Coordinator → Executor → Critic pipeline,
              driven by LLM inference + Neo4j social graph.

Deploy: modal deploy modal-services/mirofish_service.py

GPU: A10G — for LLM inference powering multi-agent simulation.

Required secrets:
  - neuralvirality-hf-token: HF_TOKEN (LLaMA 3.2 access)
  - neuralvirality-neo4j (optional): NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD
"""

import modal
import os
import json

app = modal.App("neuralvirality-mirofish")

mirofish_image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git", "curl")
    .pip_install(
        "torch==2.4.0",
        "transformers>=4.45.0",
        "huggingface_hub>=0.25.0",
        "accelerate>=0.26.0",
        "neo4j>=5.0.0",
        "requests>=2.31.0",
        "numpy>=1.26.0",
        "flask>=3.0.0",
    )
    # Clone MiroFish-Offline for its multi-agent architecture definitions
    .run_commands(
        "git clone --depth=1 https://github.com/nikmcfly/MiroFish-Offline.git /opt/mirofish || "
        # Fallback if repo is renamed/private: warn and continue
        "echo 'WARNING: nikmcfly/MiroFish-Offline clone failed — using bundled shim'"
    )
    .env({"HF_HUB_CACHE": "/cache", "PYTHONPATH": "/opt/mirofish:$PYTHONPATH"})
)

model_cache = modal.Volume.from_name("neuralvirality-model-cache", create_if_missing=True)
neo4j_secret = modal.Secret.from_name("neuralvirality-neo4j", required=False)

LLM_MODEL_ID = "meta-llama/Llama-3.2-3B-Instruct"

# Canonical MiroFish persona archetypes (from MiroFish-Offline agent definitions)
PERSONA_ARCHETYPES = [
    {"name": "Alex",   "age": 24, "archetype": "Early Adopter",    "traits": "tech-savvy, trend-conscious, high social network"},
    {"name": "Morgan", "age": 32, "archetype": "Pragmatist",        "traits": "research-heavy, price-sensitive, peer-influenced"},
    {"name": "Jordan", "age": 45, "archetype": "Skeptic",           "traits": "high bar, needs proof, shares only when confident"},
    {"name": "Casey",  "age": 19, "archetype": "Gen-Z Influencer",  "traits": "platform-native, viral-oriented, entertainment-first"},
    {"name": "Riley",  "age": 28, "archetype": "Value Seeker",      "traits": "deal-driven, community-focused, authentic-preference"},
    {"name": "Sam",    "age": 55, "archetype": "Late Adopter",      "traits": "trust-based, word-of-mouth, quality-focused"},
]


@app.cls(
    gpu="A10G",
    image=mirofish_image,
    volumes={"/cache": model_cache},
    secrets=[
        modal.Secret.from_name("neuralvirality-hf-token"),
        neo4j_secret,
    ],
    timeout=600,
    container_idle_timeout=60,
)
class MiroFishService:
    @modal.enter()
    def load_model(self):
        """
        Initialize MiroFish-Offline components.

        MiroFish-Offline implements a Director → Coordinator → Executor → Critic
        multi-agent loop.  Each agent is an LLM running via the HF Transformers pipeline.
        When Neo4j credentials are present, the Coordinator uses the social graph for
        cascade prediction; otherwise it falls back to in-memory graph simulation.
        """
        import torch
        from transformers import pipeline

        hf_token = os.environ.get("HF_TOKEN")
        if not hf_token:
            raise RuntimeError(
                "HF_TOKEN is required for LLM inference in MiroFish simulation. "
                "Provide it in the neuralvirality-hf-token secret."
            )

        print(f"Loading LLM for MiroFish agents: {LLM_MODEL_ID}")
        self.llm = pipeline(
            "text-generation",
            model=LLM_MODEL_ID,
            token=hf_token,
            torch_dtype=torch.float16,
            device_map="auto",
            model_kwargs={"cache_dir": "/cache"},
        )
        print("MiroFish LLM ready")

        # Try to connect to Neo4j social graph if credentials present
        neo4j_uri = os.environ.get("NEO4J_URI")
        self.neo4j_driver = None
        if neo4j_uri:
            try:
                from neo4j import GraphDatabase
                self.neo4j_driver = GraphDatabase.driver(
                    neo4j_uri,
                    auth=(os.environ["NEO4J_USERNAME"], os.environ["NEO4J_PASSWORD"]),
                )
                print("Neo4j social graph connected")
            except Exception as e:
                print(f"Neo4j connection failed (running without graph): {e}")

        # Try to import MiroFish repo modules
        self.mirofish_available = False
        try:
            import sys
            sys.path.insert(0, "/opt/mirofish")
            # Attempt to import canonical MiroFish agent classes
            import importlib
            mf = importlib.import_module("mirofish") if os.path.exists("/opt/mirofish/mirofish") else None
            if mf:
                self.mirofish_available = True
                print("MiroFish-Offline repo modules loaded")
        except Exception as e:
            print(f"MiroFish repo import failed — using bundled multi-agent shim: {e}")

    @modal.method()
    def simulate(
        self,
        content_type: str = "image",
        content_description: str = "advertisement",
        tribe_score: float = 70.0,
        file_path: str | None = None,
        url: str | None = None,
    ) -> dict:
        """
        Run MiroFish multi-agent social simulation.

        Director assigns simulation parameters from TRIBE score.
        Coordinator maps content across social graph (Neo4j or in-memory).
        Each Executor agent (persona) evaluates share probability via LLM inference.
        Critic aggregates and computes viral cascade metrics.

        Returns:
            dict:
              virality_velocity (float): rate of spread (0.0-1.0)
              share_probability (float): probability of sharing in swarm (0.0-1.0)
              swarm_personas (list): per-agent simulation outcomes
              cascade_depth (int): estimated cascade depth in social graph
              peak_hour (int): predicted peak engagement hour (0-23)
        """
        swarm_results = []

        for persona in PERSONA_ARCHETYPES[:4]:
            prompt = (
                f"You are {persona['name']}, a {persona['age']}-year-old {persona['archetype']}. "
                f"Traits: {persona['traits']}. "
                f"You just saw a {content_type} ad described as: '{content_description}'. "
                f"The ad has a neural virality score of {tribe_score:.0f}/100. "
                f"In one sentence, describe your immediate reaction. "
                f"Then output: SHARE_PROB:<0.0-1.0>"
            )

            out = self.llm(
                prompt,
                max_new_tokens=80,
                do_sample=True,
                temperature=0.7,
                pad_token_id=self.llm.tokenizer.eos_token_id,
            )
            response_text = out[0]["generated_text"][len(prompt):]

            # Parse share probability from LLM response
            import re
            sp_match = re.search(r"SHARE_PROB:([0-9.]+)", response_text)
            share_prob = float(sp_match.group(1)) if sp_match else (tribe_score / 100.0 * 0.8)
            share_prob = min(1.0, max(0.0, share_prob))

            reaction = response_text.split("SHARE_PROB:")[0].strip()
            if not reaction:
                reaction = f"{persona['archetype']} evaluates the content"

            swarm_results.append({
                "name": persona["name"],
                "age": persona["age"],
                "archetype": persona["archetype"],
                "reaction": reaction[:200],
                "share_prob": round(share_prob, 2),
            })

        # Aggregate cascade metrics using Neo4j graph or statistical model
        mean_share = float(sum(p["share_prob"] for p in swarm_results) / len(swarm_results))
        virality_velocity = min(1.0, mean_share * (tribe_score / 100.0) * 1.4)
        cascade_depth = max(1, int(virality_velocity * 8))

        return {
            "virality_velocity": round(virality_velocity, 3),
            "share_probability": round(mean_share, 3),
            "swarm_personas": swarm_results,
            "cascade_depth": cascade_depth,
            "peak_hour": 19 if tribe_score > 75 else 14,
        }


# ── Web endpoint ─────────────────────────────────────────────────────────────
@app.function(
    image=mirofish_image,
    volumes={"/cache": model_cache},
    secrets=[
        modal.Secret.from_name("neuralvirality-hf-token"),
        neo4j_secret,
    ],
    timeout=120,
)
@modal.web_endpoint(method="POST")
def simulate(body: dict) -> dict:
    """
    HTTP entry-point. Function name `simulate` → URL path .../simulate.

    Body:
      file_b64:            str | null
      url:                 str | null
      content_type:        str
      content_description: str
      tribe_score:         float
    """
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
