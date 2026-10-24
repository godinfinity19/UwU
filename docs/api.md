# API Documentation

> The HTTP surface of `app/`, written from the code (2026-10-23, after ADR-061).
> The product's write surface is **Server Actions** — public HTTP endpoints too,
> under the same rules; they are listed below with their routes because a hidden
> button hides nothing (ISSUES §3).

## Conventions

- Inputs are validated with `zod` at the boundary (Constitution §5); user-supplied URLs pass `assertPublicHttpUrl` before the server is pointed at them.
- Every action re-derives the organisation from the cookie **against the caller's membership** (`getActiveOrg`) and checks the capability on the server (`can(role, …)`), then queries with the user's client (RLS) **and** an explicit `org_id` filter.
- Actions answer `{ ok, key, params? }` (`lib/action-result.ts`) — a message key the client renders in the chosen language, never a sentence (ADR-057).
- Secrets: an engine API key is encrypted before it is stored and decrypted only inside the action that needs it, for one call, to the host it was saved for.
- Every dashboard route is `dynamic = 'force-dynamic'`.

## Route handlers

| Method | Path | Auth | What it does |
|---|---|---|---|
| GET | `/api/health` | none | `{ status, service, commit, supabaseConfigured }`. `commit` is `NEXT_PUBLIC_BUILD_SHA`, stamped by `deploy.yml`; the deploy smoke fails unless it equals the deployed SHA |
| GET · POST | `/api/auth/signout` | session (optional) | Signs out through Supabase and clears the session + org cookies host-only and zone-wide. `POST` → `{ ok, redirectTo }`; `GET` redirects to `/login` |
| GET | `/auth/callback` | — | Supabase's own landing (magic link, Google) |
| GET | `/robots.txt` | none | Per host (`app/robots.ts` → `robotsFor`, `lib/seo/crawlers.ts`): the apex allows everything but `/api/`, `/auth/`, `/invite/` and names the sitemap; the dashboard host says `Disallow: /`. No training policy — Cloudflare prepends the zone's (ADR-078) |
| GET | `/sitemap.xml` | none | The landing and every page under `app/(site)/`, absolute on `https://uwumat9.com`, no `lastmod`. Apex only — the dashboard host sends it back |
| GET | `/llms.txt` | none | `text/plain` in the llmstxt.org shape, every line a sentence the site already says (`app/_site/llms.ts`). Apex only |

Every response on the dashboard host, and every `/invite/…` on any host, carries `X-Robots-Tag: noindex, nofollow` (the middleware, `isUnindexed`).

## Server Actions

| Action | File | Capability | Does |
|---|---|---|---|
| `connectEngine(prev, formData)` | `(dashboard)/engines/actions.ts` (reads with the person's client; writes with the service role after the check — no client role may write the broker tables since `0018`) | `engines.manage` | validates `engine` (registry, built only), `label`, `base_url`, `api_key`; the adapter places the address (`resolveBaseUrl` → `engine.form.notHttp` / `engine.form.notEngineHost`; Make stores the zone's origin); vets the host (`assertPublicHttpUrl` → `url.refused.*`: not https, credentials, internal name, private or reserved address in any spelling, unresolvable, resolves inside); a **working** connection at the same `(org, engine, url)` → `engine.form.duplicate` before any probe; probes the engine; inserts `engine_connections` with the key encrypted, a generated webhook secret, status from the probe — or, when the row at that address is failing, gives it the new key (`BUG-5`) |
| `testEngineConnection(id)` | same | `engines.manage` | re-vets the stored URL, probes with the stored key, updates status / `last_error` (the engine error itself as JSON — `encodeEngineError`, worded when read, ADR-070) / `workflow_count` |
| `replaceEngineKey(prev, formData)` | same | `engines.manage` | `connection_id` (uuid) + `api_key`; locates the connection in the caller's org and re-vets its host; probes **the stored address** with the new key; on success updates `api_key_ciphertext` + status / `last_error` / `workflow_count` (service role, `org_id` + `id`) → `engine.keyReplaced`; on refusal writes nothing and answers with the engine's error (ADR-071) |
| `removeEngineConnection(id)` | same | `engines.manage` | deletes the connection (installs and synced runs cascade) |
| `syncEngineRuns(id)` | same | `runs.sync` | `listRuns` (≤ 50, no payloads) → upsert `workflow_runs` on `(connection_id, engine_run_id)`; links `install_id` by the engine's workflow id |
| `listEngineWorkflows(id)` | `(dashboard)/engines/workflow-actions.ts` (both workflow actions; the shared session / connection steps are `engines/access.ts`) | any member | `listWorkflows` (≤ 50) with the stored key, after re-vetting the host → `{ ok: true, workflows, readAt }` or a failure key; **nothing is stored** (ADR-069) |
| `setEngineWorkflowActive(id, workflowId, active)` | same | `workflows.manage` | refuses a `workflowId` that is not an engine id's shape (`isEngineWorkflowId`: `[A-Za-z0-9_-]{1,64}`) or a non-boolean `active`; `setWorkflowActive` on the engine (n8n `activate`/`deactivate`, Make `start`/`stop`) → `wf.engine.activated` / `wf.engine.deactivated`; a 403 → `wf.engine.err.forbidden.<engine>` (where to get a key that may switch, then Replace key); any other error → the engine's error. The page confirms first and re-reads the list after |
| `viewEngineWorkflow(id, workflowId)` | same | any member (a viewer included) | refuses a `workflowId` that is not an engine id's shape before any query; locates the connection in the caller's org and re-vets its host; `getWorkflow` on the engine (n8n `GET /workflows/{id}?excludePinnedData=true`, the published `activeVersion` on 2.x; Make `GET /scenarios/{id}/blueprint?draft=false`) → `{ ok: true, graph, readAt }` — steps (`id`, `name`, `type` in words, `starts`, `disabled`) and links (`next`/`part`, `way`, a filter's `condition` name), ≤ 200 steps, **never a node's `parameters`/`credentials`, Make's `mapper`/`parameters`, a filter's conditions or pinned data**; a 404 → `wf.view.gone`, a 403 → `wf.view.err.forbidden.<engine>` (the permission the key lacks); **nothing is stored** (ADR-075) |
| `rotateEncryptionKeyAction` | `(dashboard)/settings/actions.ts` | platform admin (`isPlatformAdmin`, ADR-067) | re-seals `ROTATION_TARGETS` under the active key, for every organization; answers with keys (`set.rotate.*`) |
| `saveAccount` | `(dashboard)/account/actions.ts` | self | the person's name / handle / avatar; answers with `acct.*` keys |
| `setPassword(prev, formData)` | `(dashboard)/account/password/actions.ts` | self (the session) | `readNewPassword` (8–72, confirmed) → `supabase.auth.updateUser` with the person's own session, never the service role; Supabase refusals by code (`passwordRefusal`) |
| `createOrg` · `switchOrg` · `updateOrg` · `inviteMember` · `revokeInvite` · `acceptInvite` · `removeMember` · `changeRole` | `lib/org/actions.ts` | `org.*` | tenancy, answering `{ ok, key, params }` (ADR-057). The ONLY writers of `organizations`/`memberships`/`invitations` since `0017` (service role, after `can`, `canInviteAs`, `canRemoveMember`); a write that matches no row → `err.notFound`; nobody acts on their own membership (`team.err.self`); `acceptInvite` resolves the token once through `checkInvitation` (`lib/org/invitations.ts`), claims the invitation with one conditional update scoped to the org it found, then joins; a missed claim is a refusal with its reason. `createOrg` reads a taken slug from the unique violation (`23505`), not from a check first; `provision_org()` is executable by the service role only (ADR-066) |
| login / signup / forgot actions | `(auth)/login/actions.ts` | — | Supabase Auth, rate-limited; answer `LoginState` = a message key (`auth.*`) + the mascot's pose; every path carries `next` back through `landingPath` (`lib/auth/landing.ts` — dashboard pages and `/invite` only, parsed by `safeRedirectPath`) and adds `?next=` to `/auth/callback` only when it is not the overview; a reset lands on `/account/password` |

## Engine port (not HTTP, but the contract behind the actions)

`lib/engines/port.ts` — `resolveBaseUrl` (pure) · `probe` · `listWorkflows` · `listRuns` · `installWorkflow` · `setWorkflowActive` · `removeWorkflow`, each remote one returning `EngineResult<T>` = `{ ok: true, value } | { ok: false, error }` with `error.kind ∈ unreachable | unauthorized (401) | forbidden (403, with the engine's line) | rejected | malformed | unsupported | elsewhere`. One mapping words them all, for the action's answer and the card alike: `engineErrorMessage` / `storedErrorMessage` in `lib/engines/errors.ts` (ADR-070). Both adapters send through `lib/engines/http.ts` (10 s timeout, redirects refused, bodies parsed with zod).

- **n8n** (`lib/n8n/adapter.ts`): `<base_url>/api/v1/*` with `X-N8N-API-KEY`; executions requested **without** `includeData`.
- **Make** (`lib/make/adapter.ts`, ADR-065): `https://<zone>/api/v2/*` with `Authorization: Token <token>`, only for the six zones in `lib/make/zones.ts`. `GET /organizations` (filtered to the zone; none there → `elsewhere { zones }`) → `GET /scenarios?organizationId=` → `GET /scenarios/{id}/logs` (metadata only; ≤ 10 scenarios a sync) · `POST /scenarios` (the account's one team) · `POST /scenarios/{id}/start|stop` · `DELETE /scenarios/{id}`. Scopes: `organizations:read` + `scenarios:read` by default; `scenarios:write` only to switch scenarios on and off from the dashboard (the connect hint says so), and later for installs.
