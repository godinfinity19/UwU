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
# 90 tries two seconds apart: three minutes for workerd to answer.
TRIES=90

# Stop with the reason and the server's last lines. On GitHub's runners the reason
# is also a job annotation: the step's log cannot be read from the sandbox this
# repository is kept from (ISSUES §3), annotations can.
fail() {
  echo "$1:" >&2
  tail -40 "$LOG" >&2 || true
  if [ "${GITHUB_ACTIONS:-}" = true ]; then
    printf '::error title=UI check stopped::%s%%0A%s\n' "$1" \
      "$(tail -c 3000 "$LOG" 2>/dev/null | sed 's/\x1b\[[0-9;]*m//g; s/%/%25/g; s/\r/%0D/g' | awk 'BEGIN{ORS="%0A"}{print}')"
  fi
  exit 1
}

# Something already answering on the port would be checked in this bundle's place
# (ISSUES ME-24: an old server held the port and answered for the new build).
if curl -fs -o /dev/null "http://localhost:${PORT}/"; then
  echo "something already answers on :${PORT} — stop it, or set UI_CHECK_PORT" >&2
  exit 1
fi

# Its own session, so the whole tree — npx, wrangler, workerd — stops together.
# An error the checks set off still reaches the error tracker, filed apart from
# production's own (ADR-130): the environment `ui-check`.
WRANGLER_SEND_METRICS=false setsid npx wrangler dev --local --config wrangler.production.jsonc --port "$PORT" \
  --var DASHBOARD_URL: --var APP_URL: --var COOKIE_DOMAIN: --var UWU_DESIGN_PREVIEW:1 --var SENTRY_ENVIRONMENT:ui-check \
  >"$LOG" 2>&1 &
SERVER=$!
trap 'kill -- -"$SERVER" 2>/dev/null || true' EXIT

answered=false
for _ in $(seq 1 "$TRIES"); do
  if curl -fs -o /dev/null "http://localhost:${PORT}/api/health"; then
    answered=true
    break
  fi
  if ! kill -0 "$SERVER" 2>/dev/null; then fail "wrangler dev stopped before the Worker answered"; fi
  sleep 2
done
# Checking a server that never answered would report every page as a finding of its own.
if [ "$answered" != true ]; then fail "the Worker did not answer /api/health in $((TRIES * 2)) seconds"; fi

UI_CHECK_URL="http://localhost:${PORT}" npm run ui:check
