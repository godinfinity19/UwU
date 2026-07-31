# Reels Factory · UwUMat9

An Arabic-first (RTL) content-automation workspace: one long video goes in, vertical
clips come out — cut, captioned, scheduled and published to YouTube, TikTok,
Instagram, Facebook and Snapchat from one place.

Two deployables live in this repository:

| | what | where it runs |
|---|---|---|
| `app/` | Next.js 14 dashboard **and** the public site | VPS, Docker behind Traefik → `dashboard.uwumat9.com` |
| `media-worker/` | ffmpeg / yt-dlp service (download, clip, upload) | same VPS, its own container |

Supporting: `n8n/` (the single unified workflow), `supabase/` (schema + RLS +
migrations), `scripts/` (deploy, seeding, the dead-class gate).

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

```powershell
pwsh scripts/deploy.ps1               # verifies, ships source, rebuilds on the VPS
pwsh scripts/deploy.ps1 -SkipWorkflow # dashboard only, leave n8n alone
```

Source only — `node_modules` and `.next` are rebuilt inside Docker and
`.env.local` never leaves the machine. The server keeps its own `/root/reels/.env`.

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

**Never commit a real secret.** `.gitignore` covers `.env*`, `*.pem`, `*.key`.
The history was audited before this repository was first pushed and contains none.

---

## Licence

Proprietary — all rights reserved. See [`LICENSE`](./LICENSE).
