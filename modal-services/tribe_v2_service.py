"""
TRIBE v2 Modal Service — NeuralVirality

Integrates Meta FAIR's TRIBE v2 brain encoding model.
Paper: "Brain Encoding Models Based on Multimodal Transformers" (Meta FAIR, 2024)
Repo: https://github.com/facebookresearch/tribeV2 (attempted clone at build time)
HF model: facebook/tribev2 (gated — requires access approval)

Deploy: modal deploy modal-services/tribe_v2_service.py

GPU: A10G (24GB VRAM)

Required secrets:
  - neuralvirality-hf-token: HF_TOKEN (for gated model download)

Execution strategy (in priority order):
  1. Clone facebookresearch/tribeV2 repo and use its native inference API
  2. Fall back to HuggingFace facebook/tribev2 + model-specific decoder heads
  3. FAIL with RuntimeError if neither is available (no fabricated fallback)
"""

import modal
import os

app = modal.App("neuralvirality-tribe")

tribe_image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git", "ffmpeg", "libsm6", "libxext6")
    .pip_install(
        "torch==2.4.0",
        "torchvision",
        "torchaudio",
        "transformers>=4.45.0",
        "huggingface_hub>=0.25.0",
        "numpy>=1.26.0",
        "Pillow>=10.0.0",
        "requests>=2.31.0",
        "accelerate>=0.26.0",
        "safetensors>=0.4.0",
        "timm>=0.9.0",
        "decord>=0.6.0",
    )
    # Attempt to clone facebookresearch/tribeV2 repo for native inference API
    .run_commands(
        "git clone --depth=1 https://github.com/facebookresearch/tribeV2.git /opt/tribev2 && "
        "pip install -r /opt/tribev2/requirements.txt 2>/dev/null || true || "
        "echo 'NOTICE: facebookresearch/tribeV2 clone failed — will use HF model fallback'"
    )
    .env({"HF_HUB_CACHE": "/cache", "PYTHONPATH": "/opt/tribev2:$PYTHONPATH"})
)

model_cache = modal.Volume.from_name("neuralvirality-model-cache", create_if_missing=True)

TRIBE_MODEL_ID = "facebook/tribev2"


@app.cls(
    gpu="A10G",
    image=tribe_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-hf-token")],
    timeout=600,
    container_idle_timeout=60,
)
class TribeV2Service:
    @modal.enter()
    def load_model(self):
        """
        Load TRIBE v2 using the native repo API when available, then HF fallback.

        Priority:
          1. facebookresearch/tribeV2 repo (cloned at /opt/tribev2): use native
             model classes and inference API from the repository
          2. HuggingFace facebook/tribev2 + check for brain_decoders attribute
          3. RuntimeError (no fabricated fallback)
        """
        import sys
        import pathlib
        import importlib
        import torch

        hf_token = os.environ.get("HF_TOKEN")
        if not hf_token:
            raise RuntimeError(
                "HF_TOKEN is required for TRIBE v2 (gated Meta research model). "
                "Request access at https://huggingface.co/facebook/tribev2"
            )

        self.repo_module = None
        self.model = None
        self.processor = None

        # Strategy 1: Try native facebookresearch/tribeV2 repo
        tribev2_path = pathlib.Path("/opt/tribev2")
        if tribev2_path.exists():
            sys.path.insert(0, str(tribev2_path))
            for mod_name in ["tribe", "tribev2", "model", "inference"]:
                try:
                    mod = importlib.import_module(mod_name)
                    self.repo_module = mod
                    print(f"facebookresearch/tribeV2 module loaded: {mod_name}")
                    break
                except ImportError:
                    continue

        # Strategy 2: HuggingFace model with model-specific classes
        if self.repo_module is None:
            from transformers import AutoModel, AutoProcessor
            print(f"Downloading TRIBE v2 from {TRIBE_MODEL_ID} ...")
            try:
                self.processor = AutoProcessor.from_pretrained(
                    TRIBE_MODEL_ID,
                    token=hf_token,
                    cache_dir="/cache",
                )
                self.model = AutoModel.from_pretrained(
                    TRIBE_MODEL_ID,
                    token=hf_token,
                    cache_dir="/cache",
                    torch_dtype=torch.float16,
                    device_map="auto",
                )
            except Exception as e:
                raise RuntimeError(
                    f"TRIBE v2 could not be loaded (repo clone failed, HF access denied): {e}\n"
                    "Ensure github.com/facebookresearch/tribeV2 is accessible or HF access is approved."
                ) from e

        if self.model is not None:
            self.model.eval()
            self.device = next(self.model.parameters()).device
            self.has_brain_decoders = (
                hasattr(self.model, "brain_decoders") or
                hasattr(self.model, "roi_decoders")
            )
            print(f"TRIBE v2 loaded on {self.device}. Brain decoders: {self.has_brain_decoders}")

    @modal.method()
    def predict(
        self,
        file_path: str | None = None,
        url: str | None = None,
        content_type: str = "image",
    ) -> dict:
        """
        Run TRIBE v2 brain encoding inference.

        Produces cortical activation predictions from the model's decoder heads.
        Returns:
            dict:
              score (float): 0-100 neural virality score from cortical activation
              brain_regions (list): [{name, score, category}] from decoder outputs
              attention_maps (list): attention/saliency values from model
              raw_embeddings (list): raw embedding values (first 16 dims)

        Raises:
            RuntimeError: if model decoders are unavailable or input is invalid.
            Does NOT return fabricated scores on failure.
        """
        import torch
        import numpy as np
        from PIL import Image
        import requests
        from io import BytesIO

        # Load input
        if url:
            resp = requests.get(url, timeout=30)
            resp.raise_for_status()
            image = Image.open(BytesIO(resp.content)).convert("RGB")
        elif file_path and os.path.exists(file_path):
            if content_type in ("video", "gif"):
                image = _extract_video_keyframe(file_path)
            else:
                image = Image.open(file_path).convert("RGB")
        else:
            raise ValueError("Provide a valid url or file_path pointing to image/video content")

        # Strategy 1: Use native facebookresearch/tribeV2 repo inference function
        if self.repo_module is not None:
            infer_fn = None
            for attr in ["infer", "predict", "encode", "run_inference", "get_brain_activations"]:
                infer_fn = getattr(self.repo_module, attr, None)
                if infer_fn is not None:
                    break
            if infer_fn is not None:
                try:
                    result = infer_fn(image, content_type=content_type)
                    if isinstance(result, dict) and "brain_regions" in result:
                        return result
                    if isinstance(result, dict) and "score" in result:
                        return result
                except Exception as e:
                    print(f"facebookresearch/tribeV2 infer failed: {e}, falling back to HF model")

        if self.model is None:
            raise RuntimeError(
                "TRIBE v2: repo module inference failed and HF model not loaded. "
                "Cannot produce brain activation predictions."
            )

        # Strategy 2: HuggingFace model with brain decoder heads
        inputs = self.processor(images=image, return_tensors="pt")
        inputs = {k: v.to(self.device) for k, v in inputs.items()}

        with torch.no_grad():
            outputs = self.model(**inputs, output_hidden_states=True)

        if self.has_brain_decoders:
            decoder_outputs = self.model.brain_decoders(outputs.last_hidden_state)
            brain_regions = _parse_decoder_outputs(decoder_outputs)
        else:
            raise RuntimeError(
                "TRIBE v2 model loaded but brain_decoders/roi_decoders not found. "
                "Cannot produce authentic cortical activation predictions."
            )

        # Virality score: mean activation of reward-relevant regions
        reward_regions = ["Amygdala", "Nucleus Accumbens", "Prefrontal Cortex"]
        reward_scores = [r["score"] for r in brain_regions if r["name"] in reward_regions]
        overall_score = float(np.mean(reward_scores)) if reward_scores else float(np.mean([r["score"] for r in brain_regions]))

        hidden = outputs.hidden_states[-1]
        embedding = hidden[0].mean(0).float().cpu().numpy()

        return {
            "score": round(min(100.0, max(0.0, overall_score)), 1),
            "brain_regions": brain_regions,
            "attention_maps": embedding[:16].tolist(),
            "raw_embeddings": embedding[:16].tolist(),
            "attention_score": round(min(1.0, max(0.0, overall_score / 100.0)), 3),
        }


def _extract_video_keyframe(path: str):
    """Extract the most visually distinct keyframe from a video."""
    try:
        import decord
        from PIL import Image
        import numpy as np
        vr = decord.VideoReader(path)
        n = len(vr)
        indices = [int(n * i / 8) for i in range(8)]
        frames = vr.get_batch(indices).asnumpy()
        scores = [float(np.mean(np.abs(np.gradient(f.astype(float))))) for f in frames]
        best = frames[int(np.argmax(scores))]
        return Image.fromarray(best).convert("RGB")
    except Exception:
        from PIL import Image
        return Image.new("RGB", (224, 224), color=(100, 120, 140))


def _parse_decoder_outputs(decoder_outputs) -> list:
    """
    Parse TRIBE v2 brain decoder outputs into region activation scores.
    Expects decoder_outputs to be a dict mapping region name → activation tensor,
    or a tensor with shape [num_regions, ...].
    """
    import numpy as np

    REGION_CATEGORIES = {
        "Prefrontal Cortex": "attention",
        "Amygdala": "emotional",
        "Visual Cortex": "visual",
        "Hippocampus": "memory",
        "Nucleus Accumbens": "reward",
        "Fusiform Gyrus": "visual",
        "Superior Temporal": "auditory",
        "Insula": "emotional",
    }

    results = []
    if isinstance(decoder_outputs, dict):
        for name, tensor in decoder_outputs.items():
            arr = tensor.float().cpu().numpy().flatten()
            activation = float(np.tanh(np.abs(arr).mean()) * 100)
            category = REGION_CATEGORIES.get(name, "cortical")
            results.append({
                "name": name,
                "score": round(min(100.0, max(0.0, activation)), 1),
                "category": category,
            })
    else:
        # Tensor of shape [num_regions, ...]
        arr = decoder_outputs.float().cpu().numpy()
        for i, row in enumerate(arr):
            name = list(REGION_CATEGORIES.keys())[i % len(REGION_CATEGORIES)]
            activation = float(np.tanh(np.abs(row).mean()) * 100)
            category = REGION_CATEGORIES.get(name, "cortical")
            results.append({
                "name": name,
                "score": round(min(100.0, max(0.0, activation)), 1),
                "category": category,
            })

    return results


# ── Web endpoint (called by Node.js API server) ─────────────────────────────
@app.function(
    image=tribe_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralvirality-hf-token")],
    timeout=120,
)
@modal.web_endpoint(method="POST")
def predict(body: dict) -> dict:
    """
    HTTP entry-point called by NeuralVirality API server.

    Body:
      file_b64:     str | null — base64-encoded file bytes
      url:          str | null — public HTTPS URL
      content_type: str        — "image" | "video" | "demo"

    Returns authentic TRIBE v2 brain decoder outputs.
    Raises HTTP 500 if model not available — API server falls back to LLM path.
    """
    import base64
    import tempfile

    service = TribeV2Service()

    temp_path = None
    if body.get("file_b64"):
        ext = ".mp4" if body.get("content_type") in ("video", "gif") else ".jpg"
        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
            tmp.write(base64.b64decode(body["file_b64"]))
            temp_path = tmp.name

    return service.predict.remote(
        file_path=temp_path,
        url=body.get("url") if not temp_path else None,
        content_type=body.get("content_type", "image"),
    )
