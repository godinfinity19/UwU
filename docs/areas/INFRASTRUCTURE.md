# Infrastructure

What the product itself runs on, how a change reaches it, and how we learn that something broke. **Read this before you
touch the Worker, our own server, the middleware, a request that leaves the product, a deploy or a workflow on GitHub.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

Every other area assumes four things: a request arrives, a job runs each minute, a page hears that something changed,
and a failure is told once. This area keeps those promises. It has its own document because the product has two homes, a
Cloudflare Worker and a server of ours, and code that is right in one can be wrong in the other.

## Its borders

| Not here | There |
| --- | --- |
| A server sold to a customer | [Customer servers](CUSTOMER-SERVERS.md) |
| What the database holds, and its copies | [Accounts and data](DATA.md) |
| What a minute's job does | The area that owns the job |
| What one organization may spend on a model | [AI](AI.md) |

## Its rules

**Where things run**
- **Two settings decide the homes, and only the Switch workflow turns them:** `API_HOME` for the API and the dashboard,
  `DATABASE_PHASE` for the database (ADR-229, ADR-230). A document says "chosen by the setting", and leaves today's
  value to `REMASTER-PLAN/HANDOFF.md`.
- **Our server lets in only what the Worker signed** for that one method and address. In the other direction it may make
  a few bounded asks of the Worker, listed in `app/src/lib/edge/contract.ts`, and nothing else.
- **Our server's front bounds what it holds.** Pages and large bodies come in a few at a time, and a large body says
  its length or is refused (`app/origin/way-in.ts`).
- **What must survive our server stopping stays on the Worker:** the public pages, the live rooms, the minute.
- **A process keeps nothing another one needs.** Memory belongs to one isolate, so a count that must hold everywhere is
  kept in a room or in the database (ADR-205).

**Requests and failures**
- **A failure is placed first: who feels it?** Then one of the eleven protections answers it (ADR-140).
- **Every request that leaves has a time limit and an owner of its retries.** Layers of retry multiply, so count the
  ones below before adding one (ADR-193).
- **An address a person typed passes `app/src/lib/net/safe-url.ts`,** and a request that carries a key follows no
  redirect (ADR-044).
- **A large body is measured on the real runtime with a slow reader** before it ships (ADR-106). `next start` hides it.
- **A line of the minute serves everyone from a few places,** so a row that cannot move never holds one (ADR-140).
- **A page is told after every write that changes a status,** `publishLive` (ADR-091).
- **A failure a person feels is told to Sentry once,** by `reportServerTrouble` or `reportTrouble`, with no name, no
  words of theirs and no address of ours (ADR-203, ADR-169).

**Reaching production**
- **Production is reached by the Deploy workflow from `main`,** and by nothing typed by hand (ADR-059, ADR-101).
- **Every command that means production names `app/wrangler.production.jsonc`.** The default file is development's.
- **A pull request that changes code is scanned on GitHub before it is merged** (ADR-128).
- **A setting is read through `app/src/lib/env.ts`,** checked and typed.

## Where its code lives

| Path | What |
| --- | --- |
| `app/worker` | The Worker's entry: the live rooms, the minute, and who answers a request |
| `app/origin` | The same app on our own server: its front door, its places, its way out |
| `app/src/lib/origin`, `app/src/lib/edge` | The two directions between them: a signed passage in, the bounded asks back |
| `app/src/lib/live` | Rooms, tickets, and the minute's lanes |
| `app/src/lib/net` | Requests: limits, retries, lanes, addresses, headers |
| `app/src/lib/guardrails` | Rate limits and the organization's allowance |
| `app/src/lib/observability`, `app/src/lib/health` | What is told when something fails, and the health answer |
| `app/src/lib/env.ts`, `app/src/lib/served-by.ts`, `app/src/middleware.ts` | Settings, which home this is, and the way each host's requests go |
| `app/src/app/api/edge`, `app/src/app/api/health`, `app/src/app/api/internal`, `app/src/app/api/live`, `app/src/app/api/monitoring` | Their routes |
| `infra/api` | Our server's container, its releases and its settings |
| `infra/host` | What Docker itself is told on our server: how it ends its containers, how large a log may grow |
| `app/wrangler.jsonc`, `app/wrangler.production.jsonc`, `app/open-next.config.ts`, `app/next.config.mjs` | What each Worker is given, and how the app is built for it |
| `.github/workflows`, `.semgrep`, `app/scripts`, `scripts` | Deploy, Switch, the scans, and the gates before a push |

`app/src/lib/live`, `app/src/app/api/internal` and `app/scripts` are shared: each area names its own files in its own
table, and the longer path wins.

## Built, not running yet

`app/origin`, `app/src/lib/origin`, `app/src/lib/edge` and `infra/api`, until the Switch workflow has turned `API_HOME`.

## What it touches

- **Every area:** a new limit or header here is felt everywhere.
- **Its state today, with who waits for what:** `REMASTER-PLAN/HANDOFF.md`. Runbooks: `infra/api/README.md`,
  `infra/host/README.md`,
  `infra/database/README.md`, `docs/OWNER_TASKS.md`.
- **Traps:** search `ISSUES.md` §3 for `Cloudflare Workers`, `OpenNext`, `الـWorker`, `wrangler dev` and `Sentry`.

## How a change is proven

- `cd app && npx vitest run src/lib/{net,live,origin,edge,guardrails,observability,health} origin/`, then `npm run
  typecheck`, which reads the Worker's entry too.
- Scripts, workflows, Wrangler files, `infra/api` and `infra/host`: `npm run deploy:test` in `app/`.
- What leans on the runtime: `npm run cf:build`, then the bundle under `wrangler dev --local`.
- Before a push: `npm run source:check` and `npm run memory`.
- After a deploy: `/api/health` on both hosts says the commit you deployed.

**Skills:** `uwu-build-linux`, `microservices-patterns`, `distributed-tracing`, `github-actions-efficiency`.
