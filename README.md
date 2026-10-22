# UwUMat9 · Engine-Agnostic Automation Broker OS (UWUMAT3)

An **Engine-Agnostic Automation Broker & Control Plane**, Arabic-first by charter (the code currently defaults to English — `ISSUES.md` `PRD-9`): business owners (retail, supermarkets, e-commerce, agencies, content creators) subscribe, get an auto-provisioned server or connect their existing automation account (**n8n**, **Zapier**, **Albato**, **Make**), link their preferred cloud/business providers (**Google Cloud**, **Microsoft Azure/365**, **AWS**, **Meta**, **TikTok**, **Notion**, **ERP/POS**) in one click, and run ready-made or AI-built (RAG) workflows 24/7 through a tailored human interface — without ever touching complex node editors.

> **Core Architectural Law:** Our core platform (`app/`) is **100% independent of `n8n`**. `n8n`, `Zapier`, `Albato`, and `Make` are external target engines controlled via official API adapters. Heavy media binaries (`ffmpeg`, `Chromium`, `media-worker`) are on-demand workflow add-ons installed only on customer servers running the **Reels Factory** media template.

> **Status (2026-10-22):** the two paragraphs above are the direction (ADR-054). Built today: the
> control plane on Cloudflare Workers + Supabase and **one** engine adapter (`n8n`). Zapier/Albato/Make
> adapters, the templates catalog, provisioning and the RAG builder are not built (`ISSUES.md` `PRD-8`).
> **No `n8n` host runs anywhere** (the Hostinger VPS stopped; the Oracle testbed was abandoned,
> ADR-055), so clip jobs, publishing and scheduled posts are offline (`INF-9`).

| | what | where it runs |
|---|---|---|
| `app/` | Next.js 14 Control Plane, Broker Dashboard **and** public site | **Cloudflare Workers** (`uwumat9.com` & `dashboard.uwumat9.com`) |
| `media-worker/` | On-demand workflow add-on (`ffmpeg` / `yt-dlp` / uploaders) for the Reels Factory template | **Nowhere today** — it ran on the Hostinger VPS, which stopped around 2026-10-16 |

Supporting: `REMASTER-PLAN/UWUMAT3-BROKER-MASTER-PLAN.ar.md` (the Broker master plan), `n8n/` (Reels Factory template builder), `supabase/` (schema + RLS + `org_secrets` vault; the RAG is planned, not built), `scripts/` (seeding, the dead-class gate, and VPS-era deploy scripts).

---

## Running it locally

Requires **Node 20** (`.nvmrc`) and **npm** — not pnpm (ADR-008).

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

`app/` deploys to Cloudflare Workers (ADR-054). Run the four gates first, and **commit before you
deploy** — a deploy ships your working tree, committed or not.

```bash
cd app
npm run cf:build     # OpenNext build for Workers
npm run cf:deploy    # publishes the Worker `uwumat9-app` (routes and vars in wrangler.jsonc)
```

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

**Never commit a real secret.** `.gitignore` covers `.env`, `.env.local`, `.env.*.local`, `*.pem`,
`*.key` and `.dev.vars` — not every `.env*` name. The claim that the history "was audited and
contains none" was withdrawn on `phase0-security`, where a real scan found one result; the secret
gates built there are not on `main` yet (`ISSUES.md` `SEC-33`, `INF-10`).

---

## Licence

Proprietary — all rights reserved. See [`LICENSE`](./LICENSE).
