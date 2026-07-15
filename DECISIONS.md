# DECISIONS — Architecture Decision Records

Newest decisions can be appended at the bottom. Each records context, the choice,
alternatives, and consequences. Reference ADRs from code/docs by number.

---

## ADR-001: Adopt an engineering constitution & governance
- Date: 2026-07-09
- Status: accepted
- Context: A new project (short-form video automation ERP/CRM + AI agent) needs to stay clean, extensible, and coherent as it grows across many AI sessions.
- Decision: Establish `CLAUDE.md` (constitution) + a living memory system (`ROADMAP`, `DECISIONS`, `CHANGELOG`, `CONVENTIONS`, `ARCHITECTURE`) read at the start and updated at the end of every task. No feature code this session.
- Alternatives considered: Start coding immediately (rejected — leads to spaghetti and lost context across sessions); lighter README-only docs (rejected — no enforced memory loop).
- Consequences: Every session pays a small read/update tax in exchange for long-term coherence. The five files must never go stale.

## ADR-002: TypeScript strict + Next.js (App Router) as stack direction
- Date: 2026-07-09
- Status: accepted
- Context: Need a typed, full-stack, server-capable framework for an ERP/CRM with UI, APIs, and background/orchestration hooks.
- Decision: Target Next.js (App Router) with TypeScript in strict mode (plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, etc.). Scaffolded in the build session, not now.
- Alternatives considered: Remix, plain Node + separate SPA, SvelteKit (rejected — Next.js best fits the team's ecosystem and server/UI colocation needs).
- Consequences: Commit to the React/Next ecosystem; strict TS raises the quality floor and the initial friction.

## ADR-003: Hexagonal (ports & adapters) + feature-based, layered structure
- Date: 2026-07-09
- Status: accepted
- Context: Many external integrations (AI providers, media gen, storage, n8n, DB) must be swappable without touching business logic.
- Decision: Layered architecture (`ui → application → domain → infrastructure`) with ports (interfaces) for every external dependency and adapters as the only place SDKs live. Feature-based folders with barrels.
- Alternatives considered: MVC-by-file-type (rejected — poor boundaries), direct SDK use in services (rejected — violates Open/Closed, hard to test/swap).
- Consequences: A little more indirection up front; large payoff in testability and extensibility.

## ADR-004: Package manager — pnpm
- Date: 2026-07-09
- Status: accepted
- Context: Need a fast, disk-efficient, strict package manager.
- Decision: Use **pnpm** (pinned via `packageManager` in `package.json`).
- Alternatives considered: npm (fine, slower/less strict), yarn (extra config). 
- Consequences: Contributors need pnpm installed. Trivially switchable — only docs/scripts wording depends on it. Confirm with owner before first install (ROADMAP open question).

## ADR-005: Tooling — ESLint flat config, Prettier, Vitest
- Date: 2026-07-09
- Status: accepted
- Context: Need enforced style/correctness and a test runner.
- Decision: ESLint **flat config** (`eslint.config.mjs`) with `typescript-eslint` type-checked rules; Prettier for formatting; Vitest for tests.
- Alternatives considered: Legacy `.eslintrc` (rejected — deprecated direction), Jest (heavier, slower ESM story than Vitest).
- Consequences: Dev deps are referenced but installed in the build session; running lint/test before install will fail (documented in ROADMAP gotchas).

## ADR-006: Boundary validation with zod
- Date: 2026-07-09
- Status: accepted
- Context: External data (API inputs, env, third-party responses) must never be trusted.
- Decision: Validate all boundaries with `zod`; derive types via `z.infer`; a single validated config module wraps `process.env`.
- Alternatives considered: Manual guards (error-prone), class-validator (heavier, decorator-based).
- Consequences: One dependency; strong runtime safety and single-source types.

## ADR-007: Conventional Commits + commitlint
- Date: 2026-07-09
- Status: accepted
- Context: Need a readable, automatable git history.
- Decision: Enforce Conventional Commits via `commitlint.config.js`.
- Alternatives considered: Freeform messages (rejected — no automation, inconsistent history).
- Consequences: Slight authoring discipline; enables changelog automation and clear history.

## ADR-008: Package manager — npm (supersedes ADR-004 pnpm, for now)
- Date: 2026-07-09
- Status: accepted
- Context: The build machine has Node 24 + npm 11 but no pnpm installed. The owner wants momentum without an extra install step.
- Decision: Use **npm** for the app (`app/package.json` + `package-lock.json`). Docker and scripts use npm.
- Alternatives considered: Install pnpm via corepack (extra step now); keep pnpm from ADR-004 (blocked by environment).
- Consequences: ADR-004 is superseded in practice. Switching back to pnpm later is trivial (regenerate lockfile). Governance root configs that referenced pnpm are updated.

## ADR-009: Reels Factory app lives in `/app` (monorepo-style layout)
- Date: 2026-07-09
- Status: accepted
- Context: The master prompt specifies infra files at the repo root and the Next.js app under `/app`, alongside `/supabase` and `/n8n`.
- Decision: Root holds governance docs + infra (`docker-compose.yml`, `Caddyfile`, `.env.example`). The self-contained Next.js app is in `/app` with its own `package.json`, config, and Dockerfile. Root `package.json` delegates scripts into `app`.
- Alternatives considered: App at repo root (simpler but deviates from the spec and mixes infra with app); npm/pnpm workspaces (adds complexity, complicates the Docker build context).
- Consequences: Clean Docker context (`build: ./app`); two `package.json` files (root orchestrator + app).

## ADR-010: Multi-tenant-ready schema, single-tenant v1 via a demo org
- Date: 2026-07-09
- Status: accepted
- Context: v1 is single-tenant but must be designed for multi-tenancy (org isolation) from day 1.
- Decision: Every table carries `org_id`. RLS scopes rows by org via `auth_org_id()` (SECURITY DEFINER, reads the caller's `profiles.org_id`). A `handle_new_user` trigger auto-creates a `profiles` row and assigns every new user to the demo org `00000000-…-000000000001`, so seeded data is visible immediately.
- Alternatives considered: No org_id in v1 (costly migration later); a real `orgs` table now (unneeded for v1).
- Consequences: v2 multi-tenancy is a policy/onboarding change, not a schema rewrite. Seed data is tied to the demo org.

## ADR-011: Graceful degradation when Supabase is unconfigured
- Date: 2026-07-09
- Status: accepted
- Context: The owner runs the app before wiring Supabase; a hard crash is a poor first experience.
- Decision: Env is validated lazily; when Supabase vars are absent, middleware passes through and the dashboard renders a `SetupNotice` with setup steps instead of throwing.
- Alternatives considered: Fail hard at boot (worse DX); mock data (misleading).
- Consequences: The app always boots; DB-backed pages clearly signal the missing setup.

## ADR-012: Server-side auth + resilient networking (works under any DNS)
- Date: 2026-07-09
- Status: accepted
- Context: The owner's network has intermittent DNS for `*.supabase.co` (ERR_NAME_NOT_RESOLVED), which broke browser-side login. Requirement: the app must work without the user changing their OS DNS.
- Decision: Move authentication to a Server Action so the browser only posts to the same-origin Next.js server. The server reaches Supabase via a resilient fetch (`lib/net/resilient-fetch.ts`) that forces DNS through Cloudflare/Google resolvers (with cache + OS fallback) and retries transient errors. Middleware fails open on network blips; the server-rendered layout re-checks auth.
- Alternatives considered: Tell the user to switch to Cloudflare DNS (rejected — must not require user-side changes); browser-side retry only (rejected — browser can't override DNS); full Supabase proxy for all data (unneeded — data is already server-rendered).
- Consequences: The browser never calls Supabase directly. Depends on `undici` for a custom DNS dispatcher (server-only). Middleware is non-authoritative by design.

## ADR-013: Secrets in env + AES-256-GCM encryption at rest
- Date: 2026-07-09
- Status: accepted
- Context: The owner wants sensitive keys/passwords stored securely and encrypted, and confirmation that nothing leaked.
- Decision: App infrastructure secrets live only in env (`.env.local` dev / deployment env), gitignored — never in the DB or git (audited clean, no GitHub remote). Per-tenant platform OAuth tokens are encrypted at rest with AES-256-GCM (`lib/crypto/encryption.ts`) using a 32-byte `TOKEN_ENCRYPTION_KEY`. RLS scopes all rows by org.
- Alternatives considered: Store app secrets in the DB "encrypted" (rejected — circular, weaker than env isolation); Supabase Vault (heavier; revisit later); plaintext tokens (rejected — §8).
- Consequences: Two secret tiers (env for app, encrypted DB column for tokens). Key rotation requires re-encrypting stored ciphertext.

## ADR-014: Guardrails framework + HTTP hardening
- Date: 2026-07-09
- Status: accepted
- Context: The owner wants professional guardrails on risky/public actions.
- Decision: Central guard policy (`lib/guardrails/policy.ts`) returning allow/needs_confirmation/blocked, driven by `require_publish_confirmation` + `daily_post_limit`; guarded agent tools always route through it (enforced in Phase 3/4, audited in `agent_actions`). In-memory rate limiting (`lib/guardrails/rate-limit.ts`) guards brute-force (wired into login). Security headers (CSP, X-Frame-Options, HSTS, etc.) on every response. Full posture documented in `SECURITY.md`.
- Alternatives considered: Ad-hoc checks per action (rejected — inconsistent); no rate limiting (rejected — brute-force risk).
- Consequences: A single place to reason about risky actions. Rate limiter is per-process (needs a shared store for multi-instance); CSP is a permissive baseline pending nonce-based tightening.

## ADR-015: Clip storage behind an `ObjectStore` port — Cloudflare R2 primary, Supabase fallback
- Date: 2026-07-12
- Status: accepted
- Context: Max-quality 1080/CRF-17 clips exceed Supabase Storage's **50 MB free-tier per-object cap** (`413 Payload too large`), so every run failed. The owner wants free storage that allows large files (≈300 MB+) to keep max quality; may launch the product for real.
- Decision: Introduce an `ObjectStore` port (`app/src/lib/storage/`) with two adapters (R2 + Supabase) chosen by a config-driven factory (`getObjectStore()` → R2 when `R2_*` env is set, else Supabase). **Cloudflare R2** is primary: free 10 GB, free egress, S3-compatible, per-file up to GBs; private bucket + **presigned GET** for previews + signed DELETE for cleanup. AWS SigV4 is **hand-rolled** with `node:crypto` (`storage/sigv4.ts` + `media-worker/s3.mjs`) so the zero-dependency worker gains no heavy `@aws-sdk`. The object-key scheme (`<id>/clip_<idx>.mp4`) is backend-agnostic so the worker's upload key and the app's presign key always match.
- Alternatives considered: Supabase Pro (rejected — monthly cost for the same result R2 gives free); serve clips from the VPS (viable free fallback, but couples storage to the 2-vCPU encode box); `@aws-sdk/client-s3` (rejected for the worker — heavy dep on a lean service); public bucket + plain URLs (rejected — weaker security than time-limited presigned URLs).
- Consequences: Storage is now swappable by config (Open/Closed). Both the app and the worker must set the SAME R2 env (or both fall back to Supabase) — a divergence would break previews; documented as a gotcha. Hand-rolled SigV4 needs a real round-trip test before it's trusted (adversarial review passed; live test pending the owner's keys).

## ADR-016: Real-time pipeline observability via read-only n8n polling
- Date: 2026-07-12
- Status: accepted
- Context: The owner needs to see, in real time, exactly what the pipeline is doing (current step, time left, how many videos, live log, and whether anything is stuck/errored) — without any risk of disturbing a running encode.
- Decision: A "التقدّم" header widget backed by a read-only aggregator: an n8n executions adapter (`lib/n8n/executions.ts`, GET-only, zod-validated, defensive `runData` navigation) + a service (`lib/pipeline-status/`) that maps the 10 n8n nodes to Arabic steps, derives current-step/ETA/stuck-error state, and enriches with DB counters; exposed at `GET /api/pipeline/status` and polled by a client component (4s open / 15s closed). The media-worker exposes no dynamic state (only `/health`), so n8n executions + DB are the authoritative, side-effect-free sources.
- Alternatives considered: Add a status endpoint to the media-worker (rejected — would require redeploying it mid-run, i.e. touching the live process; and it holds no cross-execution history); SSE/WebSocket push (deferred — polling is simpler and enough at this scale); server-render only (rejected — needs live updates).
- Consequences: The app's first client-side polling (new steady, light load on n8n). "Which step" depends on n8n's `runData` shape (navigated defensively). Hardened via an adversarial multi-agent review (8 findings fixed: error-tone, fetch-timeout/abort, defensive parse, count accuracy, progress non-rewind, auth-vs-DB status).

## ADR-017: Dark "fintech" theme via one token block + a recharts data-viz kit
- Date: 2026-07-13
- Status: accepted
- Context: The owner wants the whole dashboard to match a premium dark fintech reference (NeuroBank-style: deep near-black surfaces, electric-blue accent, glass cards, gradient charts, KPI tiles with deltas + sparklines, a radial gauge, and an AI-insights card) — pixel-faithfully, across every page, without breaking anything or touching running server operations.
- Decision: Flip the app from light to dark by redefining the semantic CSS-variable palette in a single `:root` block in `globals.css` (the "one source of truth" the tokens were designed for) + dark shadows/glass/scrollbars in `tailwind.config.ts`. Add a small reusable dark data-viz kit under `components/charts/` (recharts, already installed): `DonutChart`, `AreaTrend`, `DualLineChart`, `GradientBars`, `RadialGauge` + retinted `CostBarChart`, all sharing one `theme.ts` palette and clip-status colors. Extend `KpiCard` (delta pill + sparkline) and add `AiInsightCard`. Build the flagship Overview + Analytics from real clip data, then fan the remaining page reskins out to a 6-agent parallel workflow with strict, disjoint file-ownership (no agent may edit the shared kit).
- Alternatives considered: A scoped `.dark`/`[data-theme]` class with a runtime toggle (deferred — a single dark product is the reference; a toggle adds surface with no current need, and the token block makes re-adding one trivial later); a third-party chart lib / TypeUI components (rejected for now — recharts is already a dependency and covers every needed chart; keep the bundle lean); doing all pages inline in the main loop (rejected — the parallel workflow is faster and the file-ownership split guarantees consistency by reusing the one shared kit).
- Consequences: Retinting the app later is still a one-block change. Charts need concrete color strings (recharts can't read CSS vars), so `theme.ts` mirrors the dark tokens and must be kept in sync if the palette moves. `unicode-bidi:plaintext`/RTL and the "no fabricated numbers" rule are preserved (deltas/insights are computed from real clip data or omitted). `typecheck` + `build` green; six key pages visually verified against the reference.

## ADR-018: Heavy visual libs (WebGL 3D + geo map) behind lazy client-only islands to protect LCP
- Date: 2026-07-13
- Status: accepted
- Context: On top of the reference match, the owner asked for a professional hero section with an interactive **3D object that rotates with the mouse**, and a **geographic audience map** — while simultaneously declaring that all speed/index/LCP metrics must stay at 100% ("a strict law"). three.js (~0.5 MB) and the d3-geo/topojson/world-atlas map stack are exactly the kind of dependencies that normally wreck LCP.
- Decision: Add `three` + `@react-three/fiber` (no drei) and `d3-geo` + `topojson-client` + `world-atlas`, but keep **every heavy chunk out of the initial bundle** and behind a client-only island. The 3D orb (`components/hero/*`) loads via `next/dynamic({ ssr:false })` and only *mounts* when both (a) desktop (`matchMedia('(min-width:1024px)')`) and (b) post-first-paint (`requestIdleCallback`) hold, with a CSS-only poster (`gradient-brand` core + `animate-spin-slow`/`pulse-glow`) on mobile / reduced-motion / pre-gate. The world map (`components/audience-map/*`) is likewise `dynamic({ ssr:false })` and imports the ~100 KB topojson via a dynamic `import('world-atlas/countries-110m.json')` inside an effect (bundled, no external fetch — CSP-safe). Audience data flows through a `getAudienceGeo` port; with no data the card still renders the real muted world map (never a fabricated distribution). All motion respects `prefers-reduced-motion` globally (`<MotionConfig reducedMotion="user">` + CSS guard).
- Alternatives considered: **CSS/SVG pseudo-3D** (near-zero weight but no real depth — rejected: the owner explicitly wanted true 3D, and the lazy gate makes real WebGL affordable); **a Spline embed** (richest but heavy + external host — rejected, violates the CSP/perf/no-external-asset posture); **react-simple-maps** (pulls extra d3 modules — used raw `d3-geo`+`topojson-client` instead for a leaner, fully-controlled SVG); **fetching the topojson from a CDN** (rejected — CSP + the ISP SNI-block; bundle it).
- Consequences: Overview First Load JS stayed **153 kB** (three.js/d3 are in separate lazy chunks, verified against the `next build` route table), so the LCP budget holds. The orb never runs on phones or for reduced-motion users. New rule of thumb (see Lessons): a heavy library is only "free" if it's both dynamically imported AND its mount is gated to when it's worth it. Trade-off: the hero is fully interactive only on desktop after idle; everywhere else it's the (still on-brand) poster.

## ADR-019: «Apple Liquid Glass» — a neutral, monochrome, Material-based design system
- Date: 2026-07-15
- Status: accepted (supersedes the ADR-017 dark-fintech palette and the intermediate Figma "Violet Aurora" retint)
- Context: The design language churned twice in two days (dark-fintech electric-blue → Figma "Violet Aurora"). The owner then gave a firm, final brief: he wants the **authentic Apple look** — transparent/frosted containers and buttons ("like glass/plastic"), Apple's own base colors and design system, and **explicitly no purple, no blue, no vivid colors**. This is a taste decision, not a technical one, but it needs to be pinned so it stops drifting.
- Decision: Adopt **«Apple Liquid Glass»** (documented as a binding master prompt in `docs/APPLE_GLASS_PROMPT.md`): a **neutral, monochrome** system built on Apple's System Colors + **Materials/Vibrancy**. Surfaces are translucent white Materials (`backdrop-filter: blur+saturate` + specular inset highlight + light edge + soft neutral shadow), not solid fills; the accent is **silver/graphite** (no brand hue); the only chromatic colors are Apple's **semantics (green/amber/red) reserved strictly for status**. Dark "Graphite" (`#0A0A0B` canvas) is default; light "Frost" (white panels on `#F2F2F7`) toggles via `[data-theme='light']`. Implemented as a one-block token swap in `globals.css` (so all screens inherit) + a Material `.card`; charts use a grayscale series ramp; the colored 🎬 emoji became a monochrome Lucide `Clapperboard`. Same system applied to `uwumat9-site`.
- Alternatives considered: **Keep Violet Aurora / a brand hue** (rejected — the owner explicitly forbade vivid colors); **use Apple's systemBlue accent** (rejected — "no blue"; the monochrome graphite/white accent is the honest neutral Apple look, e.g. "Sign in with Apple" buttons); **solid neutral surfaces instead of Materials** (rejected — the whole point is the glass/vibrancy feel); **a heavier component-by-component rewrite** (deferred — the token-block + `.card` Material approach flips the whole app at once; per-screen `bg-white/5` overlay polish and Material inputs/sheets are follow-ups).
- Consequences: One neutral source of truth; adding/altering color goes through the Apple tokens only (no ad-hoc hex). Materials require `backdrop-filter`, so solid fallbacks are provided for unsupported browsers and `prefers-reduced-transparency`. Because everything reads the token block, the earlier churn is now cheap to reverse or evolve. Follow-ups: light-mode hover overlays per screen, Materialize inputs/segmented controls, sheet/popover chrome pass. Supersedes ADR-017's palette (structure/data-viz kit remain).

## ADR-020: Photographic wallpaper + animated Aurora backdrop so the Materials refract real light
- Date: 2026-07-15
- Status: accepted (extends ADR-019)
- Context: A frosted-glass system needs *content behind the glass* to look like glass — over a flat near-black canvas the `.card` Materials read as plain dark panels, so the whole point of the Liquid-Glass direction was invisible. The owner asked to put a real image behind everything, then to add the React Bits `<Aurora />` (WebGL) component for a living backdrop. The tension: this reintroduces color, which ADR-019 forbids for UI chrome.
- Decision: Add a **backdrop stack** whose colors come from *content*, not chrome (exactly how Apple's Liquid Glass refracts a wallpaper): (1) a muted **liquid-marble wallpaper** `bg.jpg` (downscaled 7000px→2560px, ~418 KB) as a fixed `body::before` layer + a theme-aware **scrim** (dark in Graphite, light in Frost) that keeps text AA-legible; (2) the **`<Aurora />`** component, adapted JS→TSX with typed props, rendered as an animated layer above the marble with **neutral silver-teal** stops (never the vivid default). Layering: marble `z-index:-3`, aurora `-2`, content above; aurora is `opacity-70 mix-blend-screen` + a bottom fade mask. The chrome (tokens, cards, buttons) stays 100% neutral per ADR-019 — the palette rule is unchanged; color is allowed only as *refracted wallpaper behind glass*, never as a UI fill.
- Alternatives considered: **Static wallpaper only** (simpler, zero GPU — kept as the base + fallback, but the owner wanted motion); **run Aurora always/on all devices** (rejected — continuous full-screen WebGL is a battery/LCP cost; gated to desktop + post-idle + visible-tab, mirroring the ADR-018 hero-orb policy); **a colored aurora** (rejected — violates ADR-019; neutral silver-teal keeps it on-palette); **CSS-only animated gradient** (rejected — can't match the shader's organic curtains; `ogl` is tiny and lazily chunked so it's affordable). `ogl` was chosen because the component ships on it and it's ~1/10th of three.js.
- Consequences: The glass finally reads as glass in both themes. `ogl` adds a dependency but stays out of the initial bundle (`next/dynamic ssr:false`) — Overview First Load JS held at **153 kB**. Two WebGL contexts now exist (hero orb + aurora), both desktop/idle-gated and reduced-motion-off, so mobile and accessibility users pay nothing. The marble/scrim is the guaranteed zero-JS base. Follow-up: the static `uwumat9-site` gets the marble via CSS today; porting the animated aurora there needs a vanilla-JS build of the shader (optional).

## ADR-021: User-facing Appearance controls (transparency multiplier + background) via CSS variables
- Date: 2026-07-15
- Status: accepted (extends ADR-019/020)
- Context: The owner wanted to *tune* the design themselves — one control for the overall glass transparency "at the same ratio", plus the ability to switch the background between the animated aurora and a custom image from their device. None of this was adjustable (alphas were hardcoded per theme).
- Decision: Expose the look through **CSS custom properties** driven by a persisted `AppearanceContext`, surfaced in a sidebar panel («المظهر»). (a) **Transparency** = a single scalar `--glass` (0.3–1.6, default 1); every Material alpha is `calc(base * var(--glass))`, so one knob scales the whole app in proportion. Crucially the per-theme values are set on the *base* vars, not the derived `-a` vars — CSS `var()` substitution is lazy (resolved at use), so the light-theme base override and the runtime `--glass` compose correctly without duplicating the calc per theme. Sidebar/topbar were moved onto a `.surface-chrome` class so they scale too (otherwise "whole-app transparency" would miss the bars). (b) **Background** = a `data-bg` attribute (`aurora`/`image`/`solid`) on `<html>`; `body::before` swaps the scrim/photo per mode and `AuroraBackdrop` only mounts the WebGL in `aurora` mode. (c) **Custom image** = read in-browser, downscaled + JPEG-recompressed on a canvas (~160 KB) to a `data:` URL stored in localStorage and applied via `--app-bg-image`. All values are applied **pre-paint** by the same inline script that sets the theme (no flash); `<html>` carries `suppressHydrationWarning` for those intentional pre-hydration attributes.
- Alternatives considered: **A backend/DB-persisted setting** (rejected for now — this is a per-device visual preference, localStorage is the right store; can promote to the profile later if it must sync); **storing the uploaded image in IndexedDB/R2** (rejected — downscaling to ~160 KB fits localStorage's ~5 MB cap comfortably; a hard 3.5 MB guard rejects oversized results); **per-surface opacity controls** (rejected — the owner asked for one proportional knob, which is simpler and keeps the design coherent); **a Tailwind-only approach** (rejected — the multiplier needs `calc()` on custom-property alphas, which the token/`.card` layer already uses).
- Consequences: The design is now live-tunable and persists per device, with no measurable bundle cost (panel is trivial; all heavy lifting is CSS vars). The `calc(base × --glass)` pattern is the new way to add any theme-scalable alpha. Risk: very low `--glass` (max transparency) over a busy custom image can dip text contrast on the rare non-glass surface — bounded by the 0.3 floor and the fact that content sits on Materials. If appearance ever needs to sync across devices, lift `AppearanceContext` to a server-persisted profile field.

## ADR-022: Light Pillar as the single app-wide backdrop; Aurora retired; Appearance gated to admin
- Date: 2026-07-15
- Status: accepted (supersedes ADR-020's Aurora/marble backdrop; extends ADR-019/021)
- Context: The owner picked the React Bits `<LightPillar />` (a raymarched violet→pink light-beam WebGL effect) as THE background for everything — dashboard, landing, login, and the static marketing site — and asked to (a) drop the Aurora effect and the current marble image, (b) make the containers transparent so the glass really shows over the pillar, and (c) restrict the Appearance controls to the admin account `hawser122@gmail.com`.
- Decision: Adopt LightPillar as the unified backdrop. In the Next app it's a typed TSX component behind the same LCP-safe island as the other WebGL (three via `next/dynamic ssr:false`; mount only desktop + not-reduced-motion + post-idle; unmount on hidden tab; a CSS poster + scrim always paint). It's rendered on the dashboard (driven by the `pillar` background mode), the landing, and the login. **Aurora is deleted** (files + the `ogl` dep + the `aurora` mode) — one backdrop system, not two. The **marble is no longer a default** — it survives only as the `image` mode's default picture. Opaque containers were converted to glass (`.card` Materials, `.surface-chrome` bars, translucent hero) so the beam shows through. The **static site** gets a hand-written **vanilla three.js port** of the shader (`light-pillar.js`) with `three.module.min.js` **vendored locally** (no CDN) and a CSS poster fallback. The **Appearance panel** is rendered only when the server-resolved email equals the admin address (`isAdmin` passed layout → sidebar); every user still *gets* the pillar (the provider runs for all), only the controls are gated.
- Alternatives considered: **Keep both Aurora and Pillar as selectable modes** (rejected — the owner wanted one unified look; two WebGL backdrop systems is dead weight, and "prefer deletion"); **CDN-load three on the static site** (rejected — vendoring keeps it self-contained and CDN-outage-proof, at the cost of a 675 KB asset that loads deferred and only on desktop); **a CSS-only pillar approximation on the static site** (rejected — wouldn't match the shader; the CSS poster is only the fallback); **gate Appearance by a DB role flag** (deferred — a hardcoded admin email is enough for a single-admin tool now; promote to a role column when there are more admins); **client-side email check for the gate** (rejected — the email is resolved server-side in the layout, so the panel never ships to non-admins). The vivid pillar does not violate ADR-019's "neutral chrome" rule: per ADR-020 the colour is *refracted wallpaper behind glass*, never a UI fill — the tokens/cards/buttons stay neutral.
- Consequences: One backdrop system across the whole product; `ogl` is gone. `three` now powers both the hero orb and the pillar (both gated). Overview First Load JS held at **153 kB** (three/pillar are lazy chunks). The static site carries a 675 KB vendored `three` (deferred, desktop-only) — a real weight on that otherwise-tiny site, accepted for visual parity; revisit if the TikTok reviewers' load time matters. Container transparency is now a maintained invariant: new panels must use `.card`/`.surface-chrome` (translucent), never opaque `bg-card`/`bg-surface`, or the pillar won't show. Follow-up: if perf on low-end desktops suffers with two WebGL contexts on Overview, drop the hero orb when the pillar is active.

## ADR-023: Pillar tuned to the React Bits reference; app-wide glass sweep with an overlay-blur contract
- Date: 2026-07-15
- Status: accepted (extends ADR-022)
- Context: After ADR-022 the owner reported the pillar "wasn't exactly like React Bits" and pasted the canonical source + usage. The gap was **not** the shader (byte-identical) but the **props**: the reference usage tilts the beam `pillarRotation={25}`, uses `glowAmount={0.002}` and `quality="high"`, while our backdrop passed none of those (straight vertical beam, medium quality). Worse, the **static-site port was missing the pillar-rotation math entirely** — no `uPillarRot*` uniforms, no UV-rotation line — so `pillarRotation` was silently a no-op there. The owner also asked to (a) put the pillar behind EVERY dashboard sub-page and increase transparency across all containers, and (b) make overlays blur the layer beneath with the blur ending at the overlay's own edges.
- Decision: (1) **Match the reference** — the `<LightPillarBackdrop>` now passes the exact React Bits usage props (`topColor #5227FF`, `bottomColor #FF9FFC`, `intensity 1`, `rotationSpeed 0.3`, `glowAmount 0.002`, `pillarWidth 3`, `pillarHeight 0.4`, `noiseIntensity 0.5`, **`pillarRotation 25`**, `mixBlendMode "screen"`, **`quality "high"`**), and the CSS poster is a 25°-tilted screen-blended beam to match pre-mount/fallback. (2) **Rewrote the static-site `light-pillar.js`** as a faithful port WITH the pillar-rotation uniforms + quality auto-downgrade, kept in lock-step with the TSX (a header comment says so); its CSS poster is a 25°-tilted `::before`. (3) **Two new Material utilities** in `globals.css`: `.overlay-glass` (for menus/popovers/drawers/sheets — a denser glass that, paired with `rounded-* + overflow-hidden`, makes `backdrop-filter` blur the layer beneath and CLIP at the panel's own rounded edges — exactly the requested behavior, native to the platform) and `.input-glass` (translucent replacement for opaque `bg-surface` form controls). (4) **Raised base transparency** (dark `--mat-fill-base` 0.06→0.045, `--surface-base` 0.72→0.55) so the beam reads through cards and bars. (5) **App-wide glass sweep** (run as a 9-agent parallel workflow + verifier): every opaque `bg-card`/`bg-surface` panel → `.card` or `.overlay-glass`; every opaque form control → `.input-glass`; nested sub-tiles → `bg-white/5`; standalone full-screen fallbacks (setup-notice, login Suspense) deliberately KEPT solid `bg-bg`. (6) Wired the **React Bits shadcn registry** (`app/components.json` `registries["@react-bits"]`) + the **shadcn MCP** (`.mcp.json`) so future React Bits components resolve via `npx shadcn add @react-bits/*`.
- Alternatives considered: **Re-pull LightPillar via the shadcn registry instead of hand-fixing** (rejected — our TSX port is already the same shader; only props/CSS differed, a smaller change than re-integrating and re-typing a JS import); **a single global overlay wrapper component** (rejected — the blur-clip behavior is pure CSS via `backdrop-filter + overflow-hidden`; a utility class composes with existing panels without a structural refactor); **push transparency even higher** (deferred — the owner can still crank it live via the admin `--glass` slider, so the *base* stays legible and the knob covers "more"); **deploy the dashboard on Cloudflare Pages as the owner assumed** (rejected as impossible — see below; the dashboard is a stateful Next server app, documented in `docs/deployment.md`).
- Consequences: The pillar now visually matches React Bits on all surfaces (verified: landing, login, static site all render the tilted beam behind glass, 0 console errors; typecheck + clean build green; Overview still 153 kB). Container transparency is a firmer invariant — floating layers must be `.overlay-glass` + `rounded-* overflow-hidden`, controls `.input-glass`. A separate deployment reality-check was written: **Cloudflare Pages hosts only the static `uwumat9-site`; the dashboard must run on the VPS (Docker + Caddy, infra already in-repo) or Vercel** — the owner's "upload the dashboard to Cloudflare like the site" plan can't work for a server app.

## ADR-024: Side Rays replaces Light Pillar as the app-wide backdrop; full static marketing site
- Date: 2026-07-15
- Status: accepted (supersedes ADR-022/023's Light Pillar backdrop for the app + static site)
- Context: The owner reported the Light Pillar still wasn't the look they wanted and chose the React Bits `<SideRays />` component instead — animated corner-origin light rays — as the background for the WHOLE project (dashboard + landing + login + static site), with React Bits' **default colors** (yellow `#EAB308` + blue `#96c8ff`, origin top-right). They also asked to build the many missing static marketing/legal pages (about, pricing, features, faq, contact, partners, careers, tools, acceptable-use). Separately they instructed: **stop using Playwright / screenshot-after-edit verification** (token waste) — verify via typecheck + build only.
- Decision: (1) **Adopt SideRays app-wide.** In the Next app it's a typed TSX port of the React Bits shader (`components/side-rays/side-rays.tsx`) using **`ogl`** (reinstalled — the same lib we'd removed with Aurora), behind the same LCP-safe island as before (`side-rays-backdrop.tsx`: ogl via `next/dynamic ssr:false`; mount only desktop + not-reduced-motion + post-idle; unmount on hidden tab; CSS poster + scrim always paint). **Light Pillar deleted entirely** (`components/light-pillar/` removed; swapped out of app-backdrop, landing, login; comments/labels updated — one backdrop system, not two). The Appearance `bgMode` value `'pillar'` is KEPT as the literal for "animated WebGL background" mode to avoid churning the stored preference; it now drives SideRays. (2) **Static site** gets a **self-contained vanilla-WebGL** port (`side-rays.js`) — raw WebGL, no ogl/three dependency, since the static site has no bundler; this let us **delete the 691 KB vendored `three.module.min.js`** (site 1.2M → 0.5M). (3) **Built 9 professional static pages** on the shared glass shell via a 9-agent parallel workflow + a verifier (0 violations); **unified the nav (6 links) + a 3-column footer across all 12 pages**; added `_redirects` for Cloudflare clean URLs.
- Alternatives considered: **Vendor the whole `ogl/src` ESM tree for the static site** (rejected — multi-file ESM with cross-imports; a dependency-free raw-WebGL port of the single shader is smaller and simpler for a no-bundler site, and drops the 691 KB three vendor entirely); **retune SideRays to neutral silver/violet to match the Apple palette** (rejected — the owner explicitly chose the React Bits default yellow+blue; per ADR-020 the vivid backdrop is *wallpaper behind glass*, chrome stays neutral, so the rule holds); **keep Light Pillar selectable alongside SideRays** (rejected — "prefer deletion"; one unified backdrop). **Verification via Playwright** (dropped at the owner's instruction — now typecheck + `next build` only).
- Consequences: One backdrop system (SideRays) across the whole product; `ogl` is back (powers SideRays), `three` still powers the hero orb. Overview First Load JS held at **153 kB** (ogl is a lazy chunk). The static site is **~0.5 MB** (down from 1.2 MB) and now a complete 12-page marketing site. The container-transparency invariant from ADR-023 stands. The dashboard-vs-static deployment split (ADR-023 / `GO_LIVE.md`) is unchanged — the owner's `dashboard.uwumat9.com` 404 is just the not-yet-deployed subdomain, not a code fault. Verification norm going forward: **no Playwright/screenshots — typecheck + build.**

## ADR-025: Dashboard runs behind the VPS's existing Traefik (Caddy removed), not its own reverse proxy
- Date: 2026-07-15
- Status: accepted (revises the Docker+Caddy deployment path from ADR-023 / `docs/deployment.md`)
- Context: Time to actually deploy the dashboard to production on `dashboard.uwumat9.com`. The plan (ADR-023) was the in-repo **Docker + Caddy** stack on the VPS (`srv1818288.hstgr.cloud`). But that box **already runs Traefik** (from the n8n stack) bound to ports **80/443** — so `docker compose up` with Caddy failed immediately with **"port 80 already allocated"**. Two reverse proxies cannot both own the HTTP/S ports. Also surfaced during the deploy: Hostinger's box answers `curl ifconfig.me` with an **IPv6** address (a DNS A-record needs IPv4 → use `curl -s -4 ifconfig.me` = `76.13.3.213`); the slim Alpine runtime image has **no `wget`/`curl`** (so in-container health probes must use `node -e "fetch(...)"`, matching the Docker healthcheck); and **pasting** into the Hostinger Browser Terminal injects bracketed-paste artifacts that corrupt commands (type by hand).
- Decision: **Do not run our own Caddy. Make the dashboard a Traefik backend on the existing proxy.** `docker-compose.yml` rewritten: (1) the Caddy service is removed; (2) the `web` service **joins Traefik's network** — declared in compose as `edge: { external: true, name: n8n_default }` — so Traefik can reach it; (3) `web` declares **Traefik labels**: `traefik.enable=true`, `traefik.docker.network=n8n_default`, router `rule=Host(\`dashboard.uwumat9.com\`)`, `entrypoints=web,websecure`, `tls=true` + `tls.certresolver=mytlschallenge` (the **same** Let's Encrypt resolver n8n already uses), and `services.rf-dashboard.loadbalancer.server.port=3000`. The app only `expose`s 3000 (no host port publish). DNS: `dashboard` A → `76.13.3.213`, **DNS-only** so Traefik can complete the ACME HTTP-01 challenge. Supabase URL Config updated (Site URL + `/auth/callback`) for the new origin.
- Alternatives considered: **Stop Traefik and run Caddy instead** (rejected — Traefik is n8n's live proxy; killing it takes down n8n and its OAuth callback). **Run Caddy on alternate ports behind Traefik** (rejected — pointless double-proxy, double certs, more moving parts). **Publish port 3000 to the host and point Traefik at `host.docker.internal:3000`** (rejected — joining the Docker network is cleaner, keeps the app unexposed to the host, and is the idiomatic Traefik pattern). **Deploy on Vercel instead** (rejected for now — the owner chose the VPS; co-locating with n8n keeps latency low and avoids a second platform; Vercel stays a documented fallback).
- Consequences: One reverse proxy (Traefik) fronts **both** n8n and the dashboard, with one shared Let's Encrypt resolver — simpler and conflict-free. The dashboard is LIVE at `https://dashboard.uwumat9.com` (verified `Up (healthy)`, on `n8n_default`, health JSON OK, opens in the browser). `docs/deployment.md` / `DEPLOY_DASHBOARD_STEPS.md` still mention Caddy in places and should be reconciled to the Traefik reality (tech debt). The production `.env` lives only on the VPS (untracked). **Immediate security follow-up: rotate the secrets the owner pasted in deploy screenshots** (Supabase service-role key, `TOKEN_ENCRYPTION_KEY`); note that rotating `TOKEN_ENCRYPTION_KEY` invalidates everything already encrypted in `org_secrets` (re-seed required).
