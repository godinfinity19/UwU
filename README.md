# UwUMat9 · the automation control plane

An **engine-agnostic automation control plane** («طبقة التحكم في الأتمتة», ADR-079), in English and Arabic — English primary, Arabic complete (ADR-057). A business owner connects the automation engine they already run (**n8n** or **Make** today; **Zapier** and **Albato** when their adapters land) or takes a server through us, rented for them alone from our own hosting account, where we run the engine closed (managed) or they install it themselves and can revoke our access (self-managed) (ADR-080, ADR-081); we install a workflow from the catalogue — or build one with them — ask for exactly the permissions it needs, and show them a simple control panel while it runs.

> **Core architectural law:** the platform (`app/`) is **100% independent of `n8n`**. Engines are external targets behind one port (`lib/engines/port.ts`); heavy media tooling is an on-demand add-on on a customer's server, never part of the base stack.

> **Status (2026-10-23, ADR-061):** the code is the product (named the control plane by ADR-079). Built: the control plane on Cloudflare Workers + Supabase; the workspace tables (`engine_connections` · `workflow_installs` · `workflow_runs` · `managed_servers`, migration 0016); the `AutomationEnginePort` with two adapters, n8n and Make (ADR-065); the template catalogue (six entries, all **Soon**); a dashboard of engines, workflows, runs, servers, team, billing, settings. Not built, shown locked (ADR-058): Zapier/Albato adapters, any template builder, capability slots, server provisioning, billing. The clip factory this repository used to be lives on branch `archive/reels-factory` — `docs/LEGACY_REELS_FACTORY.md`. Customer zero, the owner's own channel, has had an engine server since 2026-10-25 (`INF-9` → `CL-90`): n8n on his AWS server, reached through a Cloudflare Tunnel until its name stopped resolving with the zone move of 2026-11-03 (`INF-13`); it is moving to a Contabo server bought on 2026-11-05, with no n8n on it yet. A Make account needs no server and is still untried on a live account (`W-22`, `OWNER_TASKS` د-١١).

| | what | where it runs |
|---|---|---|
| `app/` | Next.js 15.5 · React 19 — public site **and** dashboard | **Cloudflare Workers**: the Worker `uwumat9-app` on the company's account since 2026-11-03, ADR-095 (`uwumat9.com` & `dashboard.uwumat9.com`) |
| `supabase/` | schema + RLS + the `org_secrets` vault | Supabase project |

Supporting: `REMASTER-PLAN/UWUMAT3-BROKER-MASTER-PLAN.ar.md` (the master plan), `scripts/` (the gates and git hooks), `docs/` (PRD, overview, API, owner tasks).

---

## Running it locally

Requires **Node 22** (`.nvmrc`; wrangler 4.x refuses Node 20) and **npm** — not pnpm (ADR-008).

```bash
cd app
cp .env.example .env.local     # fill NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY / SERVICE_ROLE_KEY
npm install
npm run dev                    # http://localhost:3000
```

The app boots with a setup notice rather than crashing when Supabase is not
configured, so a fresh clone runs before you have credentials.

Database: apply `supabase/migrations/*.sql` in order (0016 is the workspace core — its migration calls them the broker tables).

---

## The five gates

Everything here must pass before a deploy. CI (`.github/workflows/ci.yml`) runs the
same five on every push and pull request.

```bash
cd app && npm test && npm run typecheck && npm run lint && npm run build
node scripts/check-dead-classes.mjs        # from the repo root, on the build above
```

**The fifth one is not optional and is easy to skip.** `app/tailwind.config.ts`
*replaces* Tailwind's `spacing`, `fontSize`, `colors`, `borderRadius` and
`letterSpacing` scales, so a class outside a replaced scale emits **zero CSS**
while `tsc`, `eslint` and `next build` all report success and the element renders
unstyled. `check-dead-classes.mjs` is the only thing that catches it. It reads the
last build and never makes one, and it refuses a build older than the sources it
would be checking (ADR-137), so build first.

---

## Deploying

`app/` deploys to Cloudflare Workers (ADR-054), **from `main`, through the `Deploy` workflow**
(ADR-059): GitHub → Actions → Deploy → Run workflow → type `deploy`. The run re-runs every gate
on the exact commit, builds with OpenNext and publishes the Worker `uwumat9-app`, then checks both
hosts answer. From a terminal: `gh workflow run deploy.yml --ref main -f confirm=deploy`.

It needs four repository secrets, set once (`docs/OWNER_TASKS.md` د-٦): `CLOUDFLARE_API_TOKEN`
(template "Edit Cloudflare Workers"), `CLOUDFLARE_ACCOUNT_ID`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`. The Worker lands on the account named by `account_id` in
`app/wrangler.production.jsonc` (the company's account, ADR-095), whatever `CLOUDFLARE_ACCOUNT_ID` says
(read in wrangler's code, not yet seen in a run). The token set on 2026-10-22 predates that move,
so a token scoped to that account replaces it first (`docs/OWNER_TASKS.md` د-٢٩), and no Deploy
runs before then (`ISSUES.md` `INF-14`).

Production is never deployed from a laptop (ADR-095): it would ship whatever is on that disk,
committed or not, and OpenNext bakes the local `.env*` files into the bundle (`ISSUES.md` `SEC-48`), so
`npm run cf:deploy` stops anywhere but a GitHub runner. Work that is not merged goes to the development
environment instead (ADR-101): `cd app && npm run cf:deploy:dev` publishes the checked-out commit to its
own Worker on workers.dev. `app/wrangler.jsonc` is that Worker; production's file is
`app/wrangler.production.jsonc`, and a wrangler command for production names it. Never deploy from the cloud sandbox: it cannot reach Google Fonts and its builds carry
mocked font files (`ISSUES.md` §3).

Secrets are Worker secrets (`wrangler secret put …`, which in `app/` sets the development Worker's unless
it says `--config wrangler.production.jsonc`); local ones live in `app/.dev.vars`, which
must never be committed. `scripts/deploy.ps1` and `/root/reels/.env` belong to the stopped VPS
and are kept only as history.

---

## Where the thinking is written down

This repository documents *why*, not only *what*. Read in this order:

| file | what it holds |
|---|---|
| **`CLAUDE.md`** | the engineering constitution — architecture rules, conventions, the binding design contract, security model. Start here. |
| **`ISSUES.md`** | the living register — what is broken now, the traps that recur, weak logic, and the mistakes already made; every session reads it before touching anything (`CLAUDE.md` §0) |
| **`DECISIONS.md`** | every architectural decision as an ADR, the newest at the bottom, each with the alternatives that were rejected and why |
| **`ROADMAP.md`** | current focus, done log, lessons learned, and an honest tech-debt list |
| **`CHANGELOG.md`** | what changed, under `[Unreleased]` |
| `docs/PRD.md` | the design-free product spec — what each page must do |
| `docs/MASTER_OVERVIEW.md` | the system map |
| `docs/api.md` | the HTTP surface (`docs/agent.md` retired with the content assistant, ADR-061) |

---

## Security, briefly

Only bootstrap credentials live in the environment (Supabase URL + keys,
`TOKEN_ENCRYPTION_KEY`). A customer's secrets are stored
AES-256-GCM encrypted and written by the server only: an engine's API key and webhook
secret in `engine_connections` (migration 0016), the clip era's platform tokens in the
`org_secrets` vault, which is service-role only, readable through exactly one module
(`app/src/lib/secrets/`), and without a caller since ADR-061 (`ISSUES.md` `W-18`).

The master key is rotatable: ciphertext names the key that sealed it
(`v2.<keyId>.…`); its button is on the platform administrators' page `/platform` (ADR-087),
and the four-step runbook is in `docs/OWNER_TASKS.md` د-١٤ (ADR-044).

**Never commit a real secret.** Two gates enforce that, and they are deliberately
different from each other:

| gate | scans | can be skipped? |
|---|---|---|
| `scripts/hooks/pre-commit` | the **index** — the change you are about to commit | yes, with `--no-verify`, or by never running `npm run setup` |
| `.github/workflows/ci.yml` → `secrets` | the **pushed history**, full depth | no |

Neither is sufficient alone. A history scan cannot see the secret you are adding
right now; a hook cannot bind a clone that never installed it. Install the hook
once per clone with `npm run setup`, which sets `core.hooksPath` — hooks are not
version-controlled, which is why "we have a pre-commit hook" is so often untrue.

The hook **fails closed** when gitleaks is missing. A gate that passes the commit
when its scanner is absent reports safety it never checked.

`.gitignore` covers `.env*` (with the `.env*.example` templates negated), `.dev.vars`
(Cloudflare's local secrets), plus private keys and certificates by extension. `.gitleaksignore` holds **fingerprints only** —
`commit:file:rule:line`. A bare path there would blind the pre-commit hook for
every future commit; a fingerprint cannot, because staged content hashes
differently.

> **Correction, 2026-08-05.** This section previously claimed `.gitignore`
> covered `.env*` and that "the history was audited … and contains none". Neither
> was accurate. The ignore list actually named `.env`, `.env.local` and
> `.env.*.local` only, so `.env.production` and a stray `.env.local.bak` were
> committable in silence. And no tool-assisted history scan had been run — the
> first one, on 2026-08-05, returned a single hit in
> `docs/DEPLOY_DASHBOARD_STEPS.md`, read by hand and confirmed to be a
> placeholder, now suppressed by fingerprint. **Separately, several real
> credentials were exposed outside git** — in chat during setup — and are pending
> rotation. The register is `docs/OWNER_TASKS.md` § د-١.

---

## Reporting a vulnerability

Report it **privately**, through a
[GitHub security advisory](https://github.com/godinfinity19/UwU/security/advisories/new).
Please do not open a public issue: an issue is a disclosure, and it tells
everyone how to exploit the problem before anyone can fix it.

What helps: what you can reach, what an attacker gets from it, and the smallest
sequence that demonstrates it. Do not include a live credential in the report —
describe it and redact to its first four characters.

Expect an acknowledgement within a few days. This is a small proprietary project
with a single maintainer; there is no bounty and no formal SLA, and saying so is
more useful than publishing a schedule that would not be met.

**In scope:** `dashboard.uwumat9.com`, `uwumat9.com`, this repository.
**Out of scope:** anything requiring access to the owner's machine, denial of
service, and reports generated by a scanner with no demonstrated impact.

> There is deliberately no `SECURITY.md`. This heading is the disclosure policy,
> and one place that is read beats a second file that duplicates it and drifts.

---

## Licence

Proprietary — all rights reserved. See [`LICENSE`](./LICENSE).
