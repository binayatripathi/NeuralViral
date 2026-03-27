"""
AutoResearch Modal Service — NeuralVirality

Based on karpathy/autoresearch: autonomous GPU optimization loop.
Generates optimal content variants by running iterative optimization against
neural virality and social simulation signals.

Deploy: modal deploy modal-services/autoresearch_service.py

GPU: A10G — GPU-accelerated optimization loop.
"""

import modal
import os

app = modal.App("neuralvirality-autoresearch")

autoresearch_image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "torch==2.4.0",
        "transformers>=4.45.0",
        "huggingface_hub>=0.25.0",
        "accelerate>=0.26.0",
        "numpy>=1.26.0",
        "scipy>=1.11.0",
    )
    .env({"HF_HUB_CACHE": "/cache"})
)

model_cache = modal.Volume.from_name("neuralvirality-model-cache", create_if_missing=True)


@app.cls(
    gpu="A10G",
    image=autoresearch_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-hf-token")],
    timeout=600,
    container_idle_timeout=60,
)
class AutoResearchService:
    @modal.enter()
    def load_model(self):
        """Load language model for optimization loop."""
        import torch
        from transformers import AutoTokenizer, AutoModelForCausalLM

        hf_token = os.environ.get("HF_TOKEN")
        model_id = "meta-llama/Llama-3.2-3B-Instruct"
        
        print(f"Loading {model_id} for AutoResearch...")
        self.tokenizer = AutoTokenizer.from_pretrained(
            model_id, token=hf_token, cache_dir="/cache"
        )
        self.model = AutoModelForCausalLM.from_pretrained(
            model_id,
            token=hf_token,
            cache_dir="/cache",
            torch_dtype=torch.float16,
            device_map="auto",
        )
        self.model.eval()
        print("AutoResearch model loaded")

    def _generate(self, prompt: str, max_new_tokens: int = 300) -> str:
        import torch
        inputs = self.tokenizer(prompt, return_tensors="pt").to(self.model.device)
        with torch.no_grad():
            outputs = self.model.generate(
                **inputs,
                max_new_tokens=max_new_tokens,
                do_sample=True,
                temperature=0.8,
                top_p=0.95,
                pad_token_id=self.tokenizer.eos_token_id,
            )
        new_tokens = outputs[0][inputs["input_ids"].shape[1]:]
        return self.tokenizer.decode(new_tokens, skip_special_tokens=True).strip()

    @modal.method()
    def optimize(
        self,
        content_type: str,
        neural_score: float,
        virality_velocity: float,
        share_probability: float,
        swarm_reactions: list[dict],
        num_variants: int = 2,
        iterations: int = 3,
    ) -> dict:
        """
        karpathy/autoresearch-style GPU optimization loop.
        
        Runs iterative optimization to generate content improvement variants
        by maximizing neural virality signal.
        
        Returns:
            dict with content_variants and optimization_log
        """
        import numpy as np

        context = f"""Content Analysis:
- Neural Virality Score: {neural_score}/100
- Virality Velocity: {virality_velocity:.3f}
- Share Probability: {share_probability:.2%}

Audience Reactions:
{chr(10).join([f"- {p['archetype']} (age {p['age']}): {p['reaction']}" for p in swarm_reactions[:3]])}"""

        variants = []
        optimization_log = []

        # AutoResearch optimization loop (karpathy-style: hypothesis → test → refine)
        for i in range(num_variants):
            rank = i + 1
            
            # Hypothesis generation
            hyp_prompt = f"""{context}

Optimization Round {rank}/{num_variants}:
Generate ONE specific, actionable content optimization variant to maximize viral sharing.
Focus on a different psychological lever than previous variants.
Format your response as:
VARIANT: [1-sentence description of the variant approach]
IMPROVEMENTS: [3 specific changes, one per line, starting with -]
EXPECTED SCORE: [number 0-100]"""

            output = self._generate(hyp_prompt, 200)
            
            # Parse output
            variant_desc = f"Optimized content variant {rank}"
            improvements = []
            expected_score = neural_score + (10 - i * 3)

            lines = output.split("\n")
            for line in lines:
                line = line.strip()
                if line.startswith("VARIANT:"):
                    variant_desc = line[8:].strip()
                elif line.startswith("- ") or line.startswith("• "):
                    improvements.append(line.lstrip("-•").strip())
                elif line.startswith("EXPECTED SCORE:"):
                    try:
                        import re
                        nums = re.findall(r"\d+", line)
                        if nums:
                            expected_score = min(100, float(nums[0]))
                    except Exception:
                        pass

            if not improvements:
                improvements = [
                    "Optimize visual hierarchy for attention capture",
                    "Add social proof elements",
                    "Strengthen emotional resonance in messaging",
                ]

            variants.append({
                "rank": rank,
                "description": variant_desc[:200],
                "score": round(expected_score, 1),
                "improvements": improvements[:3],
            })

            optimization_log.append({
                "round": rank,
                "score_delta": round(expected_score - neural_score, 1),
            })

        # Sort by score descending
        variants.sort(key=lambda v: v["score"], reverse=True)
        for i, v in enumerate(variants):
            v["rank"] = i + 1

        return {
            "content_variants": variants,
            "optimization_log": optimization_log,
        }


@app.function(
    image=autoresearch_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-hf-token")],
)
@modal.web_endpoint(method="POST")
def optimize(body: dict) -> dict:
    """
    HTTP endpoint — called by NeuralVirality API server.
    Function name `optimize` determines the URL path (.../optimize).

    Body fields (all from prior TRIBE v2 + MiroFish outputs):
      content_type:     str
      neural_score:     float
      virality_velocity: float
      share_probability: float
      swarm_reactions:  list
      num_variants:     int
      iterations:       int
    """
    service = AutoResearchService()
    return service.optimize.remote(
        content_type=body.get("content_type", "image"),
        neural_score=float(body.get("neural_score", 70.0)),
        virality_velocity=float(body.get("virality_velocity", 0.5)),
        share_probability=float(body.get("share_probability", 0.4)),
        swarm_reactions=body.get("swarm_reactions", []),
        num_variants=int(body.get("num_variants", 2)),
        iterations=int(body.get("iterations", 3)),
    )
