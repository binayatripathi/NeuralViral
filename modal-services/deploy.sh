#!/usr/bin/env bash
# NeuralVirality Modal deployment script
# Run this after MODAL_TOKEN_ID and MODAL_TOKEN_SECRET are set as env vars.
set -euo pipefail

echo "=== NeuralVirality Modal Deployment ==="
echo ""

# Authenticate
echo "[1/6] Authenticating with Modal..."
modal token set \
  --token-id  "$MODAL_TOKEN_ID" \
  --token-secret "$MODAL_TOKEN_SECRET"

echo "[2/6] Creating Modal secrets..."

# HuggingFace token
modal secret create neuralvirality-hf-token \
  "HF_TOKEN=$HF_TOKEN" \
  --force 2>/dev/null || \
modal secret create neuralvirality-hf-token \
  "HF_TOKEN=$HF_TOKEN"

# OpenAI (for MiroFish and AutoResearch)
modal secret create neuralvirality-openai \
  "OPENAI_API_KEY=$OPENAI_API_KEY" \
  "OPENAI_BASE_URL=" \
  --force 2>/dev/null || \
modal secret create neuralvirality-openai \
  "OPENAI_API_KEY=$OPENAI_API_KEY" \
  "OPENAI_BASE_URL="

# Neo4j AuraDB (for MiroFish social graph)
modal secret create neuralvirality-neo4j \
  "NEO4J_URI=$NEO4J_URI" \
  "NEO4J_USERNAME=${NEO4J_USERNAME:-neo4j}" \
  "NEO4J_PASSWORD=$NEO4J_PASSWORD" \
  --force 2>/dev/null || \
modal secret create neuralvirality-neo4j \
  "NEO4J_URI=$NEO4J_URI" \
  "NEO4J_USERNAME=${NEO4J_USERNAME:-neo4j}" \
  "NEO4J_PASSWORD=$NEO4J_PASSWORD"

echo "[3/6] Deploying TRIBE v2 service..."
cd "$(dirname "$0")"
TRIBE_OUTPUT=$(modal deploy tribe_v2_service.py 2>&1)
echo "$TRIBE_OUTPUT"
TRIBE_URL=$(echo "$TRIBE_OUTPUT" | grep -oE 'https://[a-z0-9-]+--neuralvirality[a-z0-9-]*\.modal\.run[^ ]*' | head -1 || true)

echo "[4/6] Deploying MiroFish service..."
MIRO_OUTPUT=$(modal deploy mirofish_service.py 2>&1)
echo "$MIRO_OUTPUT"
MIRO_URL=$(echo "$MIRO_OUTPUT" | grep -oE 'https://[a-z0-9-]+--neuralvirality[a-z0-9-]*\.modal\.run[^ ]*' | head -1 || true)

echo "[5/6] Deploying AutoResearch service..."
AUTO_OUTPUT=$(modal deploy autoresearch_service.py 2>&1)
echo "$AUTO_OUTPUT"
AUTO_URL=$(echo "$AUTO_OUTPUT" | grep -oE 'https://[a-z0-9-]+--neuralvirality[a-z0-9-]*\.modal\.run[^ ]*' | head -1 || true)

echo ""
echo "[6/6] Endpoint URLs — add these as Replit secrets:"
echo "  TRIBE_ENDPOINT_URL=$TRIBE_URL"
echo "  MIROFISH_ENDPOINT_URL=$MIRO_URL"
echo "  AUTORESEARCH_ENDPOINT_URL=$AUTO_URL"
echo ""
echo "Disable DEMO_MODE once all three are set:"
echo "  DEMO_MODE=false"
