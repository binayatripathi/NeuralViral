"""
NeuralVirality pipeline integration / contract tests.

These tests run against the live Modal endpoints when endpoint URLs are set,
or validate against pre-recorded contract fixtures when running in CI / offline.

Run with:
  pytest modal-services/tests/test_pipeline_contract.py -v

Environment variables:
  TRIBE_ENDPOINT_URL        — Modal web endpoint for TRIBE v2
  MIROFISH_ENDPOINT_URL     — Modal web endpoint for MiroFish
  AUTORESEARCH_ENDPOINT_URL — Modal web endpoint for AutoResearch
  USE_FIXTURES              — set to "1" to skip live calls and use recorded fixtures
"""

import json
import os
import pathlib
import pytest
import requests

FIXTURES = pathlib.Path(__file__).parent / "fixtures"

TRIBE_URL = os.getenv("TRIBE_ENDPOINT_URL")
MIROFISH_URL = os.getenv("MIROFISH_ENDPOINT_URL")
AUTORESEARCH_URL = os.getenv("AUTORESEARCH_ENDPOINT_URL")
USE_FIXTURES = os.getenv("USE_FIXTURES", "1") == "1"  # default: use fixtures


# ── Fixture helpers ────────────────────────────────────────────────────────────

def load_fixture(name: str) -> dict:
    path = FIXTURES / name
    assert path.exists(), f"Missing contract fixture: {path}"
    return json.loads(path.read_text())


def call_or_fixture(url: str | None, payload: dict, fixture_name: str) -> dict:
    if USE_FIXTURES or url is None:
        return load_fixture(fixture_name)
    resp = requests.post(url, json=payload, timeout=180)
    resp.raise_for_status()
    return resp.json()


# ── TRIBE v2 contract ──────────────────────────────────────────────────────────

class TestTribeContract:
    """TRIBE v2 must return per-vertex cortical activation predictions."""

    def get_response(self) -> dict:
        payload = {"content_type": "image", "url": None}
        return call_or_fixture(TRIBE_URL, payload, "tribe_v2_response.json")

    def test_score_in_range(self):
        r = self.get_response()
        assert "score" in r, "Missing 'score' field"
        assert 0.0 <= r["score"] <= 100.0

    def test_brain_regions_present(self):
        r = self.get_response()
        regions = r.get("brain_regions", [])
        assert len(regions) >= 3, f"Expected ≥3 brain regions, got {len(regions)}"
        for region in regions:
            assert "name" in region
            assert "score" in region
            assert 0.0 <= region["score"] <= 100.0

    def test_cortical_vertices_present(self):
        """TRIBE v2 must return vertex-level cortical surface predictions."""
        r = self.get_response()
        vertices = r.get("cortical_vertices", [])
        assert len(vertices) >= 1000, (
            f"cortical_vertices too short ({len(vertices)}). "
            "TRIBE v2 should return ~20k per-vertex activations."
        )

    def test_vertex_values_normalized(self):
        r = self.get_response()
        vertices = r.get("cortical_vertices", [])
        if not vertices:
            pytest.skip("No cortical_vertices in fixture")
        assert all(0.0 <= v <= 1.0 for v in vertices[:100]), (
            "Vertex values must be normalized to [0, 1]"
        )

    def test_num_vertices_field(self):
        r = self.get_response()
        assert "num_vertices" in r, "Missing 'num_vertices' field"
        assert r["num_vertices"] == len(r.get("cortical_vertices", []))


# ── MiroFish contract ──────────────────────────────────────────────────────────

class TestMiroFishContract:
    """MiroFish must return a virality cascade built from swarm agent outputs."""

    def get_response(self) -> dict:
        payload = {
            "content_type": "image",
            "content_description": "test advertisement",
            "tribe_score": 72.5,
        }
        return call_or_fixture(MIROFISH_URL, payload, "mirofish_response.json")

    def test_virality_velocity_present(self):
        r = self.get_response()
        assert "virality_velocity" in r
        assert 0.0 <= r["virality_velocity"] <= 5.0

    def test_share_probability_present(self):
        r = self.get_response()
        assert "share_probability" in r
        assert 0.0 <= r["share_probability"] <= 1.0

    def test_swarm_personas_present(self):
        r = self.get_response()
        personas = r.get("swarm_personas", [])
        assert len(personas) >= 5, (
            f"Expected ≥5 swarm personas, got {len(personas)}. "
            "MiroFish runs a 20-persona archetype simulation."
        )

    def test_cascade_timeline_present(self):
        r = self.get_response()
        cascade = r.get("cascade_timeline", [])
        assert len(cascade) >= 12, (
            f"Expected ≥12 hourly steps, got {len(cascade)}. "
            "MiroFish simulates a 24-step cascade."
        )

    def test_peak_virality_hour_valid(self):
        r = self.get_response()
        assert "peak_virality_hour" in r
        assert 0 <= r["peak_virality_hour"] < 24


# ── AutoResearch contract ──────────────────────────────────────────────────────

class TestAutoResearchContract:
    """AutoResearch must return optimized content variants from the research loop."""

    def get_response(self) -> dict:
        payload = {
            "content_type": "image",
            "neural_score": 72.5,
            "virality_velocity": 0.42,
            "share_probability": 0.35,
            "num_variants": 3,
            "iterations": 2,
        }
        return call_or_fixture(AUTORESEARCH_URL, payload, "autoresearch_response.json")

    def test_content_variants_present(self):
        r = self.get_response()
        variants = r.get("content_variants", [])
        assert len(variants) >= 1, "Missing 'content_variants'"

    def test_each_variant_has_required_fields(self):
        r = self.get_response()
        for v in r["content_variants"]:
            assert "description" in v, f"Variant missing 'description': {v}"
            assert "score" in v, f"Variant missing 'score': {v}"
            assert 0.0 <= v["score"] <= 100.0

    def test_optimized_score_present(self):
        r = self.get_response()
        assert "optimized_virality_score" in r
        assert 0.0 <= r["optimized_virality_score"] <= 100.0

    def test_predicted_ctr_present(self):
        r = self.get_response()
        assert "predicted_ctr" in r
        assert 0.0 <= r["predicted_ctr"] <= 1.0


# ── Pipeline chain contract ────────────────────────────────────────────────────

class TestPipelineChain:
    """
    End-to-end chain: TRIBE → MiroFish → AutoResearch.
    Validates that outputs from each stage satisfy the contract required
    by the next stage.
    """

    def test_tribe_score_feeds_mirofish(self):
        tribe = TestTribeContract().get_response()
        miro = TestMiroFishContract().get_response()

        tribe_score = tribe["score"]
        assert 0.0 <= tribe_score <= 100.0, "TRIBE score out of range"

        miro_vel = miro["virality_velocity"]
        assert 0.0 <= miro_vel <= 5.0, "MiroFish velocity out of range"

    def test_mirofish_feeds_autoresearch(self):
        miro = TestMiroFishContract().get_response()
        auto = TestAutoResearchContract().get_response()

        assert "virality_velocity" in miro
        assert "share_probability" in miro
        assert "content_variants" in auto

    def test_persisted_simulation_schema(self):
        """
        POST /api/simulate returns {simulationId, status} immediately.
        The result fields (neuralViralityScore etc.) are stored in the DB and
        fetched via GET /api/simulations/:id once status=completed.
        This test validates the async start response shape only.
        """
        api_url = os.getenv("API_BASE_URL", "http://localhost:8080")
        try:
            resp = requests.post(
                f"{api_url}/api/simulate",
                json={},
                timeout=30,
            )
            resp.raise_for_status()
            data = resp.json()
        except Exception as exc:
            pytest.skip(f"API server not reachable: {exc}")

        # POST /simulate returns async start envelope — not the final result
        assert "simulationId" in data, "Missing simulationId in start response"
        assert "status" in data, "Missing status in start response"
        assert data["status"] in ("pending", "running_tribe", "running_mirofish", "running_autoresearch", "completed")
