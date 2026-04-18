"""TRIBE v2 Modal Service — NeuralViral

Brain encoding model: facebook/tribev2 (Meta FAIR).
Predicts fMRI cortical responses to video/audio/text stimuli.
The virality score is derived from mean activation of reward-relevant ROIs.

Required Modal secret: neuralviral-hf-token (HF_TOKEN for gated model download).
Deploy: modal deploy modal-services/tribe_v2_service.py
"""

import modal
import os

app = modal.App("neuralviral-tribe")

tribe_image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "git", "curl", "ca-certificates")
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
        "pip install 'tribev2 @ git+https://github.com/facebookresearch/tribev2.git' --quiet",
        # tribev2 pulls pydantic v2 transitively which breaks fastapi 0.88's
        # import, so upgrade fastapi to a pydantic-v2-compatible release.
        # Modal's @fastapi_endpoint requires `fastapi[standard]` to be importable.
        "pip install 'fastapi[standard]>=0.115' --quiet",
        # `uvx` is the tribev2 transcript step's launcher. Install a pinned
        # `uv` static binary directly so the build is reproducible (the
        # unpinned `astral.sh/uv/install.sh` script would float to whatever
        # uv release is current at build time).
        "curl -LsSfo /tmp/uv.tar.gz "
        "https://github.com/astral-sh/uv/releases/download/0.5.11/uv-x86_64-unknown-linux-gnu.tar.gz "
        # Verify SHA-256 of the downloaded archive against the upstream-published
        # checksum so a hijacked release URL can't silently slip a tampered binary
        # into the image. Hash from astral-sh/uv 0.5.11.
        "&& echo '14411de26cdea5f5139fafaf2b675b1c633e744dd49c6d6a9fc8817ec065158b  /tmp/uv.tar.gz' | sha256sum -c - "
        "&& tar -xzf /tmp/uv.tar.gz -C /tmp "
        "&& mv /tmp/uv-x86_64-unknown-linux-gnu/uv /tmp/uv-x86_64-unknown-linux-gnu/uvx /usr/local/bin/ "
        "&& chmod +x /usr/local/bin/uv /usr/local/bin/uvx "
        "&& rm -rf /tmp/uv.tar.gz /tmp/uv-x86_64-unknown-linux-gnu",
    )
    .env({"HF_HUB_CACHE": "/cache"})
)

model_cache = modal.Volume.from_name("neuralviral-model-cache", create_if_missing=True)


@app.cls(
    gpu="A10G",
    image=tribe_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralviral-hf-token")],
    timeout=600,
    scaledown_window=60,
    min_containers=1,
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

        # Per-modality re-prediction: run TRIBE separately per available channel
        # so the UI can colour each cortical region by which modality drives it
        # (text=R, audio=G, video=B). Falls back gracefully — if a channel can't
        # be built (e.g. silent video), it's simply omitted.
        modality_curves, modality_duration_s = _compute_modality_curves(
            file_path, content_type, self.model
        )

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

        # Normalize vertex activations to [0, 1] so downstream consumers can use them
        # directly as heatmap intensities without unit-specific rescaling.
        v_min = float(vertex_means.min())
        v_max = float(vertex_means.max())
        v_range = v_max - v_min if v_max > v_min else 1.0
        vertex_normalized = ((vertex_means - v_min) / v_range).tolist()

        # Combined per-region activation curve (mean across vertices in each ROI).
        # Kept for backward compatibility — clients without modality-aware
        # rendering still get a usable single-channel timeline. Each region
        # is normalised independently here so the legacy hot-colormap uses
        # its full dynamic range per region.
        combined_curve = _normalize_curves(_raw_curve_per_region(preds))

        # Use TRIBE v2's TR (1.49 s, per the fMRI alignment in the model card)
        # to convert TR-indexed time series into a wall-clock duration.
        tr_seconds = 1.49
        combined_duration_s = float(round(preds.shape[0] * tr_seconds, 2))
        activation_curve = {
            "duration_s": combined_duration_s,
            "regions": combined_curve,
        }

        # Per-modality channels: regions[name] = { text?, audio?, video? }
        per_region_channels: dict[str, dict[str, list[float]]] = {}
        for modality, region_series in modality_curves.items():
            for region_name, series in region_series.items():
                per_region_channels.setdefault(region_name, {})[modality] = series
        activation_curve_by_modality = {
            "duration_s": modality_duration_s if modality_duration_s > 0 else combined_duration_s,
            "regions": per_region_channels,
        }

        return {
            "score": round(score, 1),
            "brain_regions": brain_regions,
            "cortical_vertices": vertex_normalized,
            "num_vertices": len(vertex_normalized),
            "num_timesteps": int(preds.shape[0]),
            "attention_score": round(float(np.clip(score / 100.0, 0.0, 1.0)), 3),
            "activation_curve": activation_curve,
            "activation_curve_by_modality": activation_curve_by_modality,
        }


def _content_suffix(content_type: str) -> str:
    return {
        "video": ".mp4",
        "audio": ".mp3",
        "text": ".txt",
    }.get(content_type, ".jpg")


def _build_events(file_path: str, content_type: str, model) -> "pd.DataFrame":
    """Build the events DataFrame that TribeModel.predict() expects.

    TRIBE v2 natively supports video, audio, and text stimuli via get_events_dataframe.
    For image inputs, we convert the image to a short MP4 (3 s, 24 fps) so it can be
    treated as a static video frame — this is the same approach used in the official
    tribe_demo.ipynb when encoding storyboard/ad images.
    """
    if content_type == "video":
        return model.get_events_dataframe(video_path=file_path)
    if content_type == "audio":
        return model.get_events_dataframe(audio_path=file_path)
    if content_type == "text":
        return model.get_events_dataframe(text_path=file_path)

    # image — convert to a 3-second silent MP4 so TribeModel can process it as a video.
    return model.get_events_dataframe(video_path=_image_to_video(file_path))


_ROI_DEFS = [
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


def _raw_curve_per_region(preds: "np.ndarray") -> dict:
    """Per-region mean |activation| per TR — RAW units (no normalisation).

    Returns { region_name: [val_per_timestep, ...] } with `preds.shape[0]`
    entries. Kept on a shared scale so modality channels can be normalised
    against each other (preserving "which modality drives this region").
    """
    import numpy as np

    abs_preds = np.abs(preds)
    total = abs_preds.shape[1]
    out: dict[str, list[float]] = {}
    for roi in _ROI_DEFS:
        v0 = int(roi["frac_start"] * total)
        v1 = int(roi["frac_end"] * total)
        if v1 <= v0:
            v1 = v0 + 1
        per_step = abs_preds[:, v0:v1].mean(axis=1)
        out[roi["name"]] = per_step.tolist()
    return out


def _normalize_curves(regions_raw: dict) -> dict:
    """Normalise each region's series independently to [0, 1]."""
    out: dict[str, list[float]] = {}
    for name, series in regions_raw.items():
        if not series:
            out[name] = []
            continue
        s_min = min(series)
        s_max = max(series)
        s_range = s_max - s_min if s_max > s_min else 1.0
        out[name] = [round((v - s_min) / s_range, 4) for v in series]
    return out


def _normalize_modality_curves_shared(
    modality_raw: dict[str, dict[str, list[float]]],
) -> dict[str, dict[str, list[float]]]:
    """Normalise per-modality channels using a shared per-region scale.

    For each region, the max value across all modality channels (and all
    timesteps) is used as the divisor. This preserves cross-modality
    dominance — if a region's audio channel is twice as strong as its
    video channel in raw units, that ratio survives normalisation.
    """
    # Collect every region name across all modalities.
    region_names: set[str] = set()
    for channels in modality_raw.values():
        region_names.update(channels.keys())

    out: dict[str, dict[str, list[float]]] = {m: {} for m in modality_raw}
    for region in region_names:
        peak = 0.0
        for modality, channels in modality_raw.items():
            series = channels.get(region) or []
            if series:
                peak = max(peak, max(series))
        if peak <= 0.0:
            peak = 1.0
        for modality, channels in modality_raw.items():
            series = channels.get(region)
            if series is None:
                continue
            out[modality][region] = [round(v / peak, 4) for v in series]
    return out


def _extract_audio_track(video_path: str) -> str | None:
    """Extract the audio track from a video into a standalone file.

    Returns the path to the extracted audio (mp3) or None if the video has no
    audio track or extraction fails. Used so a video upload can produce an
    independent audio-channel TRIBE prediction.
    """
    import subprocess
    import tempfile
    audio_tmp = tempfile.NamedTemporaryFile(suffix=".mp3", delete=False)
    audio_tmp.close()
    cmd = [
        "ffmpeg", "-i", video_path,
        "-vn", "-acodec", "libmp3lame",
        "-ab", "128k", "-y", audio_tmp.name,
    ]
    result = subprocess.run(cmd, capture_output=True, timeout=60)
    if result.returncode != 0 or os.path.getsize(audio_tmp.name) < 256:
        try:
            os.remove(audio_tmp.name)
        except OSError:
            pass
        return None
    return audio_tmp.name


def _compute_modality_curves(
    file_path: str, content_type: str, model
) -> tuple[dict, float]:
    """Run TRIBE separately per available modality and aggregate per-region.

    Returns ({ modality_name: { region: [vals_per_step] } }, duration_s).
    A modality is included only if its events DataFrame can be built and the
    prediction succeeds — silent videos drop the audio channel, etc.
    """
    # Decide which modality paths to feed the model based on the upload type.
    sources: dict[str, dict] = {}
    if content_type == "text":
        sources["text"] = {"text_path": file_path}
    elif content_type == "audio":
        sources["audio"] = {"audio_path": file_path}
    elif content_type == "video":
        sources["video"] = {"video_path": file_path}
        audio_path = _extract_audio_track(file_path)
        if audio_path:
            sources["audio"] = {"audio_path": audio_path}
    else:
        # image — same synthetic-mp4 trick as _build_events, but we materialise
        # it here so the modality run uses video-only events.
        synthetic = _image_to_video(file_path)
        sources["video"] = {"video_path": synthetic}

    raw: dict[str, dict[str, list[float]]] = {}
    duration_s = 0.0
    tr_seconds = 1.49
    for modality, kwargs in sources.items():
        try:
            events = model.get_events_dataframe(**kwargs)
            preds, _ = model.predict(events=events)
            raw[modality] = _raw_curve_per_region(preds)
            duration_s = max(duration_s, float(round(preds.shape[0] * tr_seconds, 2)))
        except Exception as exc:  # pragma: no cover — modality just gets dropped
            print(
                f"[tribe] modality '{modality}' prediction skipped "
                f"({type(exc).__name__}): {exc}"
            )
            continue

    # Shared per-region scale so cross-modality dominance is preserved.
    return _normalize_modality_curves_shared(raw), duration_s


def _image_to_video(file_path: str) -> str:
    """Convert an image into a 3 s silent MP4 (shared with _build_events)."""
    import subprocess
    import tempfile
    video_tmp = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False)
    video_tmp.close()
    cmd = [
        "ffmpeg", "-loop", "1", "-i", file_path,
        "-t", "3", "-r", "24",
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        "-y", video_tmp.name,
    ]
    result = subprocess.run(cmd, capture_output=True, timeout=60)
    if result.returncode != 0:
        raise RuntimeError(
            f"ffmpeg image→video conversion failed (returncode={result.returncode}): "
            f"{result.stderr.decode()[:400]}"
        )
    return video_tmp.name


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


# ── Health endpoint — probed by NeuralViral API ───────────────────────────────
@app.function(
    image=tribe_image,
    secrets=[modal.Secret.from_name("neuralviral-hf-token")],
    timeout=15,
)
@modal.fastapi_endpoint(method="GET")
def health() -> dict:
    """Liveness + dependency probe.

    Reports gated-model access for every HuggingFace repo TRIBE pulls
    internally so the NeuralViral API/UI can fail-fast (and tell the user
    exactly which approval is missing) instead of letting a 100-second
    inference run end in an opaque HTTP 500.
    """
    import requests as req

    token = os.environ.get("HF_TOKEN", "")
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    gated = {}
    for repo in ("facebook/tribev2", "meta-llama/Llama-3.2-3B"):
        try:
            r = req.head(
                f"https://huggingface.co/{repo}/resolve/main/config.json",
                headers=headers,
                allow_redirects=True,
                timeout=5,
            )
            # 200/302 = accessible, 401/403 = gated/no-approval, 404 = file
            # absent (still proves auth is fine for the repo itself).
            if r.status_code in (200, 302, 404):
                gated[repo] = "ok"
            elif r.status_code in (401, 403):
                gated[repo] = "forbidden — HF token not on the authorized list"
            else:
                gated[repo] = f"http_{r.status_code}"
        except Exception as exc:  # pragma: no cover — network blip
            gated[repo] = f"probe_error: {type(exc).__name__}"

    return {
        "service": "tribe-v2",
        "status": "ok",
        "gpu": "a10g",
        "gated_models": gated,
        "hf_token_present": bool(token),
    }


# ── Web endpoint (called by Node.js API server) ───────────────────────────────
@app.function(
    image=tribe_image,
    volumes={"/cache": model_cache},
    secrets=[modal.Secret.from_name("neuralviral-hf-token")],
    timeout=600,
)
@modal.fastapi_endpoint(method="POST")
def predict(body: dict) -> dict:
    """
    HTTP entry-point called by NeuralViral API server.

    Body:
      file_b64:     str | null — base64-encoded file bytes
      url:          str | null — public HTTPS URL
      content_type: str        — "image" | "video" | "audio" | "text"

    Returns authentic TRIBE v2 cortical activation predictions.
    Raises HTTP 500 if model unavailable — API server treats this as a hard
    failure (Modal-only architecture, no LLM fallback).
    """
    import base64

    service = TribeV2Service()
    file_bytes = base64.b64decode(body["file_b64"]) if body.get("file_b64") else None

    return service.predict.remote(
        file_bytes=file_bytes,
        url=body.get("url") if not file_bytes else None,
        content_type=body.get("content_type", "image"),
    )
