#!/usr/bin/env bash
# Serve the built Worker (`.open-next/`, from `npm run cf:build`) with workerd and
# run the UI checks against it — the exact bundle a deploy ships, in a browser.
#
# No Cloudflare account is involved: `wrangler dev --local` runs workerd on this
# machine. The design preview is switched on for this process only; the deployed
# Worker never has it (`isDesignPreviewEnabled`). Used by the Deploy and the UI
# checks workflows, and the same command works in a sandbox.
set -euo pipefail

PORT="${UI_CHECK_PORT:-8787}"
LOG="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/ui-check-wrangler.log"

# Something already answering on the port would be checked in this bundle's place
# (ISSUES ME-24: an old server held the port and answered for the new build).
if curl -fs -o /dev/null "http://localhost:${PORT}/"; then
  echo "something already answers on :${PORT} — stop it, or set UI_CHECK_PORT" >&2
  exit 1
fi

# Its own session, so the whole tree — npx, wrangler, workerd — stops together.
WRANGLER_SEND_METRICS=false setsid npx wrangler dev --local --port "$PORT" \
  --var DASHBOARD_URL: --var APP_URL: --var COOKIE_DOMAIN: --var UWU_DESIGN_PREVIEW:1 \
  >"$LOG" 2>&1 &
SERVER=$!
trap 'kill -- -"$SERVER" 2>/dev/null || true' EXIT

for _ in $(seq 1 90); do
  if curl -fs -o /dev/null "http://localhost:${PORT}/api/health"; then break; fi
  if ! kill -0 "$SERVER" 2>/dev/null; then
    echo "wrangler dev stopped before the Worker answered:" >&2
    tail -40 "$LOG" >&2
    exit 1
  fi
  sleep 2
done

UI_CHECK_URL="http://localhost:${PORT}" npm run ui:check
