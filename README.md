# UwUMat9 · Engine-Agnostic Automation Broker OS (UWUMAT3)

An **Engine-Agnostic Automation Broker & Control Plane**, in English and Arabic — English primary, Arabic complete (ADR-057): business owners (retail, supermarkets, e-commerce, agencies, content creators) subscribe, get a server we resell, install and run for them — theirs, administered by us (ADR-056) — or connect their existing automation account (**n8n**, **Zapier**, **Albato**, **Make**), link their preferred cloud/business providers (**Google Cloud**, **Microsoft Azure/365**, **AWS**, **Meta**, **TikTok**, **Notion**, **ERP/POS**) in one click, and run ready-made or AI-built (RAG) workflows 24/7 through a tailored human interface — without ever touching complex node editors.

> **Core Architectural Law:** Our core platform (`app/`) is **100% independent of `n8n`**. `n8n`, `Zapier`, `Albato`, and `Make` are external target engines controlled via official API adapters. Heavy media binaries (`ffmpeg`, `Chromium`, `media-worker`) are on-demand workflow add-ons installed only on customer servers running the **Reels Factory** media template.

> **Status (2026-10-22):** the two paragraphs above are the direction (ADR-054). Built today: the
> control plane on Cloudflare Workers + Supabase and **one** engine adapter (`n8n`). Zapier/Albato/Make
> adapters, the templates catalog, provisioning and the RAG builder are not built; ADR-058 says they are
> shown locked with a "Soon" badge, which the landing page does not do yet (`ISSUES.md` `PRD-8`).
> **No `n8n` host runs anywhere** (the Hostinger VPS stopped; the Oracle testbed was abandoned,
> ADR-055), so clip jobs, publishing and scheduled posts are offline (`INF-9`). ADR-056 settles where
> it will run — a server per customer — but no provider is chosen and no server exists yet.

| | what | where it runs |
|---|---|---|
| `app/` | Next.js 14 Control Plane, Broker Dashboard **and** public site | **Cloudflare Workers** (`uwumat9.com` & `dashboard.uwumat9.com`) |
| `media-worker/` | On-demand workflow add-on (`ffmpeg` / `yt-dlp` / uploaders) for the Reels Factory template | **Nowhere today** — it ran on the Hostinger VPS, which stopped around 2026-10-16 |

Supporting: `REMASTER-PLAN/UWUMAT3-BROKER-MASTER-PLAN.ar.md` (the Broker master plan), `n8n/` (Reels Factory template builder), `supabase/` (schema + RLS + `org_secrets` vault; the RAG is planned, not built), `scripts/` (seeding, the dead-class gate, and VPS-era deploy scripts).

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

Database: apply `supabase/migrations/*.sql` in order, then `supabase/seed.sql`.

---

## The four gates

Everything here must pass before a deploy. CI (`.github/workflows/ci.yml`) runs the
same four on every push and pull request.

```bash
cd app && npm run typecheck && npm run lint && npm run build
node scripts/check-dead-classes.mjs        # from the repo root
```

**The fourth one is not optional and is easy to skip.** `app/tailwind.config.ts`
*replaces* Tailwind's `spacing`, `fontSize`, `colors`, `borderRadius` and
`letterSpacing` scales, so a class outside a replaced scale emits **zero CSS**
while `tsc`, `eslint` and `next build` all report success and the element renders
unstyled. `check-dead-classes.mjs` is the only thing that catches it.

---

## Deploying

`app/` deploys to Cloudflare Workers (ADR-054), **from `main`, through the `Deploy` workflow**
(ADR-059): GitHub → Actions → Deploy → Run workflow → type `deploy`. The run re-runs every gate
on the exact commit, builds with OpenNext and publishes the Worker `uwumat9-app`, then checks both
hosts answer. From a terminal: `gh workflow run deploy.yml --ref main -f confirm=deploy`.

It needs four repository secrets, set once (`docs/OWNER_TASKS.md` د-٦): `CLOUDFLARE_API_TOKEN`
(template "Edit Cloudflare Workers"), `CLOUDFLARE_ACCOUNT_ID`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`.

A deploy from a laptop still works — `cd app && npm run cf:build && npm run cf:deploy` with a
`wrangler login` — but it ships whatever is on that disk, committed or not, so it is the fallback,
not the path. Never deploy from the cloud sandbox: it cannot reach Google Fonts and its builds carry
mocked font files (`ISSUES.md` §3).

Secrets are Worker secrets (`wrangler secret put …`); local ones live in `app/.dev.vars`, which
must never be committed. `scripts/deploy.ps1` and `/root/reels/.env` belong to the stopped VPS
and are kept only as history.

---

## Where the thinking is written down

This repository documents *why*, not only *what*. Read in this order:

| file | what it holds |
|---|---|
| **`CLAUDE.md`** | the engineering constitution — architecture rules, conventions, the binding design contract, security model. Start here. |
| **`DECISIONS.md`** | every architectural decision as an ADR, newest first, each with the alternatives that were rejected and why |
| **`ROADMAP.md`** | current focus, done log, lessons learned, and an honest tech-debt list |
| **`CHANGELOG.md`** | what changed, under `[Unreleased]` |
| `docs/PRD.md` | the design-free product spec — what each page must do |
| `docs/MASTER_OVERVIEW.md` | the system map |
| `docs/api.md` · `docs/agent.md` | HTTP surface · the AI agent's tools and guardrails |

---

## Security, briefly

Only bootstrap credentials live in the environment (Supabase URL + keys,
`TOKEN_ENCRYPTION_KEY`). Every other secret — platform tokens, API keys — lives
AES-256-GCM encrypted in the `org_secrets` vault, which is service-role only and
readable through exactly one module (`app/src/lib/secrets/`).

The master key is rotatable: ciphertext names the key that sealed it
(`v2.<keyId>.…`), and Settings carries the four-step runbook (ADR-044).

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
