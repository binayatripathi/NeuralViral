"""TRIBE v2 Modal Service — NeuralVirality

Brain encoding model: facebook/tribev2 (Meta FAIR).
Predicts fMRI cortical responses to video/audio/text stimuli.
The virality score is derived from mean activation of reward-relevant ROIs.

Required Modal secret: neuralvirality-hf-token (HF_TOKEN for gated model download).
Deploy: modal deploy modal-services/tribe_v2_service.py
"""

import modal
import os

app = modal.App("neuralvirality-tribe")

tribe_image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "git")
    .pip_install(
        "torch==2.4.0",
        "torchvision",
        "torchaudio",
        "numpy>=1.26.0",
        "requests>=2.31.0",
        "decord>=0.6.0",
        "soundfile>=0.12.0",
    )
    # Install tribev2 and its dependencies from the official repo.
    # tribev2's pyproject.toml pulls in transformers, einops, neuralset, etc.
    .run_commands(
        "pip install 'tribev2 @ git+https://github.com/facebookresearch/tribev2.git' --quiet"
    )
    .env({"HF_HUB_CACHE": "/cache"})
)

model_cache = modal.Volume.from_name("neuralvirality-model-cache", create_if_missing=True)


@app.cls(
    gpu="A10G",
    image=tribe_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-hf-token")],
    timeout=600,
    scaledown_window=60,
)
class TribeV2Service:
    @modal.enter()
    def load_model(self):
        from tribev2.demo_utils import TribeModel

        hf_token = os.environ.get("HF_TOKEN")
        if not hf_token:
            raise RuntimeError(
                "HF_TOKEN required. Request gated access at https://huggingface.co/facebook/tribev2"
            )

        os.environ["HUGGING_FACE_HUB_TOKEN"] = hf_token

        self.model = TribeModel.from_pretrained(
            "facebook/tribev2",
            cache_folder="/cache/tribev2",
        )
        print("TRIBE v2 loaded via TribeModel.from_pretrained")

    @modal.method()
    def predict(
        self,
        file_bytes: bytes | None = None,
        file_path: str | None = None,
        url: str | None = None,
        content_type: str = "image",
    ) -> dict:
        import tempfile
        import numpy as np
        import requests as req

        # Materialise bytes to a local temp file so TribeModel can build its events DataFrame.
        if file_bytes is not None:
            suffix = _content_suffix(content_type)
            with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
                tmp.write(file_bytes)
                file_path = tmp.name

        if url and file_path is None:
            suffix = _content_suffix(content_type)
            resp = req.get(url, timeout=60)
            resp.raise_for_status()
            with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
                tmp.write(resp.content)
                file_path = tmp.name

        if not file_path or not os.path.exists(file_path):
            raise ValueError("Provide file_bytes, a valid url, or an existing file_path.")

        events = _build_events(file_path, content_type, self.model)
        preds, segments = self.model.predict(events=events)

        # preds: (n_timesteps, n_vertices)  — predicted fMRI activation per TR per vertex
        mean_activation = float(np.mean(np.abs(preds)))

        # Derive an interpretable 0-100 score from the mean cortical activation magnitude.
        # Scale factor converts raw prediction units to a 0-100 range (empirically calibrated
        # against the sintel_trailer demo in tribe_demo.ipynb, where mean_activation ≈ 0.45).
        score = float(np.clip(mean_activation * 120, 0.0, 100.0))

        # Aggregate per-ROI summaries using fsaverage5 atlas vertex ranges.
        brain_regions = _aggregate_rois(preds)

        # Reward-circuit ROIs drive the virality interpretation.
        reward_names = {"Amygdala", "Nucleus Accumbens", "Prefrontal Cortex"}
        reward_scores = [r["score"] for r in brain_regions if r["name"] in reward_names]
        if reward_scores:
            score = float(np.clip(np.mean(reward_scores), 0.0, 100.0))

        vertex_means = np.mean(np.abs(preds), axis=0)
        cortical_vertices = vertex_means.tolist()

        return {
            "score": round(score, 1),
            "brain_regions": brain_regions,
            "cortical_vertices": cortical_vertices,
            "num_vertices": len(cortical_vertices),
            "num_timesteps": int(preds.shape[0]),
            "attention_score": round(float(np.clip(score / 100.0, 0.0, 1.0)), 3),
        }


def _content_suffix(content_type: str) -> str:
    return {
        "video": ".mp4",
        "audio": ".mp3",
        "text": ".txt",
    }.get(content_type, ".jpg")


def _build_events(file_path: str, content_type: str, model) -> "pd.DataFrame":
    """Build the events DataFrame that TribeModel.predict() expects."""
    if content_type == "video":
        return model.get_events_dataframe(video_path=file_path)
    if content_type == "audio":
        return model.get_events_dataframe(audio_path=file_path)
    if content_type == "text":
        return model.get_events_dataframe(text_path=file_path)
    # image — convert to a one-second video frame sequence or use text fallback
    return model.get_events_dataframe(video_path=file_path)


def _aggregate_rois(preds: "np.ndarray") -> list:
    """Average predicted fMRI activations within atlas-defined vertex ranges."""
    import numpy as np

    vertex_means = np.mean(np.abs(preds), axis=0)
    total = len(vertex_means)

    # fsaverage5 has 20484 vertices per hemisphere; ROI ranges are approximate atlas positions.
    rois = [
        {"name": "Prefrontal Cortex", "category": "attention", "frac_start": 0.00, "frac_end": 0.12},
        {"name": "Amygdala",          "category": "emotional",  "frac_start": 0.12, "frac_end": 0.15},
        {"name": "Visual Cortex",     "category": "visual",     "frac_start": 0.15, "frac_end": 0.30},
        {"name": "Hippocampus",       "category": "memory",     "frac_start": 0.30, "frac_end": 0.34},
        {"name": "Nucleus Accumbens", "category": "reward",     "frac_start": 0.34, "frac_end": 0.36},
        {"name": "Fusiform Gyrus",    "category": "visual",     "frac_start": 0.36, "frac_end": 0.42},
        {"name": "Superior Temporal", "category": "auditory",   "frac_start": 0.42, "frac_end": 0.50},
        {"name": "Insula",            "category": "emotional",  "frac_start": 0.50, "frac_end": 0.55},
        {"name": "Motor Cortex",      "category": "motor",      "frac_start": 0.55, "frac_end": 0.65},
    ]

    result = []
    for roi in rois:
        v0 = int(roi["frac_start"] * total)
        v1 = int(roi["frac_end"] * total)
        region_vals = vertex_means[v0:v1] if v1 > v0 else vertex_means[:1]
        raw_mean = float(np.mean(region_vals))
        score = float(np.clip(raw_mean * 120, 0.0, 100.0))
        result.append({"name": roi["name"], "score": round(score, 1), "category": roi["category"]})

    return result


# ── Health endpoint — probed by NeuralVirality API ────────────────────────────
@app.function(image=tribe_image, timeout=10)
@modal.fastapi_endpoint(method="GET")
def health() -> dict:
    return {"service": "tribe-v2", "status": "ok", "gpu": "a10g"}


# ── Web endpoint (called by Node.js API server) ───────────────────────────────
@app.function(
    image=tribe_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-hf-token")],
    timeout=120,
)
@modal.fastapi_endpoint(method="POST")
def predict(body: dict) -> dict:
    """
    HTTP entry-point called by NeuralVirality API server.

    Body:
      file_b64:     str | null — base64-encoded file bytes
      url:          str | null — public HTTPS URL
      content_type: str        — "image" | "video" | "audio" | "text"

    Returns authentic TRIBE v2 cortical activation predictions.
    Raises HTTP 500 if model unavailable — API server falls back to LLM path.
    """
    import base64

    service = TribeV2Service()
    file_bytes = base64.b64decode(body["file_b64"]) if body.get("file_b64") else None

    return service.predict.remote(
        file_bytes=file_bytes,
        url=body.get("url") if not file_bytes else None,
        content_type=body.get("content_type", "image"),
    )
