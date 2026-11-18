# MASTER OVERVIEW — the code, as it is

> Written from the tree on 2026-10-23, after ADR-061. The previous overview (the
> clip factory, ~1,100 lines) is on branch `archive/reels-factory` at this path.
> When behaviour or structure changes, this file changes in the same commit.

## 1. Shape

```
app/                       Next.js 15.5 (App Router) · React 19 · TS strict · Tailwind · Supabase (ADR-064)
  src/app/                 routes
    page.tsx + _site/      the public site (uwumat9.com) — ADR-063, ADR-084: content.ts (site-only copy,
                           both voices behind one type) · faq.ts · sections/* (one component per
                           section; the landing composes nine of them as blocks, the pages reuse
                           them) · Section (`block` = a landing block; `SPACE` · `CARD_PAD` · `PAD`:
                           the site's spacing roles, ADR-090) · PageIntro (every page's
                           head) · SiteNav (thick once scrolled, `.over-words`, ADR-083) · SectionRail ·
                           MoreLink · IconTile · ExampleWorkspace · eco/ (the hero: the factory's
                           still, and its transparent loop on a capable desktop — ADR-086) ·
                           SiteFooter · SitePageShell · metadata.ts (every page's title/description,
                           canonical, cards — ADR-078) · jsonld.ts + JsonLdScript.tsx (structured data
                           from the copy) · llms.ts
    robots.ts · sitemap.ts · llms.txt/   what crawlers read — per host, from the page list (ADR-078)
    (auth)/                login · signup · forgot — Server Actions, Supabase Auth
    (dashboard)/           the workspace (dashboard.uwumat9.com), one layout = one read
      overview engines workflows runs servers team billing settings account help · platform (operators only, ADR-087)
                           the pages follow the owner's Miro board (ADR-113, ADR-114): runs/ is Processing
                           (counts, filters, rows with a stage over one thin track); workflows/ is the list of
                           workflows, one row each; workflows/long-to-shorts/ is that workflow's own page (a
                           band, four tabs, the setup window in five steps, the started state, History with a
                           window per video; workflows/clips/ redirects to it), its rules in setup-model.ts;
                           it wears six platforms in turn (src/lib/platforms/brand.ts, src/components/platforms/,
                           ADR-116), its pictures Blender renders from app/scripts/lts-art/ with the logo laid
                           on a plate the render measured (lts-art.json);
                           publishing/ is the platforms grid with a manage window per connected platform;
                           the first-open tour of a workflow's page is one component, src/components/tour/
    api/clips/[run]/[name] a clip, its still or its small copy, streamed from the run's engine (ADR-105)
    api/clips/[run]/picture  the picture of the run's video, read by the control plane (ADR-114)
    api/health             liveness + the live commit
    api/auth/signout       clears the session on both hosts
    api/live/ticket        a one-minute ticket for the page's live socket, behind the page's own gate (ADR-091)
    api/internal/health    the minute's health check — called in process by the Worker's entry only (404 from outside)
    api/hooks/runs/[connectionId]  signed run events from the workflows we install (ADR-091)
    auth/callback          Supabase's own OAuth/magic-link landing
    invite/[token]         accept an invitation
    (site)/                the public site on the apex — the landing and twenty pages (product, how it
                           works, catalogue, managed servers, security, pricing, FAQ, community,
                           whitepaper, about, partners, careers, contact, the legal centre and its six
                           policies); one layout reads the language on the server, paths in
                           lib/site-paths.ts — one URL space with (dashboard) and (auth) (ME-33)
  src/components/          live/ (`LiveUpdates`, keeps the real dashboard live — ADR-091) · shell/ (rail, chrome, palette, overlays) · ui/ (atoms; `EngineMark` + `engine-glyphs.ts`, an engine's logo with no box — ADR-090; `Switch`, `Pills`, `Modal` `genie` — ADR-117) · motion/ (`Reveal`: quiet for the dashboard, a stage for the site — ADR-088; `Glint`, light on glass — ADR-090; `genie.ts`, a window folding out of its button — ADR-117) · uwu/ (mascot)
  src/lib/                 the domain — see §2
  worker/                  the Worker's own entry, `main` in wrangler.jsonc (ADR-091): the live socket and the
                           rooms' Durable Object (`room.ts`), the minute's cron and its queue (health, publishing), in front
                           of OpenNext's generated handler; own tsconfig, generated types (not committed)
  src/types/db.ts          hand-written Database types for the LIVE tables only
  src/test/                fake-supabase · sql/ (PGlite) · copy-rules.test.ts — one version, one language;
                           no "broker" in any string (ADR-079)
  scripts/                 ui-check (the UI gate, ADR-076; contrast on pixels + a motion pass, ADR-083;
                           measures a page once it is ready, findings as annotations on GitHub, CL-94) ·
                           og-card/ (the share card's template + `npm run og:card`) · eco-factory/ (the
                           hero, ADR-086: factory/ builds it in Blender from code, render.py renders it
                           headless, encode.mjs publishes the still + loop — `npm run eco:hero`; README)
supabase/migrations/       0001 … 0018 — 0016 is the workspace core (its migration calls them the broker tables)
scripts/                   gates: check-dead-classes · memory-check (+ session-log-lint) · semgrep selftest · hooks/ ·
                           egress/ — the acceptance test of a bought egress address (ADR-097; `npm run egress`,
                           tests in `npm run egress:test`; it runs on an engine server, not in the app)
.agents/skills/            anthropic-batch/ — the Message Batches CLI and its tests (`npm run batch`, ADR-085)
GLOSSARY.md · docs/agents/ the project's terms; how Matt Pocock's engineering skills use this repo (ADR-085)
.github/workflows/         ci.yml (verify on push) · deploy.yml (manual, production, from main only)
```

Beside the app: `addons/media/` is the media service (ADR-098), the add-on that does a run's heavy media
work on an engine's own server. Python's standard library and ffmpeg; one run at a time; it reports each
run's stages and wakes the engine's workflow when the run ends. Its first kind of run is the server check;
its second is `clips` (ADR-105). It is installed on customer zero beside n8n (`addons/media/install/`), never
on the Worker, as two containers of one image since 0.3.0: the service, and the voice cleaner, which runs
another's program and so has no network, no key and one folder shared with the service (ADR-111). The
contract it shares with the app is `docs/CONTENT_REPOST_SPEC.md`; `npm run media:test` runs its tests, and two
of the app's suites read its sources (`engine.test.ts`, `clips-model.test.ts`), so a change under
`addons/media` runs `npm test` in `app` too.

Not on `main`: `prototypes/content-repost/` lives only on the branch `prototype/content-repost-clips`
(2026-11-11). It is a throwaway clip pipeline in Python that ran on customer zero's server to answer one
question for the `content-repost` plan; nothing in `app/` depends on it and it is never merged. What it
found is in `ISSUES.md` (`PRD-22`, `INF-16`, the §3 trap on automatic editing).

Hosting: one Cloudflare Worker (`uwumat9-app`) answers `uwumat9.com`, `www.`
and `dashboard.`; `middleware.ts` splits the hosts. Its entry is `app/worker/index.ts`
(ADR-091): one Durable Object class (`Room`, a room per organisation), a Cron Trigger
each minute and a Queue (`uwumat9-engine-health`). Supabase holds the database,
auth and the encrypted vault. See CLAUDE.md "CURRENT hosting". The Worker lives on the
company's Cloudflare account, named by `account_id` in `app/wrangler.production.jsonc` (ADR-095); how the
move stands, and which build is live, is `INF-14`. Engine servers are outside this tree: each one
we run gets a Cloudflare Tunnel of its own on that account (ADR-095); customer zero's state is
`INF-13`.

Two environments (ADR-101): production above, and a development Worker, `uwumat9-app-dev`, on one
workers.dev host (https://uwumat9-app-dev.frosty-tree-6e8c.workers.dev), where any commit is tried before a merge (`npm run cf:deploy:dev`).
`app/wrangler.jsonc` is the development Worker, the file every command in `app/` reads by default;
`app/wrangler.production.jsonc` is production's, named by every command that means it. The two share
the code and the shape and nothing else: name, address, queue, rooms, rate-limit counters and secrets
are each their own, and development has no database (ADR-102). `app/scripts/environments.mjs` states the rule and `npm run deploy:test`
holds the two files to it.

## 2. The domain (`app/src/lib`)

| Module | Role | Notes |
|---|---|---|
| `engines/registry.ts` | **built-or-soon** for engines and advertised surfaces (ADR-058) | `registry.test.ts` checks each `home` folder against the tree, both ways |
| `engines/port.ts` | `AutomationEnginePort` — resolveBaseUrl, probe, listWorkflows, getWorkflow, listRuns, installWorkflow, setWorkflowActive, removeWorkflow | results, never throws; run **metadata only**; credentials per call; the adapter decides where its key may go (ADR-065) |
| `engines/index.ts` | composition root `engineFor(id)` | typed over `BuiltEngineId`: a `built` entry without an adapter does not compile |
| `engines/limits.ts` | the ceiling for every array in an engine's answer — a page, a workflow's steps, a step's outputs, an output's targets (ADR-077, `SEC-45`) | plain constants; adapters and `make/blueprint.ts` read them |
| `engines/http.ts` | the one request function every adapter uses (`server-only`) | timeout; `redirect: 'manual'`; results not throws; zod-checked body; error line from JSON `detail`/`message`; a body read no further than 4 MB, measured on the stream (ADR-075) |
| `engines/probe-record.ts` | `probeRecord` — the columns a probe writes (status, `last_tested_at`, `last_error`, `workflow_count`), the same for a connect, a re-test and the health check | pure |
| `live/*` (ADR-091) | `protocol` (paths, topics, `parseLiveEvent`) · `ticket` + `gate` + `worker-config` (the socket's gate) · `room-core` (`broadcast`, `closeQuietly`) · `client` (reconnect, keepalive) · `publish` (`publishLive`, after every write) · `internal` + `health-dispatch` + `health` (the minute's check; an unchanged answer recorded once a quarter hour) · `minute` (`runEach`: the minute's jobs side by side, one failing never stopping the other) + `publishing-dispatch` (the publishing plan, and the queue's `publish` messages told apart from the health ones by `splitQueued`, ADR-117) · `freshness` (when a check is due, and when the card calls the checks late) + `quiet-refresh` (an open page re-reads after a quiet quarter hour) · `run-signature` + `run-ingest` (signed run events) · `base64url` · `compare` | everything the Worker's entry imports is framework-free; `publish`, `health` and `run-ingest` are server-only |
| `engines/graph.ts` · `engines/outline.ts` | a workflow's shape: `boundedGraph` (≤ 200 steps, links between kept steps), `humanize` (an engine identifier in words); `outlineOf` — the graph as lanes of numbered steps, forks with named ways, jumps and parts (ADR-075) | pure; `outline.ts` is client-safe (the viewer draws with it) |
| `engines/errors.ts` · `engines/error-codec.ts` | `engineErrorMessage` (an engine error → key + params, the engine's words isolated), `storedErrorMessage`, `encodeEngineError` — and, apart, `decodeEngineError` / `storedEngineErrorSchema` (`last_error` holds the error as JSON; an old sentence reads back as `{ kind: 'text' }`) | the wording is client-safe and zod-free; the codec carries zod and is used by the loader and the workspace schema — importing a schema into a client component ships the parser (+14 kB on `/engines`). The toast and the card use the same words (ADR-070) |
| `engines/names.ts` | engine lists inside sentences: `joinNames` (and/or, en/ar), `engineNameParams` → `{built}` `{builtOr}` `{soon}` | client-safe; `messages.test.ts` refuses hand-typed lists |
| `n8n/adapter.ts` + `n8n/graph.ts` | n8n over `/api/v1` (`X-N8N-API-KEY`); `n8nGraph` reads nodes and connections into a shape | any http(s) base URL; never `includeData`; statuses mapped through a `Map`; a workflow read with `excludePinnedData=true`, its published `activeVersion` on 2.x, node `parameters`/`credentials` dropped at the parse |
| `make/adapter.ts` + `make/zones.ts` + `make/blueprint.ts` | Make over `/api/v2` (`Authorization: Token`), ADR-065; `blueprintGraph` walks a live blueprint (`draft=false`) by hand, depth ≤ 32, `mapper`/`parameters`/filter conditions dropped | token only to the six zone hosts, re-checked per call; organizations in the zone → scenarios → per-scenario logs (metadata only, ≤ 10 scenarios a sync — `W-21`); `elsewhere` names the right zone; not yet tried on a live account (`W-22`) |
| `hosting/port.ts` + `contabo/adapter.ts` + `contabo/products.ts` + `contabo/secrets.ts` | the hosting port (`probe` · `createServer` · `getServer` · `cancelServer`, ADR-081) and its first provider: Contabo's API over an OAuth password grant per operation, a fresh `x-request-id` per call, month by month, EU by default | results never throws; products, regions, names and ids refused before a request; `secrets.ts` only names the four secrets: `contaboSettings()` in `env.ts` reads them, and no screen lists them (ADR-087); nothing orders a server yet — the card on `/platform` only checks the credentials (`checkHostingProviderAction`); not yet tried on a live account (`W-31`) |
| `progress/model.ts` · `progress/schema.ts` · `progress/words.ts` (ADR-098) | a run's progress: what a producer reports (the whole state of its stages, numbered), `keepProgress` (the newest wins, the floor never drops), `drawProgress` (the one picture: share, stage, time left, quiet), the zod boundaries, and the line under a bar in both languages | `model.ts` and `words.ts` are client-safe; the bar is `components/runs/RunProgress.tsx`; the clock is `now.ts` `runningNow()` |
| `templates/content-repost/n8n-workflow.json` | the thin n8n workflow of `content-repost`: seven nodes, no code node, tokens in place of keys | its test holds the rules; not registered in `BUILDERS` while the template is `soon` |
| `templates/catalog.ts` | the template registry + `BUILDERS` | six entries, all `soon`; `BUILDERS` typed over `BuiltTemplateId` (`never` today) |
| `meta/graph.ts` · `meta/login.ts` · `meta/reels.ts` · `meta/names.ts` (ADR-108) · `meta/ab-tests.ts` · `meta/covers.ts` (ADR-117) | Meta's Graph API on v25.0: one call function (`appsecret_proof` with every token, a read tried again and a write or a delete never, 1 MB, zod; one multipart write for an image, a cover, never a clip; `GRAPH_ID`, the one pattern a Meta id is checked against; Meta's error codes as `expired` · `permission` · `limit` · `rejected`, its `MetaError` an alias of `PlatformError`, written to the server's log through `platformLogLine` like every platform's, `BUG-32`); the sign-in dialog (`config_id` or the eight permissions: a cover and an A/B test need `pages_manage_engagement` and `pages_read_user_content`), the code to a long-lived user token, the person's Pages; a Page Reel (start, the bytes to `rupload.facebook.com/video-upload`, finish with a title, an audience as `targeting`, the AI label, a draft or a `scheduled_publish_time`, its status and link; a cover on `/{video}/thumbnails`; an A/B test of drafts on `/{page}/ab_tests` and its declared winner; up once its publishing phase is done, never on `publish_status`, which is only what was asked, `BUG-31`) and an Instagram Reel (a resumable container, the bytes to `ig-api-upload`, a file Meta refuses sent once more and the container kept for its own status, `BUG-32`; its `status_code`, `media_publish`, its link) | server-only; the bytes are a stream of the length its caller declares (`FixedLengthStream` on Workers stops a body of any other length; `publishClip` passes the clip door's length or, when the door gives none, as n8n 2.x never does, the size the run reported for the file, `BUG-30`); links kept only when https on facebook.com or instagram.com; `metaSettings()` in `env.ts` reads `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`; the app "UwUMat9 Publishing" is Live since 2026-11-16, as it must be for its posts to reach people (`INF-21`); a Page Reel has gone up from the Worker and Instagram's first send was refused (`W-70`, `BUG-32`) |
| `runs/processing.ts` (ADR-113) | the Processing page's rules: its five counts (today in Cairo's calendar), the rows a filter keeps and their order, a row's elapsed time, and what a run is (clips, server check, other) | pure, clock-free; `processing.test.ts` |
| `templates/content-repost/stages.ts` (ADR-113) | the eight stages of a clips run, and `isClipsProgress` (a clips run is told from a server check by its first stage) | client-safe; its test reads the media service's own `STAGES` |
| `publishing/platforms.ts` · `publishing/scopes.ts` (ADR-113) | the platforms the Publishing page shows, built or soon, held to the tree like the engine registry; how a platform stands from its accounts; the six Meta permissions in the reader's words | client-safe; `scopes.test.ts` holds the words to `META_SCOPES` |
| `dialog-stack.ts` (ADR-113) | the dialogs open on a page, in order: only the one on top answers Escape and holds Tab (`useDialog`) | pure; a clip's player and the publish window open over a video's details |
| `publishing/accounts.ts` · `publishing/publications.ts` · `publishing/meta-flow.ts` · `publishing/sealed.ts` (ADR-108) | the accounts an organisation publishes to (a Page, the Instagram account that hangs from it, tokens sealed), what was published where (once per clip per account, a failed one tried again in its row), the steps of Meta's sign-in the route and the actions share, and a value sealed in a cookie with its end inside | server-only; every function creates the service-role client itself and filters by `org_id` (ME-20); what leaves for a page never holds a token |
| `publishing/options/*` (ADR-117) | `catalogue` (every field of the nine platforms: `built`, `soon` or `not-in-api`) · `limits` (the platforms' own bounds, and the product's where Meta states none) · `compose` (hashtags in any script, account names, mentions, as typed) · `schema` (what the publish window sends, read again on the server) · `countries` · `types` | client-safe and zod-free except `schema`; `catalogue.test.ts` holds that a platform not built has no `built` field |
| `publishing/publisher.ts` · `publishing/scheduler.ts` · `publishing/run-door.ts` (ADR-117, ADR-118) | what every platform shares: one clip to one account (the schedule's window, the claim that sends a clip to an account once, a clip for later held by the control plane where the platform's API schedules nothing, or handed to the platform that holds it); what moves a publication when nobody has its page open: the minute's plan (at most 25 held rows asked about within 25 s, the least recently asked first, and up to 50 due clips named for the queue); `claimCheck` so a page's poll and the minute ask a platform once; a run's engine opened with no person present, every check of a person's call made again | server-only; the planner reads across organisations (each query carries a `nosemgrep` with its reason) and every step after it is scoped by the row's own `org_id`; no caller hands the publisher a secret |
| `publishing/channels/*` (ADR-118…ADR-121) | one channel per platform, registered in `index.ts` over every platform `publishing_accounts` keeps: what a delivery's options are for it, how a clip goes up, how what it holds moves on (`readyToAsk`: Instagram, YouTube, TikTok and an X video in processing once a minute, a Spotlight in Snap's review every five), and where the platform holds a clip for a time (Facebook, YouTube) how it is taken down, or where it cannot (Instagram, TikTok, Snapchat, X) how kept options are read again. `x` (a video posted once X has processed it; the row leaves `processing` before the post, so it is never posted twice) · `pinterest` (a video Pin made in one send, its cover carried with it; a Pin for later refused; `boardsOf` for the window) · `facebook` (a Page Reel, a cover, an A/B test) · `instagram` (a container, a second send) · `youtube` (an upload; held by YouTube as public when scheduled) · `tiktok` (`creatorSettings` read when the window opens and before the post; Direct Post) · `snapchat` (a Spotlight through Snap's review, or a Story published once Snap takes it) · `shared` (the clip opened for one send, a row settled, a refusal written down, `metaAuthFor`, `keptUnder`) | server-only; Facebook and Instagram read Meta's app for every call, the others their own only to renew a sign-in, so a missing app stops only its own platform |
| `youtube/*` · `tiktok/*` (ADR-118) | YouTube: Google's sign-in (PKCE, offline access, consent each time; a refresh token that does not rotate), the person's channel, an upload through the resumable protocol (the session address must be `www.googleapis.com/upload/youtube/v3/videos`), a video's status, its removal. TikTok: its sign-in (a refresh token replaced at each renewal), the user, the creator's settings, Direct Post's init and the bytes in chunks to `*.tiktokapis.com`, a post's status; a TikTok post id read as text only | server-only; every call through `platformCall` (`publishing/platform-http.ts`: a GET tried again, a write never, `redirect: 'manual'`, 1 MB, zod); TikTok's error inside a 200 answer read by `tiktokCall`; the Worker's secrets `YOUTUBE_OAUTH_CLIENT_ID`/`_SECRET` and `TIKTOK_CLIENT_KEY`/`_SECRET` (`env.ts`, ISSUES `INF-23`) |
| `snapchat/*` (ADR-119) | Snap's sign-in (no PKCE, no revoke; an access token of an hour and a refresh token), the signed-in public profile (`my_profile`, its id held to the shape every address needs), the clip encrypted with AES-256-CBC a 16 MiB part at a time (each part's IV the last cipher block of the one before, its padding dropped, so the parts join into the whole file encrypted at once) and sent to the add path Snap hands back, then finished; a Spotlight (words, their language, a link) and its review; a Story (its days, a link) | server-only; every address under a profile built by `profileUrl` (the id checked), an upload path used only on `businessapi.snapchat.com` (`snapPath`), Snap's error inside a 200 answer read by `snapCall`; the Worker's secrets `SNAPCHAT_CLIENT_ID`/`_SECRET` (`env.ts`, ISSUES `INF-24`) |
| `x/*` (ADR-120) | X's sign-in (PKCE, a confidential client's Basic header; a refresh token kept when a renewal hands one back; the grant revoked through it), the signed-in account (`/2/users/me`, its id and handle held to their shapes), the clip uploaded in 4 MiB parts (`initialize`, `append` from `segment_index` 0, `finalize`), X's processing in three states, the post with its words, its video and only the choices that narrow replies or disclose | server-only; every call through `platformCall` (`xCall`), X's problems and OAuth errors read by `xErrorOf` (a spent credit is a limit); the Worker's secrets `X_CLIENT_ID`/`_SECRET` (`env.ts`, ISSUES `INF-25`) |
| `pinterest/*` (ADR-121) | Pinterest's sign-in (the app's Basic header, a continuous refresh token replaced at each renewal, no revoke), the account by its id or username, its boards a page at a time, the clip registered and streamed into Pinterest's own S3 bucket as a form (`clipForm`, the bucket's host checked first), the media read until processed within a budget, the Pin with its board, words, link, alt text, AI mark and its cover as Base64 | server-only; every call through `platformCall` (`pinterestCall`), S3's refusal read from its XML; the Worker's secrets `PINTEREST_APP_ID`/`_SECRET` (`env.ts`, ISSUES `INF-26`) |
| `publishing/sign-in/*` · `connect-state.ts` · `renewal.ts` · `tokens.ts` · `platform-error.ts` · `clip-bytes.ts` · `images.ts` (ADR-118…ADR-121) | a sign-in through a platform's own OAuth, one provider per platform (`youtube`, `tiktok`, `snapchat`, `x`, `pinterest`, registered in `index.ts` over `SignInPlatform`): opened and finished with a state sealed in a cookie scoped to its callback, for ten minutes, refused without its scope or a channel (its grant revoked where the platform has a revoke, which `revokesOnDisconnect` answers for the legal pages' test); how each platform renews a sign-in (`RENEWERS`), or that it lasts; the shared vocabulary of a platform's refusal and `platformLogLine`; a clip's bytes at their declared length, read in parts (`partsOf`, a short clip one typed error), or streamed as the last field of a form (`clipForm`); a cover's type by its first bytes (`imageTypeOf`) | server-only; a renewal is written only over the refresh token it was made from, and a refused one reads the row again before it marks the account |
| `genie.ts` (ADR-117) | the macOS genie as geometry: how many strips, the funnel each strip lands on at `t`, and the exact homography (`matrix3d`) that warps a strip's band onto its piece | pure; `components/motion/genie.ts` plays it every frame on a picture of the window (`Modal` `genie`) |
| `workspace/types.ts` | zod schemas: `EngineConnection` `WorkflowInstall` `WorkflowRun` `ManagedServer` `WorkspaceData` | the product's names (camelCase) |
| `workspace/map.ts` | row → product, `unknown` in, dropped rows counted | a renamed column becomes a counted drop, not `undefined` in a card |
| `workspace/load.ts` | **the one read** per request, on the user's client, `org_id`-scoped on top of RLS | absent table ⇒ `degraded`, other error ⇒ `failed`, never a 500 — both logged on the server; the client gets one flag, `incomplete` (ADR-087) |
| `workspace/derive.ts` | pure rules with an explicit `now`: engines view, setup ladder, run counts/rate, alerts (as message keys), nav counts | `derive.test.ts` |
| `workspace/provider.tsx` | `WorkspaceProvider` / `useWorkspace()` / `useView()`; `stateOf()` derived; overlays; toasts | `retry()` = `router.refresh()` |
| `action-result.ts` | `ActionResult = { ok, key, params? }` | Server Actions speak keys (ADR-057) |
| `org/types.ts` + `org/active.ts` + `org/actions.ts` + `org/roster.ts` + `org/invitations.ts` | tenancy: roles, capabilities (`engines.manage` …), `canInviteAs` / `canRemoveMember`, the org cookie validated against membership, the roster cut to the viewer's role; invitation tokens (minting, shape, `checkInvitation` — the one service-role read without an org filter, `invitationProblem`) | `active.ts` and `invitations.ts` are server-only; `actions.ts` is the only writer of the tenancy tables since `0017` and creates the service-role client inside each function that queries (ADR-066) |
| `secrets/` | the `org_secrets` vault (AES-256-GCM via `crypto/encryption.ts`) | no caller since ADR-061 (`W-18`) — kept for capability slots |
| `crypto/encryption.ts` + `crypto/rotate.ts` | envelopes `v2.<keyId>.…`, key rotation over `ROTATION_TARGETS` | `rotate.test.ts` reads the migrations |
| `auth/landing.ts` + `auth/password.ts` | `landingPath` / `callbackUrl` — where a sign-in returns (dashboard pages and `/invite`, via `net/safe-redirect.ts`); the password rules (8–72), `readNewPassword`, `passwordRefusal` | client-safe and pure; both tested (`BUG-9`, `BUG-10`) |
| `platform/admins.ts` · `platform/copy.ts` | `isPlatformAdmin(userId)` — the installation's operators, from `PLATFORM_ADMIN_USER_IDS` (ids, not emails; unset = nobody); the platform page's words, server-only, both languages (ADR-087) | server-only; the gate for anything that crosses organizations, never an org role (ADR-067) |
| `net/safe-url.ts` · `net/safe-redirect.ts` · `net/resilient-fetch.ts` · `net/csp.ts` · `net/forward.ts` · `net/capped-body.ts` | SSRF guard (DoH; an IPv6 literal judged by its eight groups, `ipv6Groups`; refusals as codes → `url.refused.*`), internal-redirect allow-list, retrying fetch | `safe-url.test.ts` (`SEC-44`), `safe-redirect.test.ts` |
| `media/alpha-video.ts` | whether a browser keeps VP9's alpha (WebKit does not): the mascot's loops and the hero's loop play only where it does (ADR-086) | `alpha-video.test.ts` |
| `env.ts` · `urls.ts` · `locale-server.ts` | every env variable spelled once; the two origins; the locale cookie on the server | |
| `site-paths.ts` · `seo/crawlers.ts` | which host answers which path (`SITE_PAGES`, `CRAWLER_FILES`, `isDashboardHostName`); what crawlers are told — `SITE_ORIGIN`, `robotsFor(host)`, `sitemapEntries`, `isUnindexed` (ADR-078) | edge-safe and pure; `site-paths.test.ts` holds the lists to `app/(site)/`; no training policy here — the zone's managed `robots.txt` owns it |
| `messages.ts` · `i18n.ts` · `prefs.tsx` | the two tables, the translator, the client prefs | `messages.test.ts` placeholder parity |
| `nav.ts` · `motion.ts` · `format.ts` · `now.ts` · `cn.ts` | navigation (one list), easing/durations, what a reveal fades (`REVEAL`, never `opacity`: ADR-089) and the site's stage (`STAGE`, `stageItem`, `stagePhaseOf`, and `stagePhaseAfter` for one observer delivery, ADR-088), formatting, the pinned instant | `motion.test.ts` — where an object is from what its observer saw; no reveal state animates `opacity` |
| `usePopover.ts` · `useDialog.ts` · `anchor.ts` | the keyboard rules of popovers, menus and dialogs; where a panel hanging under a bar goes once it is portalled out of it (`hangBelow`, `hangUnder`, `useAnchorRect`) | `anchor.test.ts`; a panel nested in a blurred bar cannot be glass (`CL-80`) |
| `guardrails/rate-limit.ts` · `guardrails/edge-limiter.ts` | the sign-in limits: the isolate's window and the Workers Rate Limiting binding (`withinLimits`) | the binding is per Cloudflare location and approximate (`CL-64`) |

## 3. Request flow — the dashboard

1. `middleware.ts` writes this request's CSP (a nonce, ADR-073) on the response and on the request the page reads, refreshes the Supabase session and routes by host; every response from the dashboard host, and every invitation link, leaves with `X-Robots-Tag: noindex, nofollow` (ADR-078).
2. `(dashboard)/layout.tsx` (Server Component): auth gate → `getActiveOrg()` picks the org from the cookie **among the caller's memberships** → `loadWorkspace(supabase, orgId)` once → `readLocale()` → `<PrefsProvider>` + `<DashboardShell>`. The public site (`(site)/layout.tsx`) and the sign-in frame (`(auth)/layout.tsx`) do the same with the language: rendered per request, they read `readLocale()` and nest a `PrefsProvider`, so the first byte is in the visitor's language; a switch made inside a nested provider is passed to the enclosing one (the mascot reads the root's).
3. `DashboardShell` (client): `LiveUpdates` on the real dashboard (a ticket, then a socket to the organisation's room; `router.refresh()` for an event newer than `loadedAt`, after a gap, or after a quiet quarter hour — ADR-091) + `WorkspaceProvider` + `RoleProvider` (the active role, for `useRole()` — controls a role may not use are not rendered, ADR-069) + `MotionConfig` + rail/chrome/palette/overlays; pages read `useWorkspace()`.
4. A page action (`engines/actions.ts`, `engines/workflow-actions.ts`, on the shared steps in `engines/access.ts`; a workflow opens read-only through `engines/use-workflow-viewer.tsx`): re-derives the org, checks `can(role, capability)`, validates with zod, vets the host, calls the adapter, reads with the user's client (RLS) and **writes with the service role, scoped by `org_id`** — since `0018` no client role writes these tables (ADR-068) — `revalidatePath`, returns `{ ok, key, params }`. The engine's own workflows are read and switched the same way and never stored (`listEngineWorkflows` / `setEngineWorkflowActive`, ADR-069).

## 4. Data (migrations 0016, 0019, 0020)

`workflow_runs.progress` (0019, ADR-098): the newest progress report of a run whose workflow reports its stages, with the time it arrived and the highest share reached; null for every other run. Read with the run, written by the server only.

`publishing_accounts` (0020, ADR-108; unique `(org_id, platform, external_id)`; an Instagram row's `parent_id` is its Page, cascade) ← `publications` (unique `(account_id, run_id, clip_number)`, → `workflow_runs`, cascade; since `0023`, ADR-117: `options` per platform, never a token or an image, 16 KB at most; `scheduled_for`, required while `scheduled`; `ab_test_id`; the states `scheduled` · `uploading` · `processing` · `testing` · `published` · `draft` · `failed` · `cancelled`; two partial indexes for the minute's planner). **The server's only:** row-level security on with no policy, and every grant to `anon`/`authenticated` revoked, so not even a member reads them through the API; the actions read and write with the service role, scoped by `org_id`.

`engine_connections` (unique `(org_id, engine, base_url)`) ← `workflow_installs` (unique template per install, `engine_workflow_id`) ← `workflow_runs` (unique `(connection_id, engine_run_id)`, `install_id` nullable) · `managed_servers` (→ `connection_id` nullable). All `org_id → organizations`, `updated_at` triggers; RLS lets members read their organization's rows. **Writes are server-only since `0018`** (ADR-068): no client role holds `insert/update/delete` on any of them, and the actions write with the service role after `can()`.

Dormant (untyped, unread, not dropped): the clip-era tables — OWNER_TASKS د-٨.

## 5. Gates

`cd app && npm run typecheck && npm run lint && npm test && npm run build`, then `node scripts/check-dead-classes.mjs --no-build` (the only check that catches a Tailwind class outside a replaced scale). From the root, `npm run media:test` runs the media service's tests (Python's standard library; in CI). `npm test` includes `src/test/sql/` — every migration applied in order on PGlite (real Postgres) and the tenancy/broker policies exercised as real users (ADR-066) — and `src/app/globals.test.ts`, which reads `globals.css` and fails when a material that blurs is missing from either fallback or from the reveals' list of glass (`ME-127`). `npm run lint` refuses framer-motion's `useReducedMotion` outside `components/motion/reduce.ts`: a render that branches on the preference reads `useReduce()` (`ME-128`). CI: `secrets` (gitleaks over the whole history; TruffleHog for live keys in the pushed range, `INF-15`) · `memory` (session-log lint and batch skill tests, then `memory-check --strict`) · `code` (Semgrep baseline + selftest) · `verify` (tests, typecheck, lint, build, dead classes). UI (ADR-076): `cd app && npm run ui:check` against a running build with `UWU_DESIGN_PREVIEW=1`, built with the two Supabase placeholders `ui.yml` sets (the pages group stops at once on a build without them, `ME-111`) (or `npm run ui:check:worker` on the Worker bundle under workerd) — every preview, public and sign-in page in both languages at 1440/1024/768/390 (axe, width, spilled words, covered controls, stranded glass, console), the contrast of every text run against the pixels behind it at the narrowest and widest widths (ADR-083), the landing with motion on, every dialog's focus, both menus and both phone sheets from the keyboard. Deploy: `deploy.yml`, manual, from `main`, runs the UI checks on the bundle it ships, smoke verifies `/api/health.commit === GITHUB_SHA`; `ui.yml` runs them on demand.

## 6. What is not here

Zapier/Albato adapters, any template builder, capability slots, a workflow that reports its runs (the signed route `api/hooks/runs/[connectionId]` exists — ADR-091 — and nothing installed calls it yet), periodic run sync, server provisioning (the hosting port and the Contabo adapter exist — ADR-081 — but no flow orders a server), billing, a file store for workflows (the clip-era `lib/storage` left in `86a9bdc`; the `storage` surface is `soon`). Each is `soon` in a registry and shown locked. The Reels Factory (clipper + publisher) is on `archive/reels-factory` — `docs/LEGACY_REELS_FACTORY.md`.
