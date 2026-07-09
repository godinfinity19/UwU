#!/usr/bin/env bash
# Run the Reels Factory web app locally (Phase 1).
# Full Docker stack (web + caddy): `docker compose up -d --build`.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/app"

if [ ! -f ".env.local" ]; then
  echo "⚠️  app/.env.local not found — copying from .env.example."
  echo "    Fill in your Supabase keys, then re-run."
  cp .env.example .env.local
fi

if [ ! -d "node_modules" ]; then
  echo "📦 Installing dependencies…"
  npm install
fi

echo "🚀 Starting Next.js dev server on http://localhost:3000"
npm run dev
