# The editor's Google models, two credits, and Sentry's capture (read 2026-12-11)

> The owner's questions of 2026-12-11. Google's lines come from `aistudio.google.com/docs/models.md` and
> `pricing.md`, read as text that night; BugMojo's from bugmojo.com, its `llms.txt` and pricing page; Ametnes's from
> ametnes.com (home, startups, pricing, hosted cloud). Prices change: read the page again before relying on one.

## 1. Which Google models the product uses, by role

The names live in one file, `app/src/lib/editor/gemini/models.ts` (ADR-150, ADR-137). Every call runs on the
platform's key `EDITOR_GEMINI_KEY` (a Worker secret, listed among production's 15 on 2026-12-11).

| Role | Model, in the order tried | Family | Price a million tokens (in / out) | Used for |
|---|---|---|---|---|
| write | `gemini-4-hydrogen`, then `gemini-3.5-flash-lite` | Gemini 4 / Gemini 3 | $1.50 / $7.50; $0.30 / $2.50 | a clip's words, its hook line, the thumbnail's idea (ADR-161), thinking `medium` |
| review | `gemini-3.5-flash-lite`, then `gemini-4-hydrogen` | Gemini 3 / Gemini 4 | as above | the second reader, the moment of a cover, the likeness check, thinking `low` |
| paint | `gemini-nano-banana-2.1` at 1K | Nano Banana (Gemini image) | $0.0336 a picture at 1K | the cinematic cover (ADR-151), the thumbnail's scene (ADR-161) |

The media service runs no Google model: it uses YuNet for faces (OpenCV's model zoo, ONNX) and deep-filter for
the voice. The n8n workflows call no model.

**Alternatives on Google's page that night:**
- Gemini 4: Carbon $4 / $20 (no free tier), Neon $3 / $15 (no free tier), Hydrogen $1.50 / $7.50; Argon is
  deprecated and routes to Carbon from 2026-12-15.
- Gemini 3: 3.8 Flash and 3.6 Flash $0.75 / $3.75 until 2026-12-31, then $1.50 / $7.50; 3.5 Flash-Lite
  $0.30 / $2.50; 3.1 Flash-Lite $0.25 ($0.50 for audio) / $1.50.
- Gemini Decision 1 (`gemini-decision-1`): $0.10 input and no output tokens, through the Decisions API, for yes or
  no, a choice or a score. It could answer the second reader's booleans for a fraction of the price, if its answers
  hold up against ours.
- Images: Nano Banana 3 (`gemini-nano-banana-3`, December 2026) costs what 2.1 costs ($0.0336 at 1K, $0.0504 at
  2K, $0.113 at 4K, $0.3402 at 8K) and adds transparency, layers, segmentation and layered SVG with live text; Nano
  Banana Pro (`gemini-3-pro-image`) $0.134 at 1K or 2K, $0.24 at 4K, with up to three style references; Nano
  Banana 2 Lite $0.0336, "not optimized for multiple reference inputs".

## 2. BugMojo (the owner has credit there)

An AI-native bug tracker (Softech Infra; MIT SDKs on GitHub `viveksinra/bugmojo-sdk`): session replay (rrweb),
console and network logs, screenshots and an optional tab video, a Chrome and Edge extension, a React SDK, a hosted
MCP server (`https://www.bugmojo.com/api/mcp`, OAuth) whose `get_repro_pack` hands back an executable Playwright
spec, a verified-fix loop in CI, test plans and a Playwright reporter. Free: 5 seats, 5 agents, MCP, 30 days of
replay. Pro $12 a user a month; Team $15 (at least 2): auto-dispatch, the verified-fix loop, a year's retention. No
self-hosting; it redacts personal data in the browser.

**Where it helps us:** inside the team, never in the customer's product. The owner reports a bug from his Chrome with
the extension; the MCP hands a session the repro and a Playwright spec; the fix is tested against it. In the product
it would record customers' sessions, which ADR-130 refuses (no replay) and the privacy policy would have to name.

## 3. Ametnes ($5,000 of credit)

A control plane for more than 200 open-source services, run in our own infrastructure or on "Ametnes-Hosted Cloud".
The startup program grants up to $5,000 of ACU credit for up to 12 months, subject to approval. Premium is $0.0053
an ACU-hour, one ACU being 1 vCPU, 1 GB of memory and 1 TB of egress with storage included: $5,000 is about 943,000
ACU-hours, some 107 ACUs running for a year. Examples on the page: PostgreSQL Starter $8.47 a month, Langfuse Starter
$24.18 a month; the startups page lists GPU and CPU inference, gateways, vector databases and RAG.

**Not confirmed on their pages:** whether n8n is in the catalogue (the public catalogue shows Airflow, PostgreSQL,
Qdrant, Redis, Grafana), whether the credit covers Ametnes-hosted compute and GPUs, and the price of a GPU ACU. Ask
them before planning on it. **Where it could help:** a customer's managed engine in place of a server bought month by
month, open models for the writer's second reader on their GPUs, Langfuse to see every model call. Each is a
decision of the owner's, and none changes ADR-150 (one platform key, never a customer's bill).

## 4. Sentry captures errors (checked live on both sides)

ADR-130: the project `uwumat9-app` (organization `uwu-technologies-llc-5p`, region US); the browser SDK 11.12.0
posts through `/api/monitoring`; the Worker's fetch, scheduled and queue handlers are wrapped in `withSentry`.

- **Browser:** on `https://dashboard.uwumat9.com/login`, an error thrown from a timer reached Sentry through the
  tunnel (200), as an event in production, release `2f48c4e`, grouped into `UWUMAT9-APP-1`, at 23:22:40 UTC on
  2026-12-10.
- **Server:** an RSC request to `/login` with a malformed `Next-Router-State-Tree` header answered 500, and Sentry
  received "The router state header was sent but could not be parsed" in production, transaction
  `GET /(auth)/login/page`, as a new issue `UWUMAT9-APP-5`, at 23:23:54 UTC.
- **Found:** server events carry no release (`release: null`) while browser events carry the commit; the Worker's
  options can name it. Errors our code handles and writes with `console.warn` or `console.error` (a platform's
  refusal) never reach Sentry, by design: they stay in Cloudflare's logs for seven days.
