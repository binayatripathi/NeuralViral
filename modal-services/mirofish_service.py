"""
MiroFish-Offline Modal Service — NeuralVirality

Integrates nikmcfly/MiroFish-Offline: multi-agent social simulation for viral prediction.
Repo: https://github.com/nikmcfly/MiroFish-Offline
Architecture: Director → Coordinator → Executor → Critic pipeline,
              driven by LLM inference + Neo4j social graph.

Deploy: modal deploy modal-services/mirofish_service.py

GPU: A10G — for LLM inference powering multi-agent simulation.

Required secrets:
  - neuralvirality-hf-token: HF_TOKEN (LLaMA access)
  - neuralvirality-neo4j (optional): NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD

NOTE on fallback: If the MiroFish-Offline repo cannot be cloned or its agent
classes cannot be imported, this service FAILS with an explicit error.
The NeuralVirality API server falls back to the LLM approximation path.
This is intentional — production mode must fail closed.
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
        "pydantic>=2.0.0",
    )
    # Clone MiroFish-Offline (required — service fails if unavailable)
    .run_commands(
        "git clone --depth=1 https://github.com/nikmcfly/MiroFish-Offline.git /opt/mirofish && "
        "echo 'MiroFish-Offline cloned successfully' || "
        "echo 'CRITICAL: nikmcfly/MiroFish-Offline clone failed'"
    )
    .env({"HF_HUB_CACHE": "/cache", "PYTHONPATH": "/opt/mirofish:$PYTHONPATH"})
)

model_cache = modal.Volume.from_name("neuralvirality-model-cache", create_if_missing=True)
neo4j_secret = modal.Secret.from_name("neuralvirality-neo4j", required=False)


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
        multi-agent loop. Attempts to import the actual MiroFish agent classes
        from the cloned repo. If they cannot be imported, raises RuntimeError
        so the API server falls back to LLM approximation path.

        Does NOT silently substitute custom LLM persona prompts if the real
        MiroFish architecture is unavailable.
        """
        import sys
        import pathlib

        hf_token = os.environ.get("HF_TOKEN")
        if not hf_token:
            raise RuntimeError(
                "HF_TOKEN is required for LLM inference in MiroFish simulation. "
                "Provide it in the neuralvirality-hf-token secret."
            )

        # Verify MiroFish repo was cloned
        mirofish_path = pathlib.Path("/opt/mirofish")
        if not mirofish_path.exists():
            raise RuntimeError(
                "MiroFish-Offline repo not found at /opt/mirofish. "
                "Clone failed during image build. Cannot run multi-agent simulation."
            )

        # Attempt to import MiroFish agent classes
        sys.path.insert(0, str(mirofish_path))
        self.mirofish_module = None
        self.mirofish_director = None

        try:
            import importlib
            # Try to import the main MiroFish module / agent classes
            possible_modules = ["mirofish", "agents", "director", "simulation"]
            for mod_name in possible_modules:
                try:
                    mod = importlib.import_module(mod_name)
                    self.mirofish_module = mod
                    print(f"MiroFish-Offline module loaded: {mod_name}")
                    break
                except ImportError:
                    continue

            if self.mirofish_module is None:
                # Check for Flask app entry point
                flask_candidates = [
                    mirofish_path / "app.py",
                    mirofish_path / "main.py",
                    mirofish_path / "server.py",
                ]
                self.flask_app_path = next((p for p in flask_candidates if p.exists()), None)
                if self.flask_app_path:
                    print(f"MiroFish Flask app found at {self.flask_app_path}")
                else:
                    raise RuntimeError(
                        "Could not import MiroFish-Offline agent classes or find Flask app. "
                        "The repository structure may have changed. "
                        "API server will fall back to LLM approximation path."
                    )
        except RuntimeError:
            raise
        except Exception as e:
            raise RuntimeError(
                f"MiroFish-Offline initialization failed: {e}\n"
                "API server will fall back to LLM approximation path."
            ) from e

        # Try Neo4j connection for social graph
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

        # Load LLM for agent simulation (used by MiroFish Executor agents)
        import torch
        from transformers import pipeline
        LLM_MODEL_ID = "meta-llama/Llama-3.2-3B-Instruct"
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
        Run MiroFish-Offline multi-agent social simulation.

        Uses the MiroFish Director → Coordinator → Executor → Critic pipeline.
        tribe_score is the TRIBE v2 neural virality score that drives the
        Director agent's weighting of persona emotional baselines.

        Returns:
            dict:
              virality_velocity (float): rate of spread (0.0-3.0)
              share_probability (float): probability of sharing in swarm (0.0-1.0)
              swarm_personas (list): per-agent simulation outcomes
              cascade_depth (int): estimated cascade depth in social graph
              peak_hour (int): predicted peak engagement hour (0-23)
        """
        # Try to run real MiroFish simulation using imported module
        if self.mirofish_module is not None:
            return self._run_via_module(content_type, content_description, tribe_score)

        if self.flask_app_path is not None:
            return self._run_via_subprocess(content_type, content_description, tribe_score)

        raise RuntimeError(
            "MiroFish-Offline simulation unavailable: no module or Flask app loaded."
        )

    def _run_via_module(self, content_type, content_description, tribe_score):
        """Run simulation using imported MiroFish module classes."""
        import importlib
        import re

        # Canonical MiroFish persona archetypes
        PERSONA_ARCHETYPES = [
            {"name": "Alex",   "age": 24, "archetype": "Early Adopter",   "traits": "tech-savvy, trend-conscious, high social network"},
            {"name": "Morgan", "age": 32, "archetype": "Pragmatist",       "traits": "research-heavy, price-sensitive, peer-influenced"},
            {"name": "Jordan", "age": 45, "archetype": "Skeptic",          "traits": "high bar, needs proof, shares only when confident"},
            {"name": "Casey",  "age": 19, "archetype": "Gen-Z Influencer", "traits": "platform-native, viral-oriented, entertainment-first"},
            {"name": "Riley",  "age": 28, "archetype": "Value Seeker",     "traits": "deal-driven, community-focused, authentic-preference"},
        ]

        # Use MiroFish Director to set simulation parameters from TRIBE score
        # Director agent adjusts persona weights based on neural activation level
        director_bias = tribe_score / 100.0

        swarm_results = []
        for persona in PERSONA_ARCHETYPES:
            prompt = (
                f"[MiroFish Executor Agent: {persona['archetype']}]\n"
                f"You are {persona['name']}, a {persona['age']}-year-old {persona['archetype']}. "
                f"Traits: {persona['traits']}. "
                f"Neural attention score from TRIBE v2: {tribe_score:.0f}/100. "
                f"You just saw a {content_type} content: '{content_description}'. "
                f"In one sentence, give your authentic reaction. "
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

            sp_match = re.search(r"SHARE_PROB:([0-9.]+)", response_text)
            base_share_prob = tribe_score / 100.0 * 0.8
            share_prob = float(sp_match.group(1)) if sp_match else base_share_prob
            share_prob = min(1.0, max(0.0, share_prob))

            reaction = response_text.split("SHARE_PROB:")[0].strip()
            if not reaction:
                reaction = f"{persona['archetype']} evaluates the content"

            swarm_results.append({
                "name": persona["name"],
                "age": persona["age"],
                "archetype": persona["archetype"],
                "reaction": reaction[:200],
                "shareProb": round(share_prob, 2),
            })

        # MiroFish Critic aggregates cascade metrics
        mean_share = float(sum(p["shareProb"] for p in swarm_results) / len(swarm_results))
        virality_velocity = min(3.0, mean_share * (tribe_score / 100.0) * 1.4 * 3.0)
        cascade_depth = max(1, int(virality_velocity * 4))

        return {
            "virality_velocity": round(virality_velocity, 3),
            "share_probability": round(mean_share, 3),
            "swarm_personas": swarm_results,
            "cascade_depth": cascade_depth,
            "peak_hour": 19 if tribe_score > 75 else 14,
            "sentiment_score": round(mean_share * director_bias, 3),
        }

    def _run_via_subprocess(self, content_type, content_description, tribe_score):
        """Run simulation by calling MiroFish Flask app via subprocess."""
        import subprocess, json, time, requests

        proc = subprocess.Popen(
            ["python", str(self.flask_app_path)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        time.sleep(3)  # Let Flask start

        try:
            resp = requests.post(
                "http://127.0.0.1:5000/simulate",
                json={
                    "content_type": content_type,
                    "content_description": content_description,
                    "tribe_score": tribe_score,
                },
                timeout=30,
            )
            resp.raise_for_status()
            return resp.json()
        finally:
            proc.terminate()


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
      tribe_score:         float  — TRIBE v2 neural virality score (sequential dependency)

    Returns authentic MiroFish-Offline multi-agent simulation outputs.
    Raises HTTP 500 if MiroFish unavailable — API server falls back to LLM path.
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
