"""
Pytest configuration for NeuralVirality pipeline contract tests.

By default, tests run in fixture mode (USE_FIXTURES=1) so they pass
without live Modal credentials. Set USE_FIXTURES=0 and provide the
TRIBE_ENDPOINT_URL / MIROFISH_ENDPOINT_URL / AUTORESEARCH_ENDPOINT_URL
environment variables to run against live Modal endpoints.
"""
import os
import pytest


def pytest_configure(config):
    use_fixtures = os.getenv("USE_FIXTURES", "1")
    mode = "fixture" if use_fixtures == "1" else "live-endpoint"
    print(f"\nNeuralVirality contract tests running in {mode} mode")
