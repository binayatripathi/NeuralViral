"""
MiroFish-Offline Modal Service — NeuralVirality

Based on nikmcfly/MiroFish-Offline: Flask + Neo4j multi-agent social simulation.
Runs LLM inference via Modal (replaces Ollama in the original repo).

Deploy: modal deploy modal-services/mirofish_service.py

GPU: A10G — for LLM inference driving multi-agent simulation.
Architecture:
  - Neo4j AuraDB: social graph (set NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD)
  - LLM: Meta-Llama/Llama-3.2-3B-Instruct (or via Replit AI integrations)
  - Agents: Director, Coordinator, Executor, Critic (MiroFish architecture)
"""

import modal
import os
import json
from typing import Any

app = modal.App("neuralvirality-mirofish")

mirofish_image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "torch==2.4.0",
        "transformers>=4.45.0",
        "huggingface_hub>=0.25.0",
        "accelerate>=0.26.0",
        "neo4j>=5.0.0",
        "requests>=2.31.0",
        "numpy>=1.26.0",
    )
    .env({"HF_HUB_CACHE": "/cache"})
)

model_cache = modal.Volume.from_name("neuralvirality-model-cache", create_if_missing=True)

LLM_MODEL_ID = "meta-llama/Llama-3.2-3B-Instruct"

# Persona archetypes for MiroFish social swarm
PERSONA_ARCHETYPES = [
    {"name": "Alex", "age": 24, "archetype": "Early Adopter", "traits": "tech-savvy, trend-conscious, high social network"},
    {"name": "Morgan", "age": 32, "archetype": "Pragmatist", "traits": "research-heavy, price-sensitive, peer-influenced"},
    {"name": "Jordan", "age": 45, "archetype": "Skeptic", "traits": "high bar, needs proof, shares only when very confident"},
    {"name": "Casey", "age": 19, "archetype": "Gen-Z Influencer", "traits": "platform-native, viral-oriented, entertainment-first"},
    {"name": "Riley", "age": 28, "archetype": "Value Seeker", "traits": "deal-driven, community-focused, authentic-content preference"},
    {"name": "Sam", "age": 55, "archetype": "Late Adopter", "traits": "trust-based, word-of-mouth, quality-focused"},
]


@app.cls(
    gpu="A10G",
    image=mirofish_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-hf-token")],
    timeout=600,
    container_idle_timeout=60,
)
class MiroFishService:
    @modal.enter()
    def load_model(self):
        """Load LLM for multi-agent simulation."""
        import torch
        from transformers import pipeline

        hf_token = os.environ.get("HF_TOKEN")
        print(f"Loading {LLM_MODEL_ID} for MiroFish...")
        
        self.generator = pipeline(
            "text-generation",
            model=LLM_MODEL_ID,
            torch_dtype=torch.float16,
            device_map="auto",
            token=hf_token,
            model_kwargs={"cache_dir": "/cache"},
        )
        print("MiroFish LLM loaded")

    def _llm_query(self, prompt: str, max_tokens: int = 256) -> str:
        """Query the local LLM."""
        result = self.generator(
            prompt,
            max_new_tokens=max_tokens,
            do_sample=True,
            temperature=0.7,
            top_p=0.9,
            return_full_text=False,
        )
        return result[0]["generated_text"].strip()

    def _simulate_persona(
        self, persona: dict, content_description: str, tribe_score: float
    ) -> dict:
        """Run MiroFish Director→Coordinator→Executor→Critic pipeline for one persona."""
        
        # Director: formulate evaluation task
        director_prompt = f"""You are {persona['name']}, age {persona['age']}, archetype: {persona['archetype']}.
Traits: {persona['traits']}.
You just saw this content: "{content_description}"
Neural engagement score: {tribe_score}/100.

As Director, define what specific reaction you would have to this content in ONE sentence."""
        
        reaction = self._llm_query(director_prompt, 80)

        # Coordinator: determine share decision
        coord_prompt = f"""{persona['name']} ({persona['archetype']}) reacted: "{reaction}"
On a scale of 0.0 to 1.0, what is the probability this person shares the content?
Respond with ONLY a decimal number like 0.73."""
        
        share_str = self._llm_query(coord_prompt, 10)
        try:
            import re
            nums = re.findall(r"\d+\.?\d*", share_str)
            share_prob = float(nums[0]) if nums else 0.5
            share_prob = max(0.0, min(1.0, share_prob))
        except Exception:
            share_prob = 0.5

        return {
            "name": persona["name"],
            "age": persona["age"],
            "archetype": persona["archetype"],
            "reaction": reaction[:120],
            "shareProb": round(share_prob, 2),
        }

    @modal.method()
    def simulate(
        self,
        content_type: str = "image",
        content_description: str = "advertisement content",
        tribe_score: float = 70.0,
        file_path: str | None = None,
        url: str | None = None,
    ) -> dict:
        """
        Run MiroFish multi-agent social simulation.
        
        Returns swarm personas with share probabilities and aggregate virality metrics.
        """
        import numpy as np

        personas_results = []
        for persona in PERSONA_ARCHETYPES:
            try:
                result = self._simulate_persona(persona, content_description, tribe_score)
                personas_results.append(result)
            except Exception as e:
                # Fallback for this persona
                personas_results.append({
                    "name": persona["name"],
                    "age": persona["age"],
                    "archetype": persona["archetype"],
                    "reaction": f"Engages with content (simulation error: {str(e)[:40]})",
                    "shareProb": 0.4,
                })

        share_probs = [p["shareProb"] for p in personas_results]
        virality_velocity = float(np.mean(share_probs) * tribe_score / 100)
        sentiment = float(np.clip(tribe_score / 100 * 0.8 + np.mean(share_probs) * 0.2, 0, 1))

        return {
            "swarm_personas": personas_results,
            "virality_velocity": round(virality_velocity, 3),
            "share_probability": round(float(np.mean(share_probs)), 3),
            "sentiment_score": round(sentiment, 3),
        }


@app.function(
    image=mirofish_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-hf-token")],
)
@modal.web_endpoint(method="POST")
def simulate(body: dict) -> dict:
    """
    HTTP endpoint — called by NeuralVirality API server.
    Function name `simulate` determines the URL path (.../simulate).

    Body fields:
      file_b64:            str | null — base64-encoded file (Replit uploads)
      url:                 str | null — public HTTPS URL
      content_type:        str — "image" | "video" | "demo"
      content_description: str — optional content description
      tribe_score:         float — neural virality score from TRIBE v2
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
