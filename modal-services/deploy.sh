#!/usr/bin/env bash
# Deploy all NeuralVirality Modal services
# Prerequisites:
#   1. pip install modal
#   2. modal token set --token-id $MODAL_TOKEN_ID --token-secret $MODAL_TOKEN_SECRET
#   3. modal secret create neuralvirality-hf-token HF_TOKEN=<your-hf-token>
#      (HuggingFace token with access to meta-llama/Llama-3.2-3B-Instruct and facebook/tribev2)

set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=== Deploying TRIBE v2 service ==="
modal deploy "$DIR/tribe_v2_service.py"

echo "=== Deploying MiroFish service ==="
modal deploy "$DIR/mirofish_service.py"

echo "=== Deploying AutoResearch service ==="
modal deploy "$DIR/autoresearch_service.py"

echo ""
echo "✓ All Modal services deployed!"
echo ""
echo "Set these env vars in your Replit project:"
echo "  MODAL_TOKEN_ID     — from modal.com → Settings → API Tokens"
echo "  MODAL_TOKEN_SECRET — from modal.com → Settings → API Tokens"
echo ""
echo "The API server will use Modal GPU inference when MODAL_TOKEN_ID is set."
echo "Without it, deterministic demo results are returned for testing."
