# Long to Shorts on Make: what Make allows, and the shape it forces

Read 2026-12-13 for the owner's request to install the Long to Shorts workflow on a customer's Make account
from the Workflows page, the way it installs on n8n today. One research agent read Make's pages and GitHub;
the facts marked **re-read** were opened again in the app's browser before this note was written, and the
rest are the agent's word until someone opens them (`claims-are-not-confirmations`).

## The three facts that decide the design

| Fact | Source | Status |
|---|---|---|
| A webhook's body is at most 5 MB (5,242,880 bytes) "regardless of" the plan | https://apps.make.com/gateway | **re-read** |
| Make waits 180 seconds for a scenario's "Webhook response"; after that it answers `200 Accepted` | https://apps.make.com/gateway | **re-read** |
| The Free plan has no access to the Make API ("Not included"); Core 60 calls a minute, Pro 120, Teams 240, Enterprise 1,000 | https://www.make.com/en/pricing | **re-read** |
| Largest file a scenario handles: Free 5 MB, Core 100 MB, Pro 250 MB, Teams 500 MB, Enterprise 1,000 MB | https://www.make.com/en/pricing | **re-read** |
| Longest single run: Free 5 minutes, every paid plan 40 minutes | https://www.make.com/en/pricing | **re-read** |

So a clip (tens of megabytes, at most `MAX_CLIP_BYTES` = 200 MB) can never pass through Make, a run (minutes
to hours on the media service) can never be held by one Make execution the way n8n's `Wait` node holds it, and a
customer on Make's Free plan cannot be connected at all, since everything we do with Make goes through its API.

## What that leaves Make to do

Make can only **send the start**: a custom webhook receives the dashboard's request, an HTTP module asks the
media service on the customer's server to start the run, and the webhook answers with the run's id inside the
180 seconds. Everything else already avoids the engine or must:

- **Progress** already reaches the control plane without the engine: the media service posts each run's events,
  signed, to `/api/hooks/runs/<connection>` (`addons/media/uwu_media/reporting.py`, `lib/live/run-ingest.ts`).
- **Where a run is, and its files**, would come straight from the media service: today they go through n8n's
  second workflow (`Content repost: runs and clips`), which reads the run folder on the same server. Make cannot
  read that folder, so the media service would need a door of its own reachable from outside, through the
  server's tunnel, that takes the run-key token (`token.py` already signs it; it would also have to verify it).

This is the pattern the community uses for media work behind no-code tools (agent's word):
`stephengpope/no-code-architects-toolkit` (about 2.4k stars, GPL-2.0: an `x-api-key` header, a job queue, a
`webhook_url` for work over a minute, results kept in storage and handed out as addresses) and
`rendiffdev/ffmpeg-api` (47 stars, MIT: jobs, polling, webhooks with retries). Only addresses pass through the
tool, never the bytes.

## Installing by API (agent's word unless marked)

- Create: `POST /scenarios` with `blueprint` and `scheduling` sent as strings, `teamId`, and `?confirmed=true`
  when the blueprint uses an app new to the organization (without it Make refuses). Scope `scenarios:write`.
  Switch on with `POST /scenarios/{id}/start`, off with `/stop`, remove with `DELETE /scenarios/{id}`.
  https://developers.make.com/api-documentation/api-reference/scenarios
- Webhook: `POST /hooks` (`name`, `teamId`, `typeName`, `method`, `headers`, `stringify`), scope `hooks:write`;
  `gateway-webhook` is one of the two native hook types. How a blueprint's trigger names the hook is not on any
  official page: export a real blueprint from a Make account before building it.
  https://developers.make.com/api-documentation/api-reference/hooks
- "Immediately" scheduling exists only for instant triggers (https://help.make.com/schedule-a-scenario); its JSON
  literal is not written on an official page.
- A webhook can be limited to IP addresses and to an API key sent as `x-make-apikey` (**re-read**,
  https://apps.make.com/gateway). Make's outbound addresses per zone (us2: 44.209.150.16, 44.210.162.163,
  35.170.163.230) are on https://help.make.com/allow-connections-to-and-from-make-ip-addresses; they are shared by
  every Make user of the zone, so they narrow a door and never replace a token.
- Make's HTTP module advises against keys in headers and offers a keychain (`POST /keys`, `apikeyauth`, scope
  `keys:write`), https://apps.make.com/http. A header in a blueprint stays visible in the scenario and its
  execution history; the n8n design sends a one-minute token for the same reason (`token.py`).
- Make's terms point to its Master Services Agreement, whose PDF could not be read as text; nothing found for or
  against a platform creating scenarios through a customer's token. Make's route for builders is its Solution
  Partner Program (https://www.make.com/en/partners).

## What our Make adapter does today that would block an install (`lib/make/adapter.ts`)

- `installWorkflow` refuses when the token sees more than one team (`choosing a Make team`). The owner's own Make
  account (zone us2, one organization) holds two: a private space and "My Team" (read with the Make connector,
  2026-12-13), so it would be refused.
- It does not send `?confirmed=true`.
- Its default schedule, `{ type: 'indefinitely', interval: 900 }`, is not taken from Make's pages.
- It was built from Make's reference and SDK, never against a live account (`W-22`).

These are kept as `W-175` in `ISSUES.md`.
