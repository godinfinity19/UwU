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

## 2026-12-13, evening: Make runs the workflow (the owner's correction)

> **Withdrawn the same night (ISSUES `ME-221`, `PRD-56`).** The shape below copies today's thin n8n workflow: four
> routes around a media service that runs every stage itself. The owner's standing order is the opposite (ADR-115,
> 2026-11-16): the template is one deep workflow inside the engine, every stage of a run a node. The facts about Make
> in the table stay true; the scenario is designed again after n8n's one workflow is built, with the same stages,
> each a call to the media service whose end calls the scenario back, so no execution passes Make's 40 minutes.

The owner rejected "Make only sends the start": the workflow must run inside Make the way it runs inside n8n,
with only the differences Make's environment forces. That is right, and it is what n8n does too: n8n never cuts a
video either. It orchestrates (receive, start the media service, answer, wait for the end, decide, answer the run
and its clips) and the heavy work is the media service, an add-on on the customer's server (CLAUDE.md §0.1). Make
can orchestrate every one of those steps. Read in Make's own pages the same evening, all **re-read**:

| Fact | Source |
|---|---|
| A "Webhook response" sets a status, custom headers and a body of "text, HTML, XML, JSON"; a 3xx with `Location` is a documented use. No binary body is described | apps.make.com/gateway (Make connector, `app_documentation_get gateway`) |
| "By default, Make processes webhooks in parallel"; "Process data in order" makes one wait for the last | help.make.com/scenario-settings (updated 09 Dec 2026) |
| "If a scenario starts with an instant trigger, [errors before deactivation] is ignored and the scenario is deactivated immediately once the first error has occurred" | same page |
| "Keep data confidential": Make keeps no payload of a run in its execution logs | same page |
| HTTP module v4: HTTPS only (self-signed certificates refused), timeout 1 to 300 seconds, credentials in a keychain, mutual TLS available | apps.make.com/http (Make connector) |
| The Make API creates keychain keys (`POST /keys`, "Create a key") | developers.make.com/api-documentation/api-reference/keys |
| Teams: $29 a month for 10,000 credits ($2.90 per 1,000); data transfer 5 GB per 10,000 monthly credits; webhook queue 667 per 10,000 credits; execution logs kept 30 days | make.com/pricing |
| Running a scenario through the API: "A scenario cannot run twice concurrently" | the Make connector's `scenarios_run` description |

### The shape this gives

- **One scenario for the template** (the owner's rule for n8n, `ME-116`, kept for Make): one custom webhook and a
  router with four routes, the n8n template's three webhooks and its wait.
  - `start` (from the dashboard): ask the media service to start the run, giving it this scenario's own webhook
    address to call at the end and a one-time token kept in a Make data store; answer 202 with the run's id.
  - `ended` (from the media service): check the token against the data store, record the outcome, answer 200.
    This is n8n's `Wait for the run to end`, as a second entry into the same scenario, because one Make run lasts
    40 minutes at most and a video takes up to an hour (`INF-38`).
  - `run` (from the dashboard): read the run from the media service, answer its JSON.
  - `clip` (from the dashboard): ask the media service for a one-minute link to that file and answer 307 with it.
- **A failed video is not a failed scenario.** An error deactivates a webhook scenario at once, so every module that
  can fail carries an error handler that answers instead, and a failed run is recorded, never thrown (n8n's
  `Fail the run` has no Make twin).
- **Bytes never pass through Make.** A body is text, the answer must come within 180 seconds, and each byte counts
  against 5 GB a month on 10,000 credits: one clip of about 100 MB fetched in and sent out is 200 MB, about 25 clips
  a month. Make authorizes each clip (the `clip` route) and the bytes go from the customer's server to the
  dashboard, which follows the link only to that server's own media address.
- **Progress does not cost credits.** Each Make route spends a few credits, so the dashboard does not poll a run
  through Make: the media service's signed events (`reporting.py`) carry progress, and Make is asked at the start,
  at the end and per clip. (`UWU_REPORT_URL` is empty on both stacks today: read on the server 2026-12-13.)
- **The media service gets a door Make can reach.** Make runs in Make's cloud and n8n beside the service on a
  private network: the door goes through the server's Cloudflare tunnel, at a hostname of its own, behind Cloudflare
  Access with a service token Make sends, on a listener of its own that requires Access's signed assertion, so the
  private door n8n uses keeps its key and nothing else changes for n8n.
- **Because no clip passes through Make, Make Core ($9) is enough** for a customer: the 40 minutes, the file size
  and the data transfer are never reached. The Free plan still cannot be connected (no API).

### What it costs to build (each slice reviewed before the next)

1. Media service 0.10.0: the public listener (Access assertion), the `ended` call to a Make webhook (today it
   resumes only n8n's `/webhook-waiting/` path at `UWU_ENGINE_URL`, `engine.py`), and one-minute signed file links.
   A third media stack on customer zero's server for Make (the reviewer's pattern, `ADR-162`).
2. The Make blueprint, checked with Make's own validators (the connector's `validate_blueprint_schema`,
   `validate_module_configuration`, `validate_hook_configuration`, `validate_scheduling_schema`) and run by hand
   in the owner's Make account first.
3. The dashboard: `W-175`; "Set up" on Make (webhook, keys, data store, scenario, switched on); one door port with
   an n8n and a Make adapter behind `openDoor`, `checkClipsReady` and `lib/publishing/run-door.ts`; run ids per
   engine; tests.
4. An ADR amending `ADR-105`, the records, the UI gate, a deploy at the owner's word, and a live run.

Two credentials keep the authority with the engine: the Access service token opens the door (network), and the
media key, which only Make holds, mints a clip's one-minute link (authority). The dashboard keeps the same service
token, sealed per connection, to follow a link through Access, and never holds the media key, so it can fetch only
what Make handed it.

Open before slice 1: who writes the Access service token into Make (the owner pastes it once into "Set up", and
the dashboard writes it into the keychain by API; the control plane can create one per server later), and whether
the owner's Make work stays out of the reviewer's workspace while Google reviews it (Make is connected there since
2026-12-13 18:23 UTC, read from production).
