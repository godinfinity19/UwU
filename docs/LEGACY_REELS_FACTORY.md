# The Reels Factory — where it went, and how to read it

> On 2026-10-23 (ADR-061) the owner decided the product is the automation broker and
> that the clip factory — the thing this repository was until then — leaves the code
> but is kept as a reference. This note is the map.

## Where it lives

- **Branch `archive/reels-factory`**, head `c4dd9aa` (2026-10-23 01:58 +03:00), on `origin`.
  The whole tree at that commit builds and type-checks; nothing was pruned before archiving.
  A tag of the same name could not be pushed through the maintenance proxy — OWNER_TASKS د-٩.
- To look: `git fetch origin archive/reels-factory && git switch -c look archive/reels-factory`
  (or browse it on GitHub). Never merge it back wholesale; cherry-pick a file if a piece is needed.

## What it contained (paths as they were on that branch)

| Area | Paths |
|---|---|
| The content studio UI | `app/src/app/(dashboard)/{pipeline,studio,content,calendar,analytics,ideas,opportunities,goals,tools,profile,assistant}`, `components/{overview,clips,publish,charts,media}`, `components/ui/{Calendar,VerticalPreview,SourceMap,GuardRefusal,Capability,charts}` |
| The data spine and rules | `lib/studio/{load,derive,map,headlines,opportunities,provider}.ts`, `lib/types.ts`, `lib/data/{clips,posts,sources}.ts`, `lib/_demo/` (the landing's mock), `lib/capability.ts`, `lib/plans/` |
| Publishing | `lib/publishing/*` (TikTok options + target judgement, cron tick auth, reconciler), `api/cron/publish-due`, `lib/guardrails/policy.ts` (the publish guard) |
| Platform OAuth | `lib/oauth/*` (TikTok PKCE, YouTube offline, Meta long-lived + page tokens, Snapchat), `api/connections/*`, `auth/[platform]/callback`, `auth/done`, `components/platforms/*`, `lib/platforms/*` (insights, best time) |
| The n8n clip pipeline | `n8n/workflows/{build-unified,build-workflow,build-publish,…}.mjs`, `envelope.mjs` (+ tests), `getn8n.mjs` |
| The media worker | `media-worker/` (yt-dlp + ffmpeg + bgutil, encode mutex, Snapchat upload, TikTok Direct Post) |
| The old static site and VPS tooling | `uwumat9-site/`, `docker-compose.yml`, `docker-compose.dev.yml`, `scripts/{deploy.ps1,dev-*.ps1,dev.sh,remote-deploy.sh,getkey.mjs,seed-tiktok-secrets*.mjs}` |
| Docs | `docs/PRD.md` (the clip-factory PRD), `docs/MASTER_OVERVIEW.md`, `docs/api.md`, `docs/agent.md`, the `lib/messages.ts` of ~2,000 keys |

## What stayed on `main` on purpose

- The **database tables** of that era (`ideas`, `clips`, `posts`, `sources`, `platform_accounts`, `settings`, … and `n8n_connections`) — dormant and untyped; dropping them is OWNER_TASKS د-٨, after a backup.
- The **lessons**: every ISSUES §3 trap and every CLAUDE.md "Harvested notes" bullet about tokens in execution data, cookie scope across hosts, SSRF on user URLs, tenant filters on the service-role client. They were learned on that code and apply to every engine server we touch next.
- `lib/secrets` (the vault), `lib/storage` (R2), `lib/crypto` — infrastructure the broker reuses.
  (2026-11-06: `lib/storage` left `main` later that day, in `86a9bdc`; the vault and `lib/crypto` are
  still here.)

## Why a branch and not a folder

Un-type-checked source in a `legacy/` folder rots silently and turns up in every search; a branch keeps the code buildable at the exact commit it last worked, with its own tests, docs and history intact.
