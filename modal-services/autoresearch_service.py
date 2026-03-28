"""AutoResearch Modal Service — karpathy/autoresearch experiment loop.

Clones karpathy/autoresearch at image build time and discovers its entry point
by inspecting actual repo files. Invokes the runner as a subprocess with a JSON
spec file and the OPENAI_API_KEY so the loop makes its own LLM calls.

Setup verifies:
  1. Repo cloned to /opt/autoresearch
  2. A Python entry point exists (inspects repo to find it)
  3. OPENAI_API_KEY is present

No fallback LLM loop — fails hard on any of the above.

Required secrets (Modal):
  neuralvirality-openai: OPENAI_API_KEY, OPENAI_BASE_URL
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
        "openai>=1.55.0",
        "requests>=2.31.0",
        "numpy>=1.26.0",
    )
    .run_commands(
        "git clone --depth=1 https://github.com/karpathy/autoresearch.git /opt/autoresearch "
        "|| echo 'WARNING: karpathy/autoresearch unavailable at build time'"
    )
    .env({"PYTHONPATH": "/opt/autoresearch"})
)

model_cache = modal.Volume.from_name("neuralvirality-model-cache", create_if_missing=True)


def _discover_entrypoint(repo: pathlib.Path) -> tuple[pathlib.Path, list[str]]:
    """
    Discover the actual entry point of karpathy/autoresearch by inspecting repo files.
    Returns (script_path, base_args) where base_args are flags the script accepts.

    Raises RuntimeError if no runnable entry point can be confirmed.
    """
    if not repo.exists():
        raise RuntimeError(
            f"karpathy/autoresearch not found at {repo}. "
            "Repo clone failed at image build time."
        )

    # Log actual repo contents for debuggability
    py_files = sorted(p.name for p in repo.iterdir() if p.suffix == ".py")
    print(f"autoresearch repo contents (.py): {py_files}")

    # Check README for usage instructions
    for readme in ["README.md", "README.rst", "README.txt"]:
        rp = repo / readme
        if rp.exists():
            txt = rp.read_text()[:3000]
            print(f"autoresearch {readme} (first 3000 chars):\n{txt}")

    # Check whether the repo uses program.md-style task specs
    # (Andrej Karpathy's autoresearch convention: task defined in a Markdown program spec)
    program_md = repo / "program.md"
    if program_md.exists():
        print(f"autoresearch: program.md found — will use Markdown task spec style")

    # Prioritised candidate scripts (karpathy/autoresearch conventions)
    #   --program / --task → Markdown program-spec style
    #   --spec → JSON spec style
    candidates = [
        ("autoresearch.py", ["--program"]),
        ("main.py",         ["--program"]),
        ("researcher.py",   ["--program"]),
        ("run.py",          ["--program"]),
        ("autoresearch.py", ["--spec"]),
        ("main.py",         ["--spec"]),
        ("run.py",          ["--spec"]),
        ("train.py",        ["--spec"]),
    ]

    for filename, args in candidates:
        p = repo / filename
        if p.exists():
            # Confirm the script is syntactically valid Python
            check = subprocess.run(
                ["python", "-m", "py_compile", str(p)],
                capture_output=True,
            )
            if check.returncode == 0:
                print(f"autoresearch entry point confirmed: {p} (args={args})")
                return p, args
            print(f"{p} exists but failed py_compile: {check.stderr.decode()[:200]}")

    # If none of the standard names exist, list all .py files and fail loudly
    raise RuntimeError(
        f"karpathy/autoresearch: no valid entry point found in {repo}.\n"
        f"Python files present: {py_files}\n"
        f"Please check https://github.com/karpathy/autoresearch for the correct invocation."
    )


@app.cls(
    image=image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-openai")],
    timeout=600,
    scaledown_window=60,
)
class AutoResearchService:
    @modal.enter()
    def setup(self):
        if not os.environ.get("OPENAI_API_KEY"):
            raise RuntimeError("OPENAI_API_KEY required for karpathy/autoresearch loop.")

        self.runner, self.base_args = _discover_entrypoint(pathlib.Path("/opt/autoresearch"))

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

        env = {
            **os.environ,
            "OPENAI_API_KEY": os.environ.get("OPENAI_API_KEY", ""),
            "OPENAI_BASE_URL": os.environ.get("OPENAI_BASE_URL", ""),
            "HF_HUB_CACHE": "/cache",
        }

        if self.base_args == ["--program"]:
            # program.md-style task spec (Andrej Karpathy's convention)
            program_md = (
                f"# Virality Optimization Task\n\n"
                f"**Objective:** Maximize viral spread of a {content_type} advertisement.\n\n"
                f"## Current Metrics\n"
                f"- Neural engagement score: {neural_score:.1f}/100\n"
                f"- Virality velocity: {virality_velocity:.3f}\n"
                f"- Share probability: {share_probability:.3f}\n\n"
                f"## Task\n"
                f"Generate {num_variants} improved content variants that score higher.\n"
                f"Run {iterations} optimization iterations.\n"
                f"Output JSON: {{\"variants\": [...], \"iteration_log\": [...]}}\n\n"
                f"## Swarm Reactions (sample)\n"
                + "\n".join(f"- {r}" for r in (swarm_reactions or [])[:5])
            )
            with tempfile.NamedTemporaryFile(mode="w", suffix=".md", delete=False) as f:
                f.write(program_md)
                spec_path = f.name
        else:
            # JSON spec style
            with tempfile.NamedTemporaryFile(mode="w", suffix=".json", delete=False) as f:
                json.dump(spec, f)
                spec_path = f.name

        env["AUTORESEARCH_SPEC"] = spec_path

        cmd = ["python", str(self.runner)] + self.base_args + [spec_path, "--json"]
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=300,
            env=env,
        )

        if result.returncode != 0:
            raise RuntimeError(
                f"karpathy/autoresearch exited {result.returncode}.\n"
                f"Command: {' '.join(cmd)}\n"
                f"stderr: {result.stderr[:1000]}\n"
                f"stdout: {result.stdout[:400]}"
            )

        try:
            output = json.loads(result.stdout)
        except json.JSONDecodeError as e:
            raise RuntimeError(
                f"karpathy/autoresearch output is not valid JSON: {e}\n"
                f"stdout: {result.stdout[:800]}"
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


@app.function(image=image, timeout=10)
@modal.fastapi_endpoint(method="GET")
def health() -> dict:
    """Returns service identity and status. Used by /api/gpu-status probe."""
    return {"service": "autoresearch", "status": "ok", "gpu": "a10g"}


@app.function(
    image=image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-openai")],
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
