#!/usr/bin/env bash
# Adds the store API environment variables to the linked Vercel project
# (Development, Preview, Production) and pulls them into .env.local.
# Values are read from the terminal without echo and passed via stdin,
# so they never appear in shell history or the process list.
set -euo pipefail

TARGETS="${VERCEL_ENV_TARGETS:-development,preview,production}"
DEFAULT_API_BASE_URL="https://vercel-agentic-swag-store-api.vercel.app/api"

command -v vercel >/dev/null || { echo "Vercel CLI not found: npm i -g vercel" >&2; exit 1; }
[ -d .vercel ] || { echo "Project not linked: run 'vercel link' first" >&2; exit 1; }

add_var() {
  local name="$1" value="$2"
  printf '%s' "$value" | vercel env add "$name" "$TARGETS" --force --no-sensitive >/dev/null
  echo "✓ $name → $TARGETS"
}

read -r -s -p "BYPASS_SECRET: " bypass; echo
[ -n "$bypass" ] || { echo "BYPASS_SECRET is required" >&2; exit 1; }

read -r -p "API_BASE_URL [$DEFAULT_API_BASE_URL]: " api_base
api_base="${api_base:-$DEFAULT_API_BASE_URL}"

add_var BYPASS_SECRET "$bypass"
add_var API_BASE_URL "$api_base"
unset bypass

vercel env pull .env.local --yes >/dev/null
echo "✓ .env.local updated: $(grep -oE '^[A-Z_]+' .env.local | tr '\n' ' ')"
