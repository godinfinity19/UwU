# PROTOTYPE — live statuses at 1000 customers (`PRD-20`, `ADR-091`)

**Throwaway, on the branch `proto/live-statuses` only — never merged into `main`.** It answered one
question: does a Durable Object room per organisation, with hibernating WebSockets, carry 1000
customers, and what would it cost? The answer and every number are on `main` in
`docs/research/live-statuses-load.md`; the decision is `ADR-091`.

| File | What it is |
|---|---|
| `src/index.ts`, `wrangler.jsonc` | The Worker and the `Room` class: hibernating sockets, a keepalive the runtime answers, an upgrade that spends a session check's CPU, `/publish`, `/check` |
| `load.mjs` | The load generator: `ORGS` organisations × `TABS` pages; phases connect → active → burst → idle → wake; writes a JSON result |
| `analyze.mjs` | Reads `wrangler tail --format json` and summarises CPU and wall time per kind of invocation |
| `model.mjs` | The cost model: Cloudflare's published prices × the measured costs × three assumed customer profiles |
| `results/` | The five runs (local small, local 1000, cloud 1000, cloud 500 from home and from AWS at once) and the tail summary. The raw tail is not kept: its request headers carry the owner's home address |

Run it again (Node 22+ for the global `WebSocket`):

```bash
npx wrangler deploy --config wrangler.jsonc --var PUBLISH_KEY:<random>
npx wrangler tail uwumat9-live-proto --format json > tail.jsonl &
BASE=https://uwumat9-live-proto.<account>.workers.dev KEY=<random> ORGS=1000 TABS=2 node load.mjs
node analyze.mjs tail.jsonl
CUSTOMERS=1000 node model.mjs
npx wrangler delete --config wrangler.jsonc   # it is a test Worker; do not leave it running
```
