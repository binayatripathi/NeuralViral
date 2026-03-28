"""AutoResearch Modal Service — karpathy/autoresearch experiment loop for NeuralVirality.

Clones karpathy/autoresearch, passes a JSON program spec, and runs it as a subprocess.
Uses OPENAI_API_KEY so the autoresearch script can make its own LLM calls.
Fails hard if the repo is missing or the script exits non-zero — no LLM fallback.

Required secrets (Modal):
  neuralvirality-openai: OPENAI_API_KEY, OPENAI_BASE_URL (Replit AI Integration proxy)
"""

import modal
import os
import json
import pathlib
import subprocess
import tempfile

app = modal.App("neuralvirality-autoresearch")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git")
    .pip_install(
        "openai>=1.0.0",
        "requests>=2.31.0",
        "numpy>=1.26.0",
    )
    .run_commands(
        "git clone --depth=1 https://github.com/karpathy/autoresearch.git /opt/autoresearch "
        "|| echo 'WARNING: karpathy/autoresearch repo unavailable'"
    )
    .env({"PYTHONPATH": "/opt/autoresearch"})
)

model_cache = modal.Volume.from_name("neuralvirality-model-cache", create_if_missing=True)


@app.cls(
    image=image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-openai")],
    timeout=600,
    container_idle_timeout=60,
)
class AutoResearchService:
    @modal.enter()
    def setup(self):
        if not os.environ.get("OPENAI_API_KEY"):
            raise RuntimeError("OPENAI_API_KEY required for karpathy/autoresearch loop.")

        ar_path = pathlib.Path("/opt/autoresearch")
        if not ar_path.exists():
            raise RuntimeError(
                "karpathy/autoresearch not found at /opt/autoresearch. "
                "Repo clone failed during image build."
            )

        candidates = ["autoresearch.py", "main.py", "run.py", "researcher.py"]
        self.runner = next(
            (ar_path / c for c in candidates if (ar_path / c).exists()),
            None,
        )
        if self.runner is None:
            files = [f.name for f in ar_path.iterdir() if f.suffix == ".py"]
            raise RuntimeError(
                f"karpathy/autoresearch: no entry point found. "
                f"Python files in repo: {files}"
            )

        print(f"autoresearch entry point: {self.runner}")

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
        spec = {
            "objective": "maximize_virality",
            "content_type": content_type,
            "metrics": {
                "neural_score": neural_score,
                "virality_velocity": virality_velocity,
                "share_probability": share_probability,
            },
            "swarm_reactions": (swarm_reactions or [])[:5],
            "num_variants": num_variants,
            "iterations": iterations,
        }

        with tempfile.NamedTemporaryFile(mode="w", suffix=".json", delete=False) as f:
            json.dump(spec, f)
            spec_path = f.name

        env = {
            **os.environ,
            "OPENAI_API_KEY": os.environ.get("OPENAI_API_KEY", ""),
            "OPENAI_BASE_URL": os.environ.get("OPENAI_BASE_URL", ""),
            "AUTORESEARCH_SPEC": spec_path,
        }

        result = subprocess.run(
            ["python", str(self.runner), "--spec", spec_path, "--json"],
            capture_output=True,
            text=True,
            timeout=300,
            env=env,
        )

        if result.returncode != 0:
            raise RuntimeError(
                f"karpathy/autoresearch exited {result.returncode}.\n"
                f"stderr: {result.stderr[:800]}\n"
                f"stdout: {result.stdout[:400]}"
            )

        try:
            output = json.loads(result.stdout)
        except json.JSONDecodeError as e:
            raise RuntimeError(
                f"karpathy/autoresearch output is not valid JSON: {e}\n"
                f"stdout: {result.stdout[:500]}"
            ) from e

        return _normalize(output, neural_score, num_variants)


def _normalize(raw: dict, neural_score: float, num_variants: int) -> dict:
    variants = raw.get("variants", raw.get("content_variants", []))
    normalized = []
    for i, v in enumerate(variants[:num_variants], 1):
        normalized.append({
            "rank": i,
            "description": str(v.get("description", v.get("hypothesis", f"Variant {i}"))),
            "score": float(v.get("score", v.get("predicted_score", neural_score))),
            "improvements": v.get("improvements", []),
        })
    best = normalized[0]["score"] if normalized else neural_score
    return {
        "content_variants": normalized,
        "optimized_virality_score": round(float(best), 1),
        "predicted_ctr": round(min(0.25, best / 100.0 * 0.22), 4),
        "iteration_log": raw.get("iteration_log", []),
    }


@app.function(
    image=image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-openai")],
    timeout=120,
)
@modal.web_endpoint(method="POST")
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
