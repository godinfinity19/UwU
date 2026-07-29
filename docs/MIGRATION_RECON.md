# Migration Recon — read-only survey of this repo before a design-system transplant

> **Purpose.** Another agent is preparing to transplant a finished Next.js 14 / Arabic-RTL
> design system (~120 files, ~1 MB) into this project. This document is the exact picture
> of what is already here, so that work can be planned rather than guessed.
>
> **Status:** handoff artifact, not one of the canonical docs listed in `CLAUDE.md §11`.
> It is a snapshot — it goes stale the moment the migration starts.
>
> **Date:** 2026-07-29 · **Branch:** `main` · **Method:** read-only inspection of the repo.

---

## Disclosures

1. **Nothing in the repo was changed to produce this report.** `npm run typecheck` and
   `npm run lint` were run (both explicitly required by §1.9). `typecheck` has
   `incremental: true`, so it refreshes `app/tsconfig.tsbuildinfo` — a gitignored build
   artifact. `next build` was **not** run.
2. **The working tree was already dirty** when the survey started, from earlier work in the
   same session: `CHANGELOG.md` and `CLAUDE.md` modified, `docs/PRD.md` new. Documentation
   only, unrelated to this survey.
3. The §4 class analyzer was written to a session scratchpad **outside the repo**. Four bugs
   were found and fixed in it mid-run (regex alternation order, unstripped `/opacity`
   modifiers, core utilities misread as colours, `text-*` being size-or-colour). All numbers
   below are post-fix.

---

## CONTEXT — what is about to land

A finished Next.js 14 App Router design system, Arabic/RTL, ~120 files / ~1 MB.
A **coupled** system, not a component drop: the public landing page is built out of the
dashboard's own component library, by design.

| Area | Files | What it is |
|---|---|---|
| `tailwind.config.ts` | 1 | Design tokens. **Replaces** several theme scales — see §4 |
| `app/globals.css` | 1 (32 KB) | Layers, patterns, textures, reduced-motion rules |
| `app/layout.tsx` | 1 | Root layout: font, `dir`/`lang` from cookie, one inline script |
| `components/ui/` | 19 | `Button` `Card` `Icon` `Pill` `charts/*` |
| `components/motion/` | 6 | `Reveal` `CountUp` `Spotlight` `reduce` `ScrollProgress` `ParallaxPoster` |
| `components/shell/` | 8 | `Topbar` `Sidebar` and shell furniture |
| `lib/` | 16 | `cn` `prefs` `motion` `format` `i18n` `messages` `store` `nav` … |
| `app/_site/` | 13 | The public landing page |
| `app/(app)/` | 26 | Dashboard routes |
| `app/(auth)/` | 5 | `login` `signup` `forgot` |

**Target routing after the migration:**

- `uwumat9.com/` → the landing page
- `uwumat9.com/signup`, `/login`, `/forgot` → auth pages
- `dashboard.uwumat9.com/*` → the dashboard (**a separate subdomain**)

**Incoming runtime:** Next 14.2.18 · React 18.3.1 · Tailwind 3.4.15 · framer-motion 11.11.17 ·
recharts 2.13.3 · zod 3.23.8 · TypeScript 5.6.3 · Node ≥ 20.

---

# §1 · Identity and build

## 1.1 Repo root and git state

Root: `E:\n8n ERP ZAC CODES`. Git repo: yes.

```
$ git rev-parse --abbrev-ref HEAD
main

$ git status --short
 M CHANGELOG.md
 M CLAUDE.md
?? docs/PRD.md
```

## 1.2 package.json (verbatim, complete)

⚠️ **This is a monorepo — the Next.js app is NOT at the repo root.** There are two
`package.json` files.

```json
// e:\n8n ERP ZAC CODES\package.json  (root — orchestrator only)
{
  "name": "reels-factory",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "Reels Factory — Content Automation Command Center (monorepo root).",
  "engines": {
    "node": ">=20"
  },
  "scripts": {
    "setup": "npm --prefix app install",
    "dev": "npm --prefix app run dev",
    "build": "npm --prefix app run build",
    "start": "npm --prefix app run start",
    "lint": "npm --prefix app run lint",
    "typecheck": "npm --prefix app run typecheck",
    "docker:up": "docker compose up -d --build",
    "docker:down": "docker compose down"
  }
}
```

```json
// e:\n8n ERP ZAC CODES\app\package.json  (the actual Next.js project)
{
  "name": "reels-factory-web",
  "version": "0.1.0",
  "private": true,
  "description": "Reels Factory — Content Automation Command Center (Next.js web app).",
  "engines": {
    "node": ">=18.17"
  },
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "next lint",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@react-three/fiber": "8.17.10",
    "@supabase/ssr": "0.5.2",
    "@supabase/supabase-js": "2.45.6",
    "clsx": "2.1.1",
    "d3-geo": "3.1.1",
    "framer-motion": "11.15.0",
    "lucide-react": "0.454.0",
    "next": "14.2.35",
    "react": "18.3.1",
    "react-dom": "18.3.1",
    "recharts": "2.13.3",
    "tailwind-merge": "2.5.4",
    "three": "0.170.0",
    "topojson-client": "3.1.0",
    "undici": "6.20.1",
    "world-atlas": "2.0.2",
    "zod": "3.23.8"
  },
  "devDependencies": {
    "@types/d3-geo": "3.1.0",
    "@types/node": "20.17.6",
    "@types/react": "18.3.12",
    "@types/react-dom": "18.3.1",
    "@types/three": "0.170.0",
    "@types/topojson-client": "3.1.5",
    "autoprefixer": "10.4.20",
    "eslint": "8.57.1",
    "eslint-config-next": "14.2.35",
    "postcss": "8.4.49",
    "tailwindcss": "3.4.15",
    "typescript": "5.6.3"
  }
}
```

**Version deltas vs. the incoming runtime** (all minor, none breaking):

| Package | Here | Incoming |
|---|---|---|
| next | **14.2.35** | 14.2.18 |
| framer-motion | **11.15.0** | 11.11.17 |
| react / recharts / zod / typescript / tailwind | 18.3.1 / 2.13.3 / 3.23.8 / 5.6.3 / 3.4.15 | identical |

## 1.3 Lockfile and toolchain

`app/package-lock.json` (253 KB) — npm. Also `.kilo/package-lock.json` (14 KB, tool cache,
ignore). No yarn/pnpm/bun lockfile.

```
$ node -v
v24.18.0
$ npm -v
11.16.0
```

⚠️ Node **24** locally vs. `engines: node >=20` and the Docker image. Not a blocker, worth knowing.

## 1.4 Framework and router

**Next.js 14.2.35 · App Router.** `app/src/app/` with `layout.tsx`. No `pages/` directory
anywhere. Uses the `src/` convention, so the App Router root is **`app/src/app/`** — i.e.
`<repo>/app/src/app/`.

> ⚠️ **Path-shape mismatch with the incoming brief.** The brief names `app/globals.css`,
> `app/layout.tsx`, `components/ui/`, `lib/`, `app/(app)/`. Here those are
> `app/src/app/globals.css`, `app/src/app/layout.tsx`, `app/src/components/`,
> `app/src/lib/`. **Every incoming path needs an `app/src/` prefix.**

## 1.5 next.config.mjs (verbatim)

```javascript
// e:\n8n ERP ZAC CODES\app\next.config.mjs
/** @type {import('next').NextConfig} */

// Security headers applied to every response (professional hardening, §8/§9).
const ContentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  // Clip thumbnails load from the active storage backend (Cloudflare R2 / Supabase);
  // platform-insight thumbnails come from YouTube/Meta CDNs.
  "img-src 'self' data: blob: https://*.supabase.co https://*.r2.cloudflarestorage.com https://*.ytimg.com https://*.fbcdn.net https://*.cdninstagram.com",
  // 9:16 clip previews are streamed from the private bucket via signed URLs (R2/Supabase).
  "media-src 'self' blob: https://*.supabase.co https://*.r2.cloudflarestorage.com",
  "font-src 'self' https://fonts.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  // Next injects inline bootstrap scripts; 'unsafe-eval' is needed in dev/HMR.
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  // Browser only talks to same-origin; Supabase kept for signed-URL media + APIs.
  "connect-src 'self' https://*.supabase.co",
].join('; ')

const securityHeaders = [
  { key: 'Content-Security-Policy', value: ContentSecurityPolicy },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
]

const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
}

export default nextConfig
```

> ⚠️ **`form-action 'self'` and `frame-ancestors 'none'`** are live. If the incoming auth
> pages post cross-origin (apex → subdomain), CSP will block it. **`font-src`/`style-src`
> only allow Google Fonts** — a self-hosted `@font-face` or `next/font` needs no change,
> but a *different* CDN would be blocked.

## 1.6 tsconfig.json (verbatim)

```json
// e:\n8n ERP ZAC CODES\app\tsconfig.json  (the one Next uses)
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "forceConsistentCasingInFileNames": true,
    "plugins": [{ "name": "next" }],
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

- **`@/*` resolves to `app/src/*`.** So `@/components/ui` → `app/src/components/ui`. The
  incoming system's `@/components/ui/…` imports will resolve correctly *provided* files land
  under `app/src/`.
- **`strict: true`** — plus `noUncheckedIndexedAccess` and `noImplicitOverride`, which are
  stricter than default. Incoming code that indexes arrays/records without a `?` guard
  **will fail typecheck here**.

There is also a **root** `tsconfig.json` (unused by Next, covers `scripts/` and
`*.config.*`) that is stricter still — `exactOptionalPropertyTypes`, `noUnusedLocals`,
`noUnusedParameters`, `verbatimModuleSyntax`, `noImplicitReturns`. It does not apply to `app/`.

## 1.7 TypeScript vs JavaScript

**TypeScript, effectively pure.**

| Ext | Tracked count |
|---|---|
| `.tsx` | 86 |
| `.ts` | 79 |
| `.jsx` | 0 |
| `.js` | 1 (`commitlint.config.js`, 13 lines) |
| `.mjs` | 14 (build/deploy tooling + media-worker, all outside `app/`) |

`app/src` = 164 `.ts`/`.tsx` files. `allowJs: false`.

## 1.8 postcss / eslint (verbatim)

```javascript
// e:\n8n ERP ZAC CODES\app\postcss.config.mjs
/** @type {import('postcss-load-config').Config} */
export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
}
```

```json
// e:\n8n ERP ZAC CODES\app\.eslintrc.json   ← the one `npm run lint` uses
{
  "extends": "next/core-web-vitals",
  "rules": {
    "no-console": ["warn", { "allow": ["warn", "error"] }]
  }
}
```

```javascript
// e:\n8n ERP ZAC CODES\eslint.config.mjs   ← root flat config, NOT used by `next lint`
// @ts-check
// ESLint flat config (modern standard). See DECISIONS.md ADR-005.
// Dependencies are installed in the build session; this config is the contract.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: ['node_modules', 'dist', 'build', '.next', 'out', 'coverage'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-function-return-type': [
        'warn',
        { allowExpressions: true, allowTypedFunctionExpressions: true },
      ],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },
)
```

> ⚠️ **Two competing ESLint configs.** The root flat config is dead in practice (its deps —
> `@eslint/js`, `typescript-eslint` — are not in either `package.json`, and `next lint` reads
> `app/.eslintrc.json`). Half-finished migration; noted again in §10.7.

## 1.9 Does it build clean? — YES. Zero pre-existing failures.

```
$ npm --prefix app run typecheck
> reels-factory-web@0.1.0 typecheck
> tsc --noEmit
(no output — success)

$ npm --prefix app run lint
> reels-factory-web@0.1.0 lint
> next lint
✔ No ESLint warnings or errors
```

`next build` was **not** run.

## 1.10 Deployment target and CI

**Docker on a VPS**, behind the n8n stack's existing Traefik. **No CI whatsoever** — no
`.github/` directory. No `vercel.json` for the app (only one for the separate static site).

```yaml
# e:\n8n ERP ZAC CODES\docker-compose.yml
name: reels-factory

services:
  web:
    build:
      context: ./app
      dockerfile: Dockerfile
      args:
        # NEXT_PUBLIC_* must be present at build time (Next inlines them).
        NEXT_PUBLIC_SUPABASE_URL: ${NEXT_PUBLIC_SUPABASE_URL}
        NEXT_PUBLIC_SUPABASE_ANON_KEY: ${NEXT_PUBLIC_SUPABASE_ANON_KEY}
    restart: unless-stopped
    env_file: .env
    environment:
      NODE_ENV: production
    expose:
      - '3000'
    healthcheck:
      test:
        - CMD
        - node
        - -e
        - "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 20s
    networks: [rf, edge]
    labels:
      - 'traefik.enable=true'
      - 'traefik.docker.network=n8n_default'
      # Route dashboard.uwumat9.com → this container's port 3000.
      - 'traefik.http.routers.rf-dashboard.rule=Host(`dashboard.uwumat9.com`)'
      - 'traefik.http.routers.rf-dashboard.entrypoints=web,websecure'
      - 'traefik.http.routers.rf-dashboard.tls=true'
      - 'traefik.http.routers.rf-dashboard.tls.certresolver=mytlschallenge'
      - 'traefik.http.services.rf-dashboard.loadbalancer.server.port=3000'

networks:
  rf:
    driver: bridge
  edge:
    external: true
    name: n8n_default
```

🔴 **Directly relevant to the subdomain split: the Traefik router rule is
``Host(`dashboard.uwumat9.com`)`` only.** The apex `uwumat9.com` is **not** routed to this
container — it is served by Cloudflare Pages from the separate `uwumat9-site/` static site.
So "landing + auth on the apex, dashboard on the subdomain" is **not** a routing change
inside one Next app; it currently spans **two different deployments on two different hosts**.
See §7.3 and §10.6.

Deploy is `scripts/deploy.ps1` → `scp` → `scripts/remote-deploy.sh` →
`docker compose up -d --build web`. `Caddyfile` is tracked but dead (superseded by Traefik).

---

# §2 · The full file tree

## 2.1 All 242 tracked files

```
.claude/settings.local.json
.editorconfig
.env.example
.gitattributes
.gitignore
.kilo/kilo.jsonc
.mcp.json
.nvmrc
.prettierignore
.prettierrc
app/.dockerignore
app/.env.example
app/.eslintrc.json
app/.gitignore
app/components.json
app/Dockerfile
app/Dockerfile.dev
app/next.config.mjs
app/package.json
app/package-lock.json
app/postcss.config.mjs
app/public/bg.jpg
app/src/app/(auth)/login/actions.ts
app/src/app/(auth)/login/login-form.tsx
app/src/app/(auth)/login/page.tsx
app/src/app/(dashboard)/analytics/page.tsx
app/src/app/(dashboard)/analytics/top-clips-table.tsx
app/src/app/(dashboard)/assistant/page.tsx
app/src/app/(dashboard)/calendar/page.tsx
app/src/app/(dashboard)/connections/actions.ts
app/src/app/(dashboard)/connections/n8n-connect-form.tsx
app/src/app/(dashboard)/connections/oauth-actions.ts
app/src/app/(dashboard)/connections/page.tsx
app/src/app/(dashboard)/connections/platform-actions.ts
app/src/app/(dashboard)/content/content-library.tsx
app/src/app/(dashboard)/content/page.tsx
app/src/app/(dashboard)/ideas/[id]/page.tsx
app/src/app/(dashboard)/ideas/page.tsx
app/src/app/(dashboard)/layout.tsx
app/src/app/(dashboard)/loading.tsx
app/src/app/(dashboard)/overview/page.tsx
app/src/app/(dashboard)/pipeline/actions.ts
app/src/app/(dashboard)/pipeline/clip-card.tsx
app/src/app/(dashboard)/pipeline/page.tsx
app/src/app/(dashboard)/pipeline/pipeline-controls.tsx
app/src/app/(dashboard)/profile/actions.ts
app/src/app/(dashboard)/profile/page.tsx
app/src/app/(dashboard)/profile/profile-form.tsx
app/src/app/(dashboard)/settings/actions.ts
app/src/app/(dashboard)/settings/page.tsx
app/src/app/(dashboard)/settings/settings-form.tsx
app/src/app/(dashboard)/studio/[id]/page.tsx
app/src/app/(dashboard)/studio/[id]/source-workflow.tsx
app/src/app/(dashboard)/studio/page.tsx
app/src/app/(dashboard)/studio/source-grid.tsx
app/src/app/(dashboard)/tools/[id]/page.tsx
app/src/app/(dashboard)/tools/page.tsx
app/src/app/api/connections/[platform]/insights/route.ts
app/src/app/api/connections/[platform]/oauth/start/route.ts
app/src/app/api/connections/status/route.ts
app/src/app/api/cron/publish-due/route.ts
app/src/app/api/health/route.ts
app/src/app/api/pipeline/status/route.ts
app/src/app/auth/[platform]/callback/route.ts
app/src/app/auth/callback/route.ts
app/src/app/globals.css
app/src/app/icon.svg
app/src/app/layout.tsx
app/src/app/page.tsx
app/src/components/activity/active-task-card.tsx
app/src/components/activity/activity-centre.tsx
app/src/components/activity/activity-feed.tsx
app/src/components/activity/activity-toasts.tsx
app/src/components/activity/format.tsx
app/src/components/activity/task-visuals.tsx
app/src/components/activity/use-pipeline-status.ts
app/src/components/activity/use-run-announcements.ts
app/src/components/ai-insight-card.tsx
app/src/components/appearance/app-backdrop.tsx
app/src/components/appearance/appearance-context.tsx
app/src/components/appearance/appearance-panel.tsx
app/src/components/appearance/gradient-backdrop.tsx
app/src/components/audience-map/audience-map-card.tsx
app/src/components/audience-map/audience-map-lazy.tsx
app/src/components/audience-map/index.ts
app/src/components/audience-map/world-choropleth.tsx
app/src/components/charts/area-trend.tsx
app/src/components/charts/cost-bar-chart.tsx
app/src/components/charts/donut-chart.tsx
app/src/components/charts/dual-line-chart.tsx
app/src/components/charts/gradient-bars.tsx
app/src/components/charts/index.ts
app/src/components/charts/lazy.tsx
app/src/components/charts/radial-gauge.tsx
app/src/components/charts/theme.ts
app/src/components/clips/clip-edit-modal.tsx
app/src/components/currency-provider.tsx
app/src/components/currency-toggle.tsx
app/src/components/decor/index.ts
app/src/components/decor/reels-mosaic.tsx
app/src/components/decor/sparkline.tsx
app/src/components/hero/hero-orb.tsx
app/src/components/hero/hero-orb-lazy.tsx
app/src/components/hero/hero-section.tsx
app/src/components/hero/index.ts
app/src/components/kpi-card.tsx
app/src/components/marketing/cta.tsx
app/src/components/marketing/ease.ts
app/src/components/marketing/features.tsx
app/src/components/marketing/final-cta.tsx
app/src/components/marketing/footer.tsx
app/src/components/marketing/hero.tsx
app/src/components/marketing/how-it-works.tsx
app/src/components/marketing/index.ts
app/src/components/marketing/nav.tsx
app/src/components/marketing/stats-band.tsx
app/src/components/media/cover-image.tsx
app/src/components/mobile-nav.tsx
app/src/components/motion/page-transition.tsx
app/src/components/motion/primitives.tsx
app/src/components/nav-items.ts
app/src/components/platforms/insights-panel.tsx
app/src/components/platforms/manual-connect-form.tsx
app/src/components/platforms/oauth-connect.tsx
app/src/components/platforms/platform-drawer.tsx
app/src/components/platforms/platform-grid.tsx
app/src/components/platforms/platform-icons.tsx
app/src/components/publishing/publish-modal.tsx
app/src/components/setup-notice.tsx
app/src/components/sidebar.tsx
app/src/components/submit-button.tsx
app/src/components/theme-toggle.tsx
app/src/components/topbar.tsx
app/src/components/ui.tsx
app/src/components/world-clock.tsx
app/src/lib/auth/actions.ts
app/src/lib/constants.ts
app/src/lib/crypto/encryption.ts
app/src/lib/data/audience-geo.ts
app/src/lib/data/clips.ts
app/src/lib/data/connections.ts
app/src/lib/data/org.ts
app/src/lib/data/posts.ts
app/src/lib/data/sources.ts
app/src/lib/env.ts
app/src/lib/errors.ts
app/src/lib/guardrails/policy.ts
app/src/lib/guardrails/rate-limit.ts
app/src/lib/n8n/executions.ts
app/src/lib/n8n/index.ts
app/src/lib/n8n/n8n-pipeline.ts
app/src/lib/n8n/types.ts
app/src/lib/net/resilient-fetch.ts
app/src/lib/oauth/index.ts
app/src/lib/oauth/pkce.ts
app/src/lib/oauth/providers.ts
app/src/lib/oauth/refresh.ts
app/src/lib/oauth/session.ts
app/src/lib/oauth/store.ts
app/src/lib/oauth/types.ts
app/src/lib/pipeline-status/service.ts
app/src/lib/pipeline-status/steps.ts
app/src/lib/pipeline-status/types.ts
app/src/lib/platforms/index.ts
app/src/lib/platforms/insights/best-time.ts
app/src/lib/platforms/insights/facebook.ts
app/src/lib/platforms/insights/index.ts
app/src/lib/platforms/insights/youtube.ts
app/src/lib/platforms/registry.ts
app/src/lib/platforms/status.ts
app/src/lib/platforms/types.ts
app/src/lib/publishing/delete.ts
app/src/lib/publishing/reconcile.ts
app/src/lib/publishing/targets.ts
app/src/lib/secrets/index.ts
app/src/lib/secrets/vault.ts
app/src/lib/storage/object-store.ts
app/src/lib/storage/r2-store.ts
app/src/lib/storage/sigv4.ts
app/src/lib/storage/supabase-store.ts
app/src/lib/supabase/admin.ts
app/src/lib/supabase/client.ts
app/src/lib/supabase/middleware.ts
app/src/lib/supabase/server.ts
app/src/lib/time/zones.ts
app/src/lib/utils.ts
app/src/middleware.ts
app/src/types/db.ts
app/tailwind.config.ts
app/tsconfig.json
apple.design.md
Caddyfile
CHANGELOG.md
CLAUDE.md
commitlint.config.js
DECISIONS.md
docker-compose.dev.yml
docker-compose.yml
docs/agent.md
docs/api.md
docs/MASTER_OVERVIEW.md
docs/PRD_DESIGN_MASTER_PROMPT.md
eslint.config.mjs
Makefile
media-worker/deploy.sh
media-worker/Dockerfile
media-worker/package.json
media-worker/README.md
media-worker/redeploy-worker.sh
media-worker/s3.mjs
media-worker/server.mjs
n8n/README.md
n8n/workflows/.gitkeep
n8n/workflows/build-publish.mjs
n8n/workflows/build-resolver.mjs
n8n/workflows/build-unified.mjs
n8n/workflows/build-workflow.mjs
n8n/workflows/creds.mjs
n8n/workflows/getn8n.mjs
n8n/workflows/README.md
package.json
ROADMAP.md
scripts/deploy.ps1
scripts/dev.sh
scripts/dev-up.ps1
scripts/dev-watch.ps1
scripts/getkey.mjs
scripts/remote-deploy.sh
scripts/seed-tiktok-secrets.mjs
scripts/seed-tiktok-secrets-standalone.mjs
supabase/migrations/0001_schema.sql
supabase/migrations/0002_rls.sql
supabase/migrations/0003_n8n_connections.sql
supabase/migrations/0004_n8n_api_key.sql
supabase/migrations/0005_org_secrets.sql
supabase/migrations/0006_clips_dashboard.sql
supabase/migrations/0007_source_dedup.sql
supabase/migrations/0008_snapchat_platform.sql
supabase/migrations/0009_publish_studio.sql
supabase/README.md
supabase/seed.sql
tsconfig.json
```

**Plus one significant untracked directory:** `uwumat9-site/` (18 files) — gitignored at
`.gitignore:57`.

## 2.2 Totals

**242 tracked files, 1,999,449 bytes (1.91 MB).** That includes `app/package-lock.json`
(253 KB) and `app/public/bg.jpg` (418 KB). Untracked-but-present: `uwumat9-site/` 18 files,
`.kilo/` 3,462 files, `app/node_modules/` 28,708 files. No `.next/`.

## 2.3 Directories whose purpose is not obvious

| Path | What it is |
|---|---|
| `app/` | **The Next.js project.** Not "the App Router directory" — that's `app/src/app/`. |
| `media-worker/` | Standalone Node HTTP service (`yt-dlp` + `ffmpeg`), own Dockerfile, deployed by shell script. Not part of the Next build. |
| `n8n/workflows/` | `.mjs` **builders** that generate + install n8n workflow JSON via the n8n API. Not runtime code. |
| `uwumat9-site/` | **The current public marketing site** — hand-written static HTML/CSS, gitignored, deployed separately to Cloudflare Pages. Directly in scope for §7/§10. |
| `.kilo/` | Kilo AI tool cache. 3,462 files, only `kilo.jsonc` tracked. Ignore. |
| `app/src/components/decor/`, `hero/`, `appearance/` | Visual-only: mosaic, three.js orb, theme/backdrop preference panel. |
| `supabase/` | SQL migrations + seed. Applied manually; no migration runner. |

---

# §3 · Styling

## 3.1 Is Tailwind installed?

**Yes.** `app/package.json` devDependency: `"tailwindcss": "3.4.15"` (exact pin, no caret).

`node_modules/tailwindcss/package.json`: **UNKNOWN** — not opened, to stay within read-only
intent on a 28,708-file tree. Given the exact pin and a committed lockfile, disagreement is
very unlikely; verify with `node -p "require('tailwindcss/package.json').version"` if it matters.

## 3.2 Tailwind config (verbatim, complete)

One config file. No preset, no `extends`.

```typescript
// e:\n8n ERP ZAC CODES\app\tailwind.config.ts
import type { Config } from 'tailwindcss'

/**
 * «Vision UI Dashboard» design language (ADR-035), implemented from the upstream
 * Creative Tim/Simmmple theme files (see globals.css for the source paths).
 *
 * The scales below are overridden rather than extended, the same technique that
 * carried the previous reskin: remapping Tailwind's own `text-*`, `rounded-*`,
 * `shadow-*` and `font-*` steps onto Vision UI's tokens makes ~90 existing UI
 * files conform without touching their call sites, and makes an off-system value
 * hard to write by accident.
 *
 * RTL via logical utilities (ps/pe/ms/me) + dir="rtl". Vision UI ships its own
 * RTL layout upstream, so nothing in the system fights our direction.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Semantic tokens (CSS variables defined in globals.css).
        bg: 'rgb(var(--bg) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        card: 'rgb(var(--card) / <alpha-value>)',
        card2: 'rgb(var(--card-2) / <alpha-value>)',
        tile: 'rgb(var(--tile-dark) / <alpha-value>)',
        border: 'rgb(var(--border) / <alpha-value>)',
        divider: 'rgb(var(--divider) / <alpha-value>)',
        ink: 'rgb(var(--ink) / <alpha-value>)',
        muted: {
          DEFAULT: 'rgb(var(--muted) / <alpha-value>)',
          strong: 'rgb(var(--muted-strong) / <alpha-value>)',
        },
        fg: 'rgb(var(--fg) / <alpha-value>)',
        // Vision UI runs an accent PAIR: info blue (brand) and primary violet.
        // `violet`/`sky` map onto the real second accent rather than aliasing.
        brand: {
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)',
          soft: 'rgb(var(--brand-soft) / <alpha-value>)',
          focus: 'rgb(var(--brand-focus) / <alpha-value>)',
          dark: 'rgb(var(--brand-on-dark) / <alpha-value>)',
          violet: 'rgb(var(--brand-2) / <alpha-value>)',
          sky: 'rgb(var(--brand-3) / <alpha-value>)',
        },
        pop: 'rgb(var(--pop) / <alpha-value>)',
        success: {
          DEFAULT: 'rgb(var(--success) / <alpha-value>)',
          fill: 'rgb(var(--success-fill) / <alpha-value>)',
        },
        warning: {
          DEFAULT: 'rgb(var(--warning) / <alpha-value>)',
          fill: 'rgb(var(--warning-fill) / <alpha-value>)',
        },
        danger: {
          DEFAULT: 'rgb(var(--danger) / <alpha-value>)',
          fill: 'rgb(var(--danger-fill) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      backgroundImage: {
        'gradient-brand': 'var(--gradient-brand)',
        'gradient-info': 'var(--gradient-info)',
        'gradient-card': 'var(--gradient-card)',
        'gradient-menu': 'var(--gradient-menu)',
        'gradient-cover': 'var(--gradient-cover)',
      },
      keyframes: {
        float: {
          '0%, 100%': { translate: '0 0' },
          '50%': { translate: '0 -10px' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        'spin-slow': {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' },
        },
        'pulse-glow': {
          '0%, 100%': { opacity: '0.55' },
          '50%': { opacity: '0.9' },
        },
      },
      animation: {
        float: 'float 6s ease-in-out infinite',
        'float-slow': 'float 9s ease-in-out infinite',
        shimmer: 'shimmer 2.6s linear infinite',
        'spin-slow': 'spin-slow 24s linear infinite',
        'pulse-glow': 'pulse-glow 5s ease-in-out infinite',
      },
    },

    // --- typography.js. Vision UI's ladder, mapped onto Tailwind's step names
    // so existing call sites land on real Vision UI sizes. Body is 16px here
    // (body2), unlike the previous system's 17px.
    fontSize: {
      '2xs': ['10px', { lineHeight: '1.3' }],
      xs: ['12px', { lineHeight: '1.25' }], // caption
      sm: ['14px', { lineHeight: '1.5' }], // button
      base: ['16px', { lineHeight: '1.6' }], // body2 / h6
      lg: ['20px', { lineHeight: '1.625' }], // body1 / subtitle1 / h5
      xl: ['24px', { lineHeight: '1.375' }], // h4
      '2xl': ['30px', { lineHeight: '1.375' }], // h3
      '3xl': ['36px', { lineHeight: '1.3' }], // h2
      '4xl': ['48px', { lineHeight: '1.25' }], // h1 / d5
      '5xl': ['56px', { lineHeight: '1.2' }], // d4
      '6xl': ['64px', { lineHeight: '1.2' }], // d3
    },
    // Vision UI's weight scale is 300/400/500/700 — there is no 600, so
    // `font-semibold` resolves to 500 (its heading weight) rather than
    // reintroducing a step the system does not have. Buttons get their 700 from
    // `.btn-pop`/`.btn-info` themselves.
    fontWeight: {
      light: '300',
      normal: '400',
      medium: '500',
      semibold: '500',
      bold: '700',
      extrabold: '700',
    },

    // --- borders.js
    borderRadius: {
      none: '0px',
      xs: '2px',
      sm: '4px',
      md: '8px',
      DEFAULT: '12px',
      button: '12px',
      lg: '15px',
      xl: '20px',
      '2xl': '24px',
      '3xl': '24px',
      card: '20px', // the Card component's `xl`
      form: '24px', // inputs
      pill: '9999px',
      full: '9999px',
    },

    // --- boxShadows.js
    boxShadow: {
      none: 'none',
      xs: 'var(--shadow-xs)',
      sm: 'var(--shadow-sm)',
      DEFAULT: 'var(--shadow-md)',
      md: 'var(--shadow-md)',
      lg: 'var(--shadow-lg)',
      xl: 'var(--shadow-xl)',
      inner: 'inset 0 1px 2px 0 rgb(0 0 0 / 0.075)',
      card: 'var(--shadow-card)',
      'card-hover': 'var(--shadow-lg)',
      pop: 'var(--shadow-overlay)',
      overlay: 'var(--shadow-overlay)',
      product: 'var(--shadow-product)',
      glow: 'var(--shadow-glow)',
    },
  },
  plugins: [],
}

export default config
```

> 🔴 **The single most important fact in this report: this project ALREADY uses the
> replacement technique.** `fontSize`, `fontWeight`, `borderRadius` and `boxShadow` sit under
> `theme.*`, not `theme.extend.*`. The incoming config does the same thing to a *different*
> set of keys. Two override-style configs cannot be merged by concatenation — one wins per
> key, wholesale.

## 3.3 Replacement vs addition, per key (CURRENT config)

| Key | Placement |
|---|---|
| `spacing` | **neither** — Tailwind default intact |
| `fontSize` | **`theme.fontSize` — REPLACEMENT** |
| `colors` | `theme.extend.colors` — addition (Tailwind palette still present) |
| `borderRadius` | **`theme.borderRadius` — REPLACEMENT** |
| `letterSpacing` | **neither** — default intact |
| `lineHeight` | **neither** — default intact |
| `fontFamily` | `theme.extend.fontFamily` — addition |
| `screens` | **neither** — default intact |
| `boxShadow` | **`theme.boxShadow` — REPLACEMENT** |
| `zIndex` | **neither** — default intact |
| `maxWidth` | **neither** — default intact |

Also replaced but not on the original list: **`fontWeight`** (`theme.fontWeight`).
Also extended: `backgroundImage`, `keyframes`, `animation`.

## 3.4 What else produces CSS

| Technology | Present? | Count |
|---|---|---|
| CSS Modules | **No** | 0 |
| SCSS / Sass / Less | **No** | 0 |
| styled-components | **No** | 0 |
| emotion | **No** | 0 |
| vanilla-extract | **No** | 0 |
| stylex | **No** | 0 |
| Plain global CSS | **Yes** | 2 files (§3.5) |
| Inline `style={{…}}` at scale | **No** | 0 matches in `app/src/**/*.tsx` |
| `@mui/*` | **No** | 0 |
| Chakra / Ant Design / Bootstrap / Mantine | **No** | 0 |
| shadcn/ui | **Partial artefact** | `app/components.json` exists, but **no** `components/ui/` shadcn tree, no `cva`, no `class-variance-authority`, no Radix. Dead config file. |
| Radix | **No** | 0 |
| `clsx` + `tailwind-merge` | **Yes** | the `cn()` helper in `lib/utils.ts` |

**Tailwind + one global stylesheet is the entire styling story.** No competing runtime engine
to unwind — the cleanest possible starting point.

## 3.5 Global stylesheets

| Path | Bytes | Lines |
|---|---|---|
| `app/src/app/globals.css` | 17,851 | 505 |
| `uwumat9-site/styles.css` | 27,518 | 1,041 (separate static site, gitignored) |

First 120 lines of the one **inside the Next app**:

```css
/* e:\n8n ERP ZAC CODES\app\src\app\globals.css */
@tailwind base;
@tailwind components;
@tailwind utilities;

/* ============================================================================
   «Vision UI Dashboard» — implemented from the Creative Tim/Simmmple system
   (ADR-035). Token values were read from the upstream source, not remembered:
     github.com/creativetimofficial/vision-ui-dashboard-react
       src/assets/theme/base/{colors,typography,borders,boxShadows}.js
       src/assets/theme/components/card/index.js

   Vision UI is Material-UI based, so none of it can be copied as code — the
   design is re-expressed through this token layer, the sixth reskin on the same
   rails. What actually makes it read as Vision UI:
     1. A deep navy "space" canvas, not flat black.
     2. Cards are a diagonal GRADIENT (126.97deg) with backdrop blur — never a
        flat fill — carrying a soft, wide shadow.
     3. THE SIGNATURE: a radial-gradient hairline that glows brightest at the
        middle of each edge and fades out at the corners (`--gradient-border`).
     4. Two accent gradients: info blue→cyan and primary violet.
     5. Plus Jakarta Sans, headings at weight 500, buttons at 700.

   DARK is canonical (Vision UI ships no light mode); `[data-theme='light']` is
   a derived variant so the existing theme toggle keeps working.
   ========================================================================= */

:root {
  /* Plus Jakarta Sans is the shipping Google-Fonts name of the spec's
     "Plus Jakarta Display"; IBM Plex Sans Arabic carries the Arabic, which
     Plus Jakarta does not cover. */
  --font-sans: 'Plus Jakarta Sans', 'IBM Plex Sans Arabic', system-ui, sans-serif;
  --font-display: 'Plus Jakarta Sans', 'IBM Plex Sans Arabic', system-ui, sans-serif;
  --font-mono: ui-monospace, 'SF Mono', 'Courier New', monospace;

  /* --- Surfaces (colors.js) --- */
  --bg: 3 12 29; /* dark.body #030c1d — the page void */
  --surface: 15 21 53; /* secondary.main #0f1535 — bars, fields */
  --card: 6 11 40; /* solid fallback for the card gradient (#060b28) */
  --card-2: 26 31 55; /* sidenav button #1a1f37 — inner tiles, rows */
  --tile-dark: 2 5 21; /* #020515 — the darkest cover stop */

  /* --- Hairlines --- */
  --border: 86 87 122; /* borderCol.main #56577a */
  --divider: 226 232 240; /* navbar border tone, used at 0.3 alpha */
  --ink: 86 87 122; /* alias → border (legacy border-ink/ring-ink call sites) */

  /* --- Text --- */
  --fg: 255 255 255; /* text.focus */
  --muted: 160 174 192; /* text.main #a0aec0 — 8.6:1 on the card, AA clear */
  --muted-strong: 203 213 224; /* grey.300 #cbd5e0 */

  /* --- Accents --- */
  --brand: 0 117 255; /* brand/info.main #0075ff */
  --brand-focus: 57 147 254; /* info.focus #3993fe */
  --brand-on-dark: 33 212 253; /* the cyan end of the info gradient #21d4fd */
  --brand-soft: 10 30 72; /* derived: the quietest blue wash for selected rows */
  --brand-2: 67 24 255; /* primary.main #4318ff */
  --brand-3: 159 122 234; /* primary.focus #9f7aea */
  --pop: 0 117 255;

  /* --- Status. Fills are Vision UI's own hues; the danger TEXT tone uses their
     `error.focus`, because `error.main` measures 4.0:1 on the card (just under
     AA) while #ee5d50 clears it at 5.8:1. --- */
  --success: 1 181 116; /* #01b574 — 7.2:1 */
  --warning: 255 181 71; /* #ffb547 — 11:1 */
  --danger: 238 93 80; /* error.focus #ee5d50 */
  --success-fill: 1 181 116;
  --warning-fill: 255 181 71;
  --danger-fill: 227 26 26; /* error.main #e31a1a */

  /* --- Gradients: the heart of the system (colors.js `gradients`) --- */
  --gradient-cover: linear-gradient(159.02deg, #0f123b 14.25%, #090d2e 56.45%, #020515 86.14%);
  --gradient-card: linear-gradient(
    126.97deg,
    rgb(6 11 40 / 0.74) 28.26%,
    rgb(10 14 35 / 0.71) 91.2%
  );
  --gradient-card-solid: linear-gradient(126.97deg, rgb(6 11 40) 28.26%, rgb(10 14 35) 91.2%);
  --gradient-sidenav: linear-gradient(
    127.09deg,
    rgb(6 11 40 / 0.94) 19.41%,
    rgb(10 14 35 / 0.49) 76.65%
  );
  --gradient-navbar: linear-gradient(
    123.64deg,
    rgb(255 255 255 / 0) -22.38%,
    rgb(255 255 255 / 0.039) 70.38%
  );
  --gradient-menu: linear-gradient(126.97deg, #05153f 28.26%, #072561 91.2%);
  --gradient-brand: linear-gradient(97.89deg, #4318ff 0%, #9f7aea 100%);
  --gradient-info: linear-gradient(97.89deg, #0075ff 0%, #21d4fd 100%);
  --gradient-success: linear-gradient(97.89deg, #01b574 0%, #c9fbd5 100%);
  --gradient-text: linear-gradient(97.89deg, #ffffff 70.67%, rgb(117 122 140 / 0) 108.55%);
  /* THE signature hairline — brightest mid-edge, invisible at the corners. */
  --gradient-border: radial-gradient(
    94.43% 69.43% at 50% 50%,
    #ffffff 0%,
    rgb(255 255 255 / 0) 100%
  );

  --ease-out-quint: cubic-bezier(0.22, 1, 0.36, 1);

  /* --- Shadows (boxShadows.js) --- */
  --shadow-xs: 0 2px 9px -5px rgb(0 0 0 / 0.15);
  --shadow-sm: 0 5px 10px 0 rgb(0 0 0 / 0.12);
  --shadow-md: 0 4px 6px -1px rgb(20 20 20 / 0.12), 0 2px 4px -1px rgb(20 20 20 / 0.07);
  --shadow-lg: 0 8px 26px -4px rgb(20 20 20 / 0.15), 0 8px 9px -5px rgb(20 20 20 / 0.06);
  --shadow-xl: 0 23px 45px -11px rgb(20 20 20 / 0.25);
  --shadow-card: 0 20px 27px 0 rgb(0 0 0 / 0.05); /* the card's `xxl` */
  --shadow-overlay: 0 23px 45px -11px rgb(0 0 0 / 0.45);
  --shadow-product: 0 20px 27px 0 rgb(0 0 0 / 0.35);
  --shadow-glow: 0 0 20px rgb(0 117 255 / 0.35);

  /* Card blur. Upstream uses blur(120px); a 120px backdrop filter on every card
     is a real GPU cost on a data-dense page, and the card gradient is ~74%
     opaque so almost none of that radius is visible. Capped at 24px —
     documented deviation, kept as a var so it is one edit to restore. */
  --card-blur: 24px;

  /* Legacy Appearance-panel knob — kept so stored prefs can't break a selector. */

… (385 more lines)
```

**28 component classes are defined in `@layer components`** and used across the codebase —
these are *not* Tailwind utilities and will not appear in any class-scale analysis:

```
.animate-shimmer  .btn-ghost  .btn-info  .btn-pop  .btn-utility  .card  .chip
.font-display  .glass  .glass-dark  .glow-focal  .gradient-brand  .gradient-info
.hover-lift  .input-base  .input-glass  .label-base  .ltr  .notch-end  .notch-start
.ocean-bg  .overlay-glass  .ring-gradient  .shadow-product  .surface-chrome
.surface-sidenav  .text-gradient-brand  .tnum
```

## 3.6 Every CSS custom property

Deduped; where a name appears twice, the two values are the dark `:root` and the derived
`[data-theme='light']` variant.

```
--bg: 248 249 250                --bg: 3 12 29
--border: 203 213 224            --border: 86 87 122
--brand: 0 117 255               --brand: 0 90 200
--brand-2: 67 24 255
--brand-3: 159 122 234
--brand-focus: 57 147 254        --brand-focus: 67 24 255
--brand-on-dark: 33 212 253      --brand-on-dark: 67 24 255
--brand-soft: 10 30 72           --brand-soft: 232 240 255
--card: 255 255 255              --card: 6 11 40
--card-2: 237 242 247            --card-2: 26 31 55
--card-blur: 24px
--danger: 185 20 20              --danger: 238 93 80
--danger-fill: 227 26 26
--divider: 226 232 240
--ease-out-quint: cubic-bezier(0.22, 1, 0.36, 1)
--fg: 23 25 35                   --fg: 255 255 255
--font-display: 'Plus Jakarta Sans', 'IBM Plex Sans Arabic', system-ui, sans-serif
--font-mono: ui-monospace, 'SF Mono', 'Courier New', monospace
--font-sans: 'Plus Jakarta Sans', 'IBM Plex Sans Arabic', system-ui, sans-serif
--glass: 1
--gradient-brand: linear-gradient(97.89deg, #4318ff 0%, #9f7aea 100%)
--gradient-card: linear-gradient(126.97deg, rgb(255 255 255) 28.26%, rgb(248 249 250) 91.2%)
--gradient-card-solid: linear-gradient(126.97deg, rgb(255 255 255) 28.26%, rgb(248 249 250) 91.2%)
--gradient-card-solid: linear-gradient(126.97deg, rgb(6 11 40) 28.26%, rgb(10 14 35) 91.2%)
--gradient-cover: linear-gradient(159.02deg, #0f123b 14.25%, #090d2e 56.45%, #020515 86.14%)
--gradient-cover: linear-gradient(159.02deg, #ffffff 14.25%, #f8f9fa 56.45%, #edf2f7 86.14%)
--gradient-info: linear-gradient(97.89deg, #0075ff 0%, #21d4fd 100%)
--gradient-menu: linear-gradient(126.97deg, #05153f 28.26%, #072561 91.2%)
--gradient-menu: linear-gradient(126.97deg, #ffffff 28.26%, #f8f9fa 91.2%)
--gradient-success: linear-gradient(97.89deg, #01b574 0%, #c9fbd5 100%)
--gradient-text: linear-gradient(97.89deg, #171923 70.67%, rgb(113 128 150 / 0) 108.55%)
--gradient-text: linear-gradient(97.89deg, #ffffff 70.67%, rgb(117 122 140 / 0) 108.55%)
--ink: 203 213 224               --ink: 86 87 122
--muted: 113 128 150             --muted: 160 174 192
--muted-strong: 203 213 224      --muted-strong: 74 85 104
--notch: 46px
--pop: 0 117 255
--shadow-card: 0 20px 27px 0 rgb(0 0 0 / 0.05)
--shadow-glow: 0 0 20px rgb(0 117 255 / 0.35)
--shadow-lg: 0 8px 26px -4px rgb(20 20 20 / 0.15), 0 8px 9px -5px rgb(20 20 20 / 0.06)
--shadow-md: 0 4px 6px -1px rgb(20 20 20 / 0.12), 0 2px 4px -1px rgb(20 20 20 / 0.07)
--shadow-overlay: 0 23px 45px -11px rgb(0 0 0 / 0.45)
--shadow-overlay: 0 23px 45px -11px rgb(20 20 20 / 0.25)
--shadow-product: 0 20px 27px 0 rgb(0 0 0 / 0.12)
--shadow-product: 0 20px 27px 0 rgb(0 0 0 / 0.35)
--shadow-sm: 0 5px 10px 0 rgb(0 0 0 / 0.12)
--shadow-xl: 0 23px 45px -11px rgb(20 20 20 / 0.25)
--shadow-xs: 0 2px 9px -5px rgb(0 0 0 / 0.15)
--success: 1 122 78              --success: 1 181 116
--success-fill: 1 181 116
--surface: 15 21 53              --surface: 255 255 255
--tile-dark: 15 18 59            --tile-dark: 2 5 21
--warning: 141 88 0              --warning: 255 181 71
--warning-fill: 255 181 71
```

Not in `globals.css` but set at runtime by the pre-paint script: `--app-bg-image` (a `data:`
URL from `localStorage`), and `--glass` is overwritten from `localStorage`.

## 3.7 Dark mode

**Yes — via a `data-theme` attribute, and DARK IS THE DEFAULT.**

- `tailwind.config.ts` has **no `darkMode` key** → Tailwind's default `media` strategy is
  nominally active, **but it is entirely unused**: there are **0** occurrences of the `dark:`
  variant in `app/src`.
- The real mechanism is CSS: `:root` holds the dark tokens, and **3** `[data-theme='light']`
  selector blocks in `globals.css` override them. So `light` is the opt-in.
- The inline pre-paint script in `layout.tsx` reads `localStorage['rf-theme']` and sets
  `data-theme="light"` only when the stored value is exactly `'light'`.

> ⚠️ If the incoming system uses `dark:` variants, it needs
> `darkMode: ['class', "[data-theme='dark']"]` — or the polarity inverted, since this project
> treats **dark as the unmarked default**.

## 3.8 Fonts

**Google Fonts via `<link>`, not `next/font`. Arabic face present.**

```tsx
// e:\n8n ERP ZAC CODES\app\src\app\layout.tsx  (lines 33-44)
{/* Vision UI's face is "Plus Jakarta Display"; the family that actually
    ships on Google Fonts is Plus Jakarta Sans. It has no Arabic, so IBM
    Plex Sans Arabic carries that. Weights follow Vision UI's own ladder
    (300/400/500/700 — no 600). Loaded via <link> (not next/font) to keep
    builds fast and offline-safe. */}
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
{/* eslint-disable-next-line @next/next/no-page-custom-font */}
<link
  href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;700&family=IBM+Plex+Sans+Arabic:wght@300;400;500;700&display=swap"
  rel="stylesheet"
/>
```

Stack: `'Plus Jakarta Sans', 'IBM Plex Sans Arabic', system-ui, sans-serif`.
**`IBM Plex Sans Arabic` is the Arabic face** — Plus Jakarta Sans has no Arabic coverage, so
in an Arabic-only UI *the Arabic face is doing essentially all the visible work*. Whatever the
incoming system specifies, it must keep an Arabic fallback or the entire UI loses its typeface.

---

# §4 · The token-casualty list ⚠️ MOST IMPORTANT SECTION

## The incoming scales, complete

```
spacing        0  px  hair(2px)  rail(3px)  1(4)  2(8)  3(12)  4(16)  5(20)  6(24)
               8(32)  10(40)  14(56)  16(64)  20(80)  28(112)
               ── NOTE: there is no 7, 9, 11, 12, 13, 24, 32, 40, 48, 56, 64, 72, 96

fontSize       mono-xs mono-sm mono mono-lg xs sm body card sub lead stat tile page
               hero kpi display site-lede site-title site-hero
               ── NOTE: no base, lg, xl, 2xl, 3xl, 4xl, 5xl, 6xl, 7xl, 8xl, 9xl

borderRadius   none xs sm md in lg xl card shell canvas full
               ── NOTE: no DEFAULT, no 2xl, no 3xl

letterSpacing  tight normal wide wider caps widest ultra
               ── NOTE: no tighter, no tightest

colors         transparent current white black paper canvas
               ink(DEFAULT,900,850,800,700,600,500,400,300,200,150,100,50)
               brand(50,100,200,300,400,500,600,700,800,lift)
               success/warning/critical/info each (ink,lift,wash,line)
               series(1..5, d1..d5)
               ── NOTE: no gray, slate, zinc, neutral, stone, red, orange, amber,
                  yellow, lime, green, emerald, teal, cyan, sky, blue, indigo,
                  violet, purple, fuchsia, pink, rose — none of the Tailwind palette
```

## Method

Every string literal in all 164 `app/src` `.ts`/`.tsx` files was tokenised (this captures
`cn()`, `clsx()`, template literals and conditionals, not just literal `className="…"`),
giving **1,317 distinct Tailwind-shaped tokens**. Variants (`sm:`, `hover:`, `group-hover:`,
`[&>option]:`) and `!` were stripped; `/opacity` modifiers were stripped before palette
lookup; arbitrary-value classes were excluded (they survive); core utilities that merely share
a prefix (`bg-gradient-to-b`, `divide-y`, `bg-clip-text`, `text-center`) were excluded;
`.ring-gradient` was excluded as a `globals.css` component class.

## 4.1 Scale-bearing tokens

Of those 1,317 tokens, **415 carry a scale-bearing prefix**. **210 survive** the incoming
scales; **185 die**; **20 are ambiguous** (see below).

## 4.2 Group A · spacing / radius / size casualties — 71 distinct, 382 occurrences

| Class | n | Top files |
|---|---|---|
| `rounded-pill` | 37 | `(dashboard)/loading.tsx` (4) · `components/audience-map/audience-map-card.tsx` (3) · `(dashboard)/studio/source-grid.tsx` (2) |
| `gap-1.5` | 34 | `(dashboard)/pipeline/clip-card.tsx` (5) · `studio/source-grid.tsx` (3) · `platforms/insights-panel.tsx` (3) |
| `h-3.5` | 27 | `pipeline/clip-card.tsx` (4) · `studio/[id]/source-workflow.tsx` (4) · `studio/source-grid.tsx` (3) |
| `w-3.5` | 27 | same three |
| `w-11` | 19 | `mobile-nav.tsx` (2) · `publishing/publish-modal.tsx` (2) · `topbar.tsx` (2) |
| `h-11` | 18 | `mobile-nav.tsx` (2) · `topbar.tsx` (2) · `assistant/page.tsx` (1) |
| `rounded-button` | 17 | `platforms/oauth-connect.tsx` (3) · `ideas/page.tsx` (2) · `pipeline/pipeline-controls.tsx` (2) |
| `h-9` | 15 | `sidebar.tsx` (4) · `activity/activity-centre.tsx` (2) · `mobile-nav.tsx` (2) |
| `h-1.5` | 14 | `decor/reels-mosaic.tsx` (3) · `activity/active-task-card.tsx` (2) · `analytics/page.tsx` (1) |
| `w-9` | 14 | `sidebar.tsx` (4) · `activity/activity-centre.tsx` (2) · `mobile-nav.tsx` (2) |
| `gap-2.5` | 10 | `overview/page.tsx` · `activity/active-task-card.tsx` · `activity/activity-toasts.tsx` |
| `py-2.5` | 10 | `connections/n8n-connect-form.tsx` (2) · `activity/activity-centre.tsx` (2) · `tools/[id]/page.tsx` (1) |
| `min-h-11` | 9 | `connections/n8n-connect-form.tsx` (3) · `platforms/oauth-connect.tsx` (3) · `platforms/manual-connect-form.tsx` (2) |
| `px-1.5` | 9 | `setup-notice.tsx` (4) · `connections/n8n-connect-form.tsx` (3) |
| `w-1.5` | 9 | `analytics/page.tsx` · `pipeline/pipeline-controls.tsx` · `profile/profile-form.tsx` |
| `w-12` / `h-12` | 7 / 6 | `login-form.tsx` · `kpi-card.tsx` · `analytics/top-clips-table.tsx` |
| `px-2.5` | 6 | `decor/reels-mosaic.tsx` (2) · `sidebar.tsx` (2) |
| `py-0.5` | 6 | `connections/n8n-connect-form.tsx` (3) · `tools/page.tsx` (1) |
| `py-1.5` | 6 | `activity/active-task-card.tsx` · `currency-toggle.tsx` · `hero/hero-section.tsx` |
| `h-7` / `w-7` | 5 / 3 | `login-form.tsx` · `activity/activity-feed.tsx` · `activity/activity-toasts.tsx` |
| `mt-0.5` | 4 | `ideas/[id]/page.tsx` (4) |
| `h-0.5` · `h-64` · `mt-1.5` · `w-48` · `w-72` | 3 each | `decor/reels-mosaic.tsx` · `loading.tsx` · `charts/*` · `marketing/hero.tsx` |
| `gap-0.5` · `h-40` · `h-72` · `h-80` · `max-h-64` · `mb-12` · `p-3.5` · `py-12` · `rounded-t-2xl` · `sm:rounded-2xl` · `w-24` · `w-80` | 2 each | various |
| 26 more at 1 occurrence | 26 | `-bottom-0.5` `-bottom-24` `-end-0.5` `-top-24` `bottom-1.5` `gap-7` `gap-y-0.5` `h-2.5` `h-48` `left-0.5` `left-1.5` `lg:gap-12` `lg:p-12` `max-h-40` `mb-1.5` `mt-3.5` `p-1.5` `pt-32` `px-3.5` `sm:p-9` `sm:pt-36` `sm:px-12` `sm:w-64` `space-y-0.5` `space-y-1.5` `top-0.5` `top-11` `w-2.5` `w-32` `w-40` `w-64` |

**Dominant pattern: half-steps.** `.5` values (`gap-1.5`, `h-3.5`, `py-2.5`, `mt-0.5` …)
account for roughly a third of Group A on their own, and the incoming spacing scale has no
fractional steps at all. Second pattern: `rounded-pill` and `rounded-button` are **this
config's own custom radius keys** — they die not because of a Tailwind default but because the
incoming `borderRadius` doesn't define them (it has `full`, not `pill`).

## 4.2 Group B · colour casualties — 103 distinct, 715 occurrences

Top 40:

| Class | n | Top files |
|---|---|---|
| `text-muted` | **151** | `activity/activity-centre.tsx` (14) · `appearance/appearance-panel.tsx` (7) · `sidebar.tsx` (7) |
| `text-fg` | **104** | `ideas/[id]/page.tsx` (8) · `platforms/insights-panel.tsx` (6) · `tools/page.tsx` (5) |
| `bg-gradient-info` | 45 | `studio/[id]/source-workflow.tsx` (3) · `sidebar.tsx` (3) · `pipeline/clip-card.tsx` (2) |
| `text-brand-dark` | 31 | `connections/n8n-connect-form.tsx` (5) · `setup-notice.tsx` (4) · `platforms/insights-panel.tsx` (3) |
| `text-success` | 24 | `pipeline/clip-card.tsx` (3) · `platforms/oauth-connect.tsx` (3) · `login-form.tsx` (2) |
| `text-danger` | 21 | `pipeline/clip-card.tsx` (2) · `activity/activity-centre.tsx` (2) · `activity/activity-feed.tsx` (2) |
| `bg-card2` | 20 | `setup-notice.tsx` (4) · `sidebar.tsx` (3) · `activity/task-visuals.tsx` (2) |
| `hover:text-fg` | 18 | `appearance/appearance-panel.tsx` (5) · `activity/activity-centre.tsx` (2) |
| `border-border/40` | 17 | `platforms/insights-panel.tsx` (4) · `platforms/oauth-connect.tsx` (4) |
| `border-border/50` | 13 | `connections/n8n-connect-form.tsx` (3) · `publishing/publish-modal.tsx` (3) |
| `text-warning` | 13 | `activity/active-task-card.tsx` (2) · `activity/activity-centre.tsx` (2) |
| `border-border/60` | 11 | `connections/n8n-connect-form.tsx` (2) |
| `hover:bg-card2` | 10 | `activity/activity-centre.tsx` (2) · `sidebar.tsx` (2) |
| `bg-card2/70` · `bg-success-fill` · `hover:text-brand-dark` | 9 each | `login-form.tsx` · `platforms/oauth-connect.tsx` · `sidebar.tsx` |
| `bg-gradient-brand` · `bg-warning-fill` | 8 each | `pipeline/pipeline-controls.tsx` · `platforms/platform-drawer.tsx` |
| `bg-muted` · `text-brand` | 7 each | `activity/activity-centre.tsx` · `publishing/publish-modal.tsx` |
| `bg-brand-soft` · `bg-danger-fill` · `bg-tile` · `ring-success-fill/25` · `text-muted-strong` | 6 each | various |
| `[&>option]:bg-surface` · `[&>option]:text-fg` · `border-danger/40` · `border-divider/25` · `ring-border/50` · `ring-warning-fill/25` | 5 each | `settings-form.tsx` (4 each for the two `[&>option]:` ones) |
| `bg-card2/80` · `border-border/70` · `group-hover:text-brand-dark` · `hover:bg-brand/15` · `ring-bg` | 4 each | various |
| 63 more at ≤3 | 63 | `bg-bg` `bg-fg` `bg-brand` `border-brand` `ring-border` `ring-card` `from-brand` `to-brand` `via-brand` `from-fg` `to-fg/70` `accent-brand-violet` `border-t-brand` `divide-border/40` `divide-divider/20` `bg-gradient-cover` … |

**The root cause is total, not incidental.** These are the distinct colour roots this codebase
uses that **do not exist anywhere in the incoming palette**:

```
bg  border  brand  brand-dark  brand-sky  brand-soft  brand-violet  card  card2
danger  danger-fill  divider  fg  gradient-brand  gradient-cover  gradient-info
muted  muted-strong  success  success-fill  surface  tile  warning  warning-fill
```

That is **the project's entire semantic colour vocabulary**. Three specific traps:

- **`brand` has no `DEFAULT` in the incoming palette** (only `50…800` and `lift`), so bare
  `bg-brand` / `text-brand` / `border-brand` die even though the *name* survives. Same for
  `success`/`warning`/`critical`/`info`, which only expose `ink`/`lift`/`wash`/`line` leaves —
  so `text-success` dies while `text-success-ink` would live.
- **`ink` DOES have a `DEFAULT`**, so `text-ink` survives — and this project already has an
  `--ink` token meaning *hairline colour*, not text. Same class name, opposite meaning.
  **Silent visual inversion, not a blank render.** This is the nastiest single item in the report.
- `bg-gradient-info` / `bg-gradient-brand` / `bg-gradient-cover` are
  `theme.extend.backgroundImage` keys here, not colours — they die by a different mechanism
  but die all the same.

## 4.2 Group C · fontSize casualties — 11 distinct, 125 occurrences

| Class | n | Top files |
|---|---|---|
| `text-base` | 63 | `tools/[id]/page.tsx` (7) · `ideas/[id]/page.tsx` (5) · `login-form.tsx` (4) |
| `text-lg` | 18 | `pipeline/pipeline-controls.tsx` (2) · `studio/[id]/source-workflow.tsx` (2) · `components/ui.tsx` (2) |
| `text-2xs` | 16 | `activity/activity-centre.tsx` (5) · `activity/activity-feed.tsx` (3) · `activity/active-task-card.tsx` (2) |
| `text-xl` | 8 | `tools/page.tsx` (2) · `setup-notice.tsx` (2) · `ideas/page.tsx` (1) |
| `sm:text-4xl` | 6 | `marketing/stats-band.tsx` (2) · `hero/hero-section.tsx` · `marketing/features.tsx` |
| `text-3xl` | 6 | `marketing/stats-band.tsx` (2) · `hero/hero-section.tsx` · `marketing/features.tsx` |
| `text-2xl` | 4 | `login-form.tsx` · `analytics/page.tsx` · `charts/radial-gauge.tsx` |
| `sm:text-5xl` · `sm:text-lg` · `sm:text-xl` · `text-4xl` | 1 each | `marketing/hero.tsx` · `platforms/insights-panel.tsx` |

**`text-xs` and `text-sm` survive** — they exist in both scales (though at *different pixel
values*: `sm` is 14px here, unknown there — a silent resize, not a blank).

## Ambiguous — 20 distinct, NOT counted in A/B/C

The brief's §4 header names only `spacing`, `fontSize`, `colors`, `borderRadius`,
`letterSpacing` as replaced, but its own examples list `max-w-md` and `leading-6` as
casualties. Left unresolved deliberately:

| Family | Classes found | Verdict |
|---|---|---|
| `max-w-*` | `max-w-6xl` (5) `max-w-2xl` (4) `max-w-xl` (4) `max-w-3xl` (2) `max-w-lg` (2) `max-w-md` (2) `max-w-sm` (2) `max-w-4xl` (1) `max-w-7xl` (1) `sm:max-w-sm` (1) | **die iff `maxWidth` is also replaced.** `max-w-7xl` is on the dashboard's main content wrapper — losing it un-constrains every page. |
| `leading-*` | `leading-relaxed` (34) `leading-tight` (9) `leading-none` (4) `leading-loose` (1) `leading-snug` (1) | **die iff `lineHeight` is also replaced.** All named steps, no numerics — likely to survive. |
| `shadow-*` | `shadow-glow` (18) `hover:shadow-glow` (8) `shadow-sm` (7) `shadow-product` (5) `shadow-lg` (2) | `boxShadow` is replaced *here* already. `glow` and `product` are custom keys — **they will die unless the incoming config defines them.** |

**No `letterSpacing` casualties** — `tracking-*` is not used anywhere in `app/src`.

## 4.3 Totals

```
Group A (spacing/radius/size)     71 distinct    382 occurrences
Group B (colour)                 103 distinct    715 occurrences
Group C (fontSize)                11 distinct    125 occurrences
─────────────────────────────────────────────────────────────────
TOTAL                            185 distinct  1,222 occurrences
                                 across 56 DISTINCT FILES
Ambiguous (maxWidth/lineHeight/shadow)  20 distinct
Survivors                              210 distinct
```

**Against the brief's own threshold: 185 distinct classes is roughly 3.7× the ~50 "mechanical
sweep" line.** By that criterion this is squarely in *"the two configs have to coexist behind
a prefix or a scoped layer"* territory.

And the raw count understates it. A mechanical sweep is viable when casualties are arbitrary
one-offs. Here **Group B is not a list of stragglers — it is the project's whole semantic
palette** (`bg`, `fg`, `muted`, `card`, `card2`, `surface`, `border`, `divider`, `brand`,
`success`, `warning`, `danger`, `tile` …), and there is **no mechanical mapping** onto
`paper/canvas/ink/brand-N/…-ink`: `text-muted` → which of `ink-500`/`ink-600`/`ink-400`?
That is 715 occurrences of human judgement. Add the `text-ink` collision where the same class
name means the opposite thing in each system, and a find-and-replace is actively dangerous.

Two further structural facts that argue for coexistence over a sweep:

1. **`globals.css` is not portable.** 28 component classes (`.card`, `.btn-pop`, `.chip`,
   `.input-base`, `.surface-chrome`, `.ring-gradient` …) are consumed all over the dashboard
   and are defined against the *current* CSS variables. They are invisible to any class-scale
   analysis and would need porting or scoping regardless.
2. **The incoming landing page and the existing landing page collide.** `/` here is already a
   marketing page built from the dashboard's own component library (§5.2) — the exact coupling
   pattern the incoming system uses. This is a *replacement*, not an addition.

## 4.4 Arbitrary values — 41 distinct, 93 occurrences (all survive)

| Class | n | | Class | n |
|---|---|---|---|---|
| `min-h-[44px]` | 16 | | `max-h-[92vh]` | 2 |
| `p-[22px]` | 10 | | `min-w-[520px]` · `max-w-[240px]` · `max-h-[360px]` | 1 each |
| `h-[18px]` · `w-[18px]` | 6 each | | `align-[-2px]` · `px-[22px]` · `w-[380px]` | 1 each |
| `[&>option]:bg-surface` · `[&>option]:text-fg` | 5 each | | `max-w-[92vw]` · `max-h-[70vh]` · `top-[72px]` | 1 each |
| `blur-[130px]` · `aspect-[9/16]` · `bg-white/[0.03]` | 4 each | | `z-[60]` · `sm:w-[340px]` · `min-h-[3.5rem]` | 1 each |
| | | | `accent-[rgb(var(--brand))]` · `lg:grid-cols-[1fr_220px]` | 1 each |

**~7% of scale-bearing usage is already bracket-escaped** — a small buffer. `min-h-[44px]`
(16×) is the WCAG touch-target minimum and is deliberately literal. Note
`[&>option]:bg-surface` / `[&>option]:text-fg`: bracket *variant*, non-bracket *value* —
these **are** colour casualties and are counted in Group B.

## 4.5 Classes this grep cannot see

No CMS or database supplies class names — everything is compile-time. But three patterns build
class strings at runtime and **will not appear in any `className="…"` extraction**:

| Location | Pattern |
|---|---|
| `(dashboard)/ideas/page.tsx`, `(dashboard)/tools/page.tsx` | `` `… rounded-button ${STAT_TILE_TONES[tone]}` `` — **a tone→class map keyed by a variable.** Exactly the `{ sm: 'p-2', lg: 'p-6' }` shape the brief warned about. |
| `activity/activity-centre.tsx` (5×) | `` `${NEUTRAL_CHROME} text-warning` `` — a module-level class-string constant spliced into templates. |
| 8 files: `pipeline-controls.tsx`, `profile-form.tsx`, `settings-form.tsx`, `manual-connect-form.tsx`, `oauth-connect.tsx`, `clip-card.tsx`, `content-library.tsx`, `publish-modal.tsx` | `` `${state.ok ? 'text-success' : 'text-danger'}` `` and `` `${state.ok ? 'bg-success-fill' : 'bg-danger-fill'}` `` — **the success/failure feedback on every form in the app.** |

The scanner tokenises *all* string literals, so it **did** catch the class names inside these
ternaries and constants (already counted in Group B). What it cannot catch is the map
**values** if any were ever computed rather than written literally — none found, but
`STAT_TILE_TONES` is the one to eyeball by hand.

> ⚠️ **Practical consequence:** the form-feedback ternaries mean that if
> `text-success`/`text-danger` silently stop resolving, **every success and error message in
> the app renders in the inherited body colour** — visually identical whether the operation
> succeeded or failed. That is a correctness bug wearing a styling bug's clothes.

---

# §5 · Routing and pages

## 5.1 Full route inventory

All routes are `force-dynamic` (SSR); nothing is statically prerendered or ISR.

| URL | File | Access | Render |
|---|---|---|---|
| `/` | `app/src/app/page.tsx` | **Public** | SSR (`force-dynamic`) |
| `/login` | `app/src/app/(auth)/login/page.tsx` | Public (redirects to `/overview` if signed in) | SSR |
| `/overview` | `(dashboard)/overview/page.tsx` | **Auth** | SSR |
| `/ideas` | `(dashboard)/ideas/page.tsx` | Auth | SSR |
| `/ideas/[id]` | `(dashboard)/ideas/[id]/page.tsx` | Auth | SSR |
| `/studio` | `(dashboard)/studio/page.tsx` | Auth | SSR |
| `/studio/[id]` | `(dashboard)/studio/[id]/page.tsx` | Auth | SSR |
| `/pipeline` | `(dashboard)/pipeline/page.tsx` | Auth | SSR |
| `/content` | `(dashboard)/content/page.tsx` | Auth | SSR |
| `/calendar` | `(dashboard)/calendar/page.tsx` | Auth | SSR (static content, no queries) |
| `/analytics` | `(dashboard)/analytics/page.tsx` | Auth | SSR |
| `/tools` | `(dashboard)/tools/page.tsx` | Auth | SSR |
| `/tools/[id]` | `(dashboard)/tools/[id]/page.tsx` | Auth | SSR |
| `/profile` | `(dashboard)/profile/page.tsx` | Auth | SSR |
| `/connections` | `(dashboard)/connections/page.tsx` | Auth | SSR |
| `/settings` | `(dashboard)/settings/page.tsx` | Auth | SSR |
| `/assistant` | `(dashboard)/assistant/page.tsx` | Auth | SSR (static content) |
| `GET /api/health` | `api/health/route.ts` | **Public** | Route handler |
| `GET /api/pipeline/status` | `api/pipeline/status/route.ts` | Auth | Route handler (**has write side-effects**) |
| `GET /api/connections/status` | `api/connections/status/route.ts` | Auth | Route handler |
| `GET /api/connections/[platform]/insights` | `.../insights/route.ts` | Auth | Route handler |
| `GET /api/connections/[platform]/oauth/start` | `.../oauth/start/route.ts` | Auth | Route handler |
| `POST /api/cron/publish-due` | `api/cron/publish-due/route.ts` | **Shared secret** (`x-rf-secret`) | Route handler |
| `GET /auth/callback` | `auth/callback/route.ts` | Public | Supabase auth callback |
| `GET /auth/[platform]/callback` | `auth/[platform]/callback/route.ts` | Public (state cookie) | Platform OAuth callback |

🔴 **There is NO `/signup` and NO `/forgot` route.** `git ls-files | grep -E 'signup|forgot|reset'`
returns nothing. The `(auth)` group contains **only** `login/`. Signup lives *inside* the login
page as a toggled panel. The incoming system brings 5 files across `login`/`signup`/`forgot` —
**two of those three URLs do not exist yet.**

## 5.2 What answers `/`

A full marketing landing page, already built from the dashboard's component library.

```tsx
// e:\n8n ERP ZAC CODES\app\src\app\page.tsx
import type { Metadata } from 'next'
import { isSupabaseConfigured } from '@/lib/env'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import {
  Features,
  FinalCta,
  Footer,
  Hero,
  HowItWorks,
  MarketingNav,
  StatsBand,
} from '@/components/marketing'
import { GradientBackdrop } from '@/components/appearance/gradient-backdrop'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'مصنع الريلز — حوّل فيديو واحد طويل إلى ريلز يومية جاهزة للنشر',
  description:
    'الذكاء الاصطناعي يختار أفضل اللحظات، يقصّها 9:16 بجودة 1080، وينشرها على يوتيوب وفيسبوك وإنستجرام — تلقائيًا.',
}

/**
 * Public landing page. Signed-in visitors are NOT redirected away — they get a
 * "دخول للوحة التحكم" affordance instead, so the marketing page stays browsable.
 *
 * «Vision UI» (ADR-035): one continuous navy "space" canvas — the fixed cover
 * gradient painted by the body — with every section floating on it. Sections no
 * longer own a background band; separation comes from rhythm, from the gradient
 * `.card` surfaces inside them, and from the blurred accent blooms in the hero
 * and the closing panel. The nav is a frosted `.surface-chrome` bar over it all.
 */
export default async function HomePage() {
  const isAuthed = await getIsAuthenticated()

  return (
    <div className="relative overflow-x-clip">
      <GradientBackdrop />
      <MarketingNav isAuthed={isAuthed} />
      <main>
        <Hero isAuthed={isAuthed} />
        <HowItWorks />
        <Features />
        <StatsBand />
        <FinalCta isAuthed={isAuthed} />
      </main>
      <Footer />
    </div>
  )
}

/** Best-effort auth probe — a flaky Supabase call must never break the public page. */
async function getIsAuthenticated(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false
  try {
    const supabase = createSupabaseServerClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    return Boolean(user)
  } catch {
    return false
  }
}
```

**Yes, there is an existing marketing page — in fact there are TWO, and this is a landmine:**

1. **`app/src/app/page.tsx`** — the Next landing page above, backed by 10 files in
   `app/src/components/marketing/`. Deployed at **`dashboard.uwumat9.com/`**.
2. **`uwumat9-site/`** — a separate hand-written static HTML/CSS site (12 HTML pages,
   1,041-line `styles.css`), **gitignored**, deployed to Cloudflare Pages at
   **`www.uwumat9.com`**.

So today the apex domain is served by the static site, and the Next landing page is only
reachable at the dashboard subdomain root. The target routing ("`uwumat9.com/` → the landing
page") means the Next app must **take over the apex from Cloudflare Pages**, which is a
DNS/hosting change, not a code change. See §10.6.

## 5.3 Middleware (verbatim)

```typescript
// e:\n8n ERP ZAC CODES\app\src\middleware.ts
import { NextResponse, type NextRequest } from 'next/server'
import { isSupabaseConfigured } from '@/lib/env'
import { updateSession } from '@/lib/supabase/middleware'

export async function middleware(request: NextRequest) {
  // Degrade gracefully: if Supabase isn't configured yet, let pages render so the
  // owner sees a clear setup message instead of a hard crash.
  if (!isSupabaseConfigured()) {
    return NextResponse.next()
  }
  try {
    return await updateSession(request)
  } catch {
    // Transient network/DNS blip talking to Supabase from the edge runtime.
    // Fail open — the (server-rendered) dashboard layout re-checks auth with the
    // resilient client, so unauthenticated users are still redirected there.
    return NextResponse.next()
  }
}

export const config = {
  // Run on everything except static assets and image files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
```

**The middleware never redirects** — it only refreshes the session cookie. Route protection is
entirely in the layouts (§7.5).

## 5.4 Every redirect and rewrite

None in `next.config.mjs` (no `redirects()`/`rewrites()`), none in middleware.

| Location | Redirect |
|---|---|
| `(auth)/login/actions.ts:50` | `redirect('/overview')` — after password login |
| `(auth)/login/actions.ts:96` | `redirect('/overview')` — after signup when auto-confirm is on |
| `(auth)/login/page.tsx:17` | `redirect('/overview')` — already-signed-in visitor hits `/login` |
| `(dashboard)/layout.tsx:26` | `redirect('/login')` — **the auth gate** |
| `lib/auth/actions.ts:10` | `redirect('/login')` — after sign-out |
| `api/connections/[platform]/oauth/start/route.ts:29,43,62` | `NextResponse.redirect(url)` · `new URL('/login', origin)` · `authorizeUrl` |
| `auth/[platform]/callback/route.ts:30,65` | `NextResponse.redirect(url)` · `new URL('/login', origin)` |
| `auth/callback/route.ts:14,18` | `` `${origin}${next}` `` · `` `${origin}/login?error=auth_callback` `` |
| `platforms/platform-grid.tsx:53` | `router.replace(pathname, { scroll: false })` — clears query params only |

Also `notFound()` in `ideas/[id]`, `studio/[id]`, `tools/[id]`.

🔴 **Every single app-level redirect is a bare relative path.** Post-split,
`redirect('/overview')` executing on `uwumat9.com` lands on `uwumat9.com/overview`, which will
not exist. See §7.6.

## 5.5 i18n routing

**None.** No locale segment, no `next-intl`/`next-i18next`/`react-intl`, no `i18n` key in
`next.config.mjs`, no message catalogue. **The app is single-locale Arabic with all copy
hard-coded inline in JSX.** The incoming system ships `lib/i18n` + `lib/messages` — that is a
**new capability**, and every Arabic string currently living in a component would have to be
extracted to adopt it.

## 5.6 Dynamic segments

5, all single-param, no catch-alls.

| Segment | Param | Route |
|---|---|---|
| `[id]` | idea id (uuid) | `/ideas/[id]` |
| `[id]` | source-video id (uuid) | `/studio/[id]` |
| `[id]` | tool id (uuid) | `/tools/[id]` |
| `[platform]` | `youtube\|tiktok\|facebook\|instagram\|snapchat` | `/api/connections/[platform]/insights`, `/api/connections/[platform]/oauth/start`, `/auth/[platform]/callback` |

## 5.7 SEO surface

- **No `sitemap.ts`/`sitemap.xml`, no `robots.ts`/`robots.txt`** in the Next app. No canonical
  URLs, no `openGraph.images`, no JSON-LD/structured data.
- Metadata exists in exactly two places: `app/src/app/layout.tsx` (site-wide
  `title`/`description`/`keywords`/`openGraph`, `locale: 'ar_EG'`) and `app/src/app/page.tsx`
  (landing overrides). **No other route defines metadata.**
- `app/src/app/icon.svg` (473 B) is the favicon.

**Are any URLs already indexed or linked from ads/emails? — Partly known, partly UNKNOWN.**

- 🔴 **Known and critical:** `uwumat9.com/terms` and `uwumat9.com/privacy` (served by the
  static `uwumat9-site/`) have been **submitted to TikTok, Meta and Google as the app-review
  Terms/Privacy URLs**. Those are contractual, third-party-verified URLs. The same site also
  serves `/about`, `/aup`, `/careers`, `/contact`, `/faq`, `/features`, `/partners`,
  `/pricing`, `/tools`.
- 🔴 **Known and critical:** the OAuth redirect URIs
  `https://dashboard.uwumat9.com/auth/<platform>/callback` are **registered in five external
  developer consoles**. Changing the host or path breaks live integrations and requires
  re-registration on each platform.
- **UNKNOWN:** actual search-index status and ad/email link inventory — not determinable from
  the repo. No network access was used.

---

# §6 · Direction, language, numerals

## 6.1 RTL

**Yes, set on `<html>`.**

```tsx
// app/src/app/layout.tsx:21
<html lang="ar" dir="rtl" suppressHydrationWarning>
```

Single global declaration. No per-route or per-component direction switching, no `direction:`
CSS overrides. There is one `.ltr` utility class in `globals.css` used to isolate inline
Latin/numeric runs.

## 6.2 UI language

**Arabic only. There is no language switcher.** All UI copy is hard-coded Arabic in JSX
(`'نظرة عامة'`, `'خط الإنتاج'`, `'اكتب الإيميل.'` …). `lang="ar"` is fixed. Code identifiers,
file names and comments are English — but nothing user-facing is.

## 6.3 Numerals — 🔴 MIXED, and the mix is unintentional

Resolved empirically rather than by reasoning (Node 24 / full ICU):

```
$ node -e "..."
ar-EG date  -> ٢٩‏/٠٧‏/٢٠٢٦
ar-EG num   -> ١٬٢٣٤٬٥٦٧
en-US num   -> 1,234,567
ar-EG resolved numberingSystem -> arab
sidebar ar-EG weekday+day -> الأربعاء، ٢٩ يوليو
```

Every formatter in the codebase:

| File:line | Call | Renders |
|---|---|---|
| `lib/utils.ts:17` | `new Intl.NumberFormat('en-US', {…})` | **Latin** `1,234` |
| `lib/utils.ts:35` | `new Intl.NumberFormat('en-US')` | **Latin** |
| `lib/utils.ts:39` | `new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' })` | **Arabic-Indic** ٢٩ |
| `components/motion/primitives.tsx:185` | `Math.round(n).toLocaleString('en-US')` | **Latin** (the CountUp animation) |
| `components/audience-map/audience-map-card.tsx:11` | `new Intl.NumberFormat('en-US', { notation: 'compact' })` | **Latin** |
| `components/audience-map/world-choropleth.tsx:74` | same | **Latin** |
| `components/platforms/insights-panel.tsx:13` | `new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })` | **Latin** |
| `components/sidebar.tsx:18` | `new Intl.DateTimeFormat('ar-EG', {…})` | **Arabic-Indic** |
| `lib/time/zones.ts:54` | `new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long' })` | **Arabic-Indic** |
| `(dashboard)/studio/source-grid.tsx:10` | `.toLocaleDateString('ar-EG', {…})` | **Arabic-Indic** |
| `lib/time/zones.ts:27,47,59` · `analytics/page.tsx:26` · `overview/page.tsx:30` · `insights-panel.tsx:16` · `best-time.ts:45` | `en-CA` / `en-GB` / `en-US` `DateTimeFormat` | **Latin** — but these are *internal keys* (ISO day bucketing, timezone offsets), not display |

**The convention this project holds: `latn` for all numbers, `arab` for all user-facing dates.**
Nobody wrote that down — it is an emergent consequence of `en-US` for `NumberFormat` and
`ar-EG` for display `DateTimeFormat`. There is **no `NUMERALS` setting** and no central place
to change it. Digits are not hard-coded in strings; everything goes through `Intl`.

When resolving the incoming `NUMERALS` conflict: picking `latn` globally means adding
`-u-nu-latn` to the four `ar-EG` display formatters; picking `arab` globally means changing
seven `en-US` `NumberFormat` calls. **Either way, `lib/utils.ts` and `lib/time/zones.ts` are
the choke points.**

## 6.4 Logical vs physical properties

**Predominantly logical, 4:1.** Measured across all 164 `.ts`/`.tsx` files plus `globals.css`
(via Node, so files with `[id]` in the path were included — a first PowerShell attempt silently
skipped 7 of them because `[` is a wildcard there):

```
files scanned: 165
logical  : 36   (ps-/pe-/ms-/me-/start-/end-/*-inline)
physical : 9    (pl-/pr-/ml-/mr-/left-/right-)
ratio    : 4.00 : 1
```

The 9 physical uses are concentrated in absolutely-positioned decorative elements
(`decor/reels-mosaic.tsx`, `ai-insight-card.tsx`, `publishing/publish-modal.tsx`) where the
author pinned a visual to a physical edge on purpose. **RTL rework needed when strictly-logical
incoming components sit beside these: minimal.** The codebase is already logical-first, and
`tailwind.config.ts`'s own header comment states the convention explicitly.

---

# §7 · Auth and session — critical for the subdomain split

## 7.1 Auth provider

**Supabase Auth**, via `@supabase/ssr` 0.5.2 + `@supabase/supabase-js` 2.45.6. Three clients:

```typescript
// e:\n8n ERP ZAC CODES\app\src\lib\supabase\server.ts
import { createServerClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { getClientEnv } from '@/lib/env'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import type { Database } from '@/types/db'

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * Uses the anon key + the user's session cookies → RLS applies (Constitution §8).
 * Runs over the resilient fetch (forced DNS + retry) so the app keeps working
 * even when the host's DNS is flaky — the browser only ever talks to this server.
 */
export function createSupabaseServerClient(): SupabaseClient<Database> {
  const cookieStore = cookies()
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = getClientEnv()

  return createServerClient<Database>(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    global: { fetch: resilientFetch },
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        // In Server Components cookie writes throw; the middleware refreshes the
        // session instead, so we can safely ignore that case.
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options)
          })
        } catch {
          /* called from a Server Component — safe to ignore */
        }
      },
    },
  })
}
```

```typescript
// e:\n8n ERP ZAC CODES\app\src\lib\supabase\middleware.ts
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request })

  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = getClientEnv()

  const supabase = createServerClient<Database>(
    NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          )
        },
      },
    },
  )

  // Touch the session so an expired access token gets refreshed into the cookie.
  await supabase.auth.getUser()

  return response
}
```

Also `lib/supabase/admin.ts` (service-role, server-only) and `lib/supabase/client.ts`
(browser — but see 7.2).

## 7.2 Session storage

**Cookie-based, set entirely by `@supabase/ssr` with its defaults. No attribute is customised
anywhere in this codebase.**

An exhaustive grep for `cookieOptions|domain:|Domain=|sameSite|httpOnly|secure:|maxAge|COOKIE`
across all of `app/src` returns **five hits, and all five are the OAuth CSRF state cookie — not
the session cookie:**

```
lib/oauth/session.ts:23    httpOnly: true,
lib/oauth/session.ts:24    secure: true,
lib/oauth/session.ts:25    sameSite: 'lax' as const,
lib/oauth/session.ts:27    maxAge: STATE_TTL_SECONDS,
```

So for the **session** cookie:

| Attribute | Value | Source |
|---|---|---|
| **Name** | `sb-<project-ref>-auth-token` (+ `.0`/`.1` chunks when large) | `@supabase/ssr` default |
| **Domain** | 🔴 **not set → host-only** | no `cookieOptions` passed anywhere |
| **Path** | `/` | library default |
| **SameSite** | `Lax` | library default |
| **Secure** | `true` in production | library default |
| **HttpOnly** | `true` (set server-side) | library default |

The exact `name`/`Path`/`SameSite`/`Secure`/`HttpOnly` values are **library defaults for
`@supabase/ssr` 0.5.2**, not values read out of this repo — the repo simply never overrides
them. If they need byte-for-byte confirmation, read
`node_modules/@supabase/ssr/dist/main/createServerClient.js` or inspect a live `Set-Cookie`.
`Domain` can be stated with certainty **as absent**, because setting it requires a
`cookieOptions` argument that does not exist in this codebase.

## 7.3 Cookie Domain — 🔴 HOST-ONLY

**This is the single most likely way the migration breaks in production.**

There is no `cookieOptions: { domain: '.uwumat9.com' }` on either `createServerClient` call.
A session established on `uwumat9.com` will carry `Domain` unset, meaning the browser sends it
**only** to `uwumat9.com` — never to `dashboard.uwumat9.com`. Every signup and every login on
the apex would dead-end at the dashboard's `redirect('/login')` gate, in an infinite bounce.

The fix is one option object on **both** `lib/supabase/server.ts` and
`lib/supabase/middleware.ts` (they must agree, or the middleware will refresh a cookie the
server client cannot read):

```ts
createServerClient(url, key, {
  cookieOptions: { domain: '.uwumat9.com', sameSite: 'lax', secure: true, path: '/' },
  cookies: { /* … */ },
})
```

Two follow-on consequences worth planning for:

- A leading-dot domain cookie is sent to **every** `*.uwumat9.com` host. Acceptable here, but
  it is a widening of scope.
- **Existing sessions will be invalidated.** Host-only and domain cookies with the same name
  coexist and the browser may send both; safest is to accept that every current user is logged
  out once at cutover.

## 7.4 Login form, signup form, and what they submit to

Both live in **one** client component, `app/src/app/(auth)/login/login-form.tsx` (232 lines),
which renders a mode-toggled panel. Wiring:

```
login-form.tsx:4    import { useFormState, useFormStatus } from 'react-dom'
login-form.tsx:9    import { loginAction, signupAction, type LoginState } from './actions'
login-form.tsx:67   const [mode, setMode] = useState<LoginMode>('password')
login-form.tsx:68   const [state, formAction] = useFormState<LoginState, FormData>(loginAction, null)
login-form.tsx:73   <input type="hidden" name="mode" value={mode} />
login-form.tsx:45   name="email"     type="email"
login-form.tsx:82   name="password"  type="password"
login-form.tsx:100  onClick={() => setMode(mode === 'password' ? 'magic' : 'password')}
login-form.tsx:112  const [state, formAction] = useFormState<LoginState, FormData>(signupAction, null)
login-form.tsx:138  name="password"  type="password"
```

**These are the exact names the incoming auth pages must call** — Server Actions in
`app/src/app/(auth)/login/actions.ts`:

| Export | Signature | Behaviour |
|---|---|---|
| **`loginAction`** | `(prev: LoginState, formData: FormData) => Promise<LoginState>` | Reads `mode` (`'password'`\|`'magic'`), `email`, `password`. Rate-limits **10 / 5 min** per email+IP. `magic` → `signInWithOtp` with `emailRedirectTo: ${origin}/auth/callback`. `password` → `signInWithPassword` → `redirect('/overview')`. |
| **`signupAction`** | `(prev: LoginState, formData: FormData) => Promise<LoginState>` | zod-validated (`email` + `password` min **8**). Rate-limits **5 / 10 min**. `signUp` with `emailRedirectTo: ${origin}/auth/callback`. Detects "already registered" via empty `identities`. If `data.session` → `redirect('/overview')`, else returns a check-your-inbox message. |
| **`signOut`** | `() => Promise<void>` (in `lib/auth/actions.ts`) | `supabase.auth.signOut()` → `redirect('/login')`. |

`LoginState = { ok: boolean; message: string } | null`. Both use **`useFormState` from
`react-dom`** — the React 18 API, *not* React 19's `useActionState`. If the incoming pages use
`useActionState`, they will not run on React 18.3.1.

Full source of `actions.ts`, since the incoming pages must match it exactly:

```typescript
// e:\n8n ERP ZAC CODES\app\src\app\(auth)\login\actions.ts
'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { rateLimit } from '@/lib/guardrails/rate-limit'

export type LoginState = { ok: boolean; message: string } | null

const LOGIN_LIMIT = 10
const LOGIN_WINDOW_MS = 5 * 60 * 1000
const SIGNUP_LIMIT = 5
const SIGNUP_WINDOW_MS = 10 * 60 * 1000
const PASSWORD_MIN_LENGTH = 8

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const mode = String(formData.get('mode') ?? 'password')
  const email = String(formData.get('email') ?? '').trim()
  const password = String(formData.get('password') ?? '')

  if (!email) return { ok: false, message: 'اكتب الإيميل.' }

  const limit = rateLimit(rateLimitKey('login', email), LOGIN_LIMIT, LOGIN_WINDOW_MS)
  if (!limit.allowed) {
    return { ok: false, message: 'محاولات كتير أوي — استنى شوية وحاول تاني.' }
  }

  const supabase = createSupabaseServerClient()

  if (mode === 'magic') {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${getOrigin()}/auth/callback` },
    })
    if (error) return { ok: false, message: friendlyLoginError(error.message) }
    return { ok: true, message: 'بعتنا لك رابط دخول على الإيميل ✉️' }
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return { ok: false, message: friendlyLoginError(error.message) }

  redirect('/overview')
}

const signupSchema = z.object({
  email: z.string().trim().email('اكتب إيميل صحيح.'),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `كلمة السر لازم تكون ${PASSWORD_MIN_LENGTH} أحرف على الأقل.`),
})

export async function signupAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = signupSchema.safeParse({
    email: String(formData.get('email') ?? ''),
    password: String(formData.get('password') ?? ''),
  })
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }
  }
  const { email, password } = parsed.data

  const limit = rateLimit(rateLimitKey('signup', email), SIGNUP_LIMIT, SIGNUP_WINDOW_MS)
  if (!limit.allowed) {
    return { ok: false, message: 'محاولات كتير أوي — استنى شوية وحاول تاني.' }
  }

  const supabase = createSupabaseServerClient()
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${getOrigin()}/auth/callback` },
  })
  if (error) return { ok: false, message: friendlySignupError(error.message) }

  if (data.user && data.user.identities?.length === 0) {
    return { ok: false, message: 'الإيميل ده مسجّل بالفعل — سجّل دخولك بدلًا من إنشاء حساب.' }
  }

  if (data.session) redirect('/overview')

  return {
    ok: true,
    message: 'تم إنشاء الحساب! 🎉 راجع بريدك واضغط على رابط التأكيد لتفعيل حسابك ✉️',
  }
}

function rateLimitKey(action: string, email: string): string {
  const clientId = headers().get('x-forwarded-for') ?? 'local'
  return `${action}:${email.toLowerCase()}:${clientId}`
}

function getOrigin(): string {
  const h = headers()
  const host = h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

… (26 more lines: friendlyLoginError / friendlySignupError message mappers)
```

🔴 **`getOrigin()` derives the callback URL from the request `Host` header.** After the split,
a signup on `uwumat9.com` sets `emailRedirectTo` to `https://uwumat9.com/auth/callback` — but
**`/auth/callback` is a dashboard route.** Either that route must also exist on the apex, or
`getOrigin()` must be pinned. Note `lib/oauth/index.ts` already solves this for platform OAuth
via an `APP_URL`-first `getPublicOrigin()` helper — **`getOrigin()` here does not use it.**
Reusing it is probably the right fix.

**There is no forgot-password / reset flow at all** — no `resetPasswordForEmail` call anywhere.
The incoming `/forgot` page is net-new functionality, not a reskin.

## 7.5 Protected-route enforcement

**A server-side layout guard, not middleware.**

```tsx
// e:\n8n ERP ZAC CODES\app\src\app\(dashboard)\layout.tsx
export const dynamic = 'force-dynamic'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) {
    return <SetupNotice />
  }

  const supabase = createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, email, role')
    .eq('user_id', user.id)
    .maybeSingle()

  const displayName = profile?.display_name ?? user.email ?? 'المالك'
  const email = profile?.email ?? user.email ?? ''
  // The Appearance controls are owner-only. This gates on the `role` column
  // (which was already being selected and then ignored) instead of a hardcoded
  // personal email — that literal broke the moment the owner's address changed,
  // and silently granted the panel to anyone who happened to hold it.
  const isAdmin = profile?.role === 'owner'

  return (
    <AppearanceProvider>
      <CurrencyProvider>
        <AppBackdrop />
        <div className="flex min-h-screen">
          <Sidebar userName={displayName} isAdmin={isAdmin} />
          <div className="flex min-h-screen flex-1 flex-col">
            <Topbar userName={displayName} email={email} />
            <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6 lg:p-8">
              <PageTransition>{children}</PageTransition>
            </main>
          </div>
        </div>
      </CurrencyProvider>
    </AppearanceProvider>
  )
}
```

**The entire dashboard is protected by one `if (!user) redirect('/login')` in this layout.**
The middleware deliberately does not enforce anything (it fails open on network blips). API
routes are protected individually; `/api/cron/publish-due` uses a constant-time shared-secret
comparison instead of a session.

> ⚠️ The incoming system replaces `components/shell/` (Topbar, Sidebar, 8 files). **This layout
> is not just shell — it is the auth gate, the profile fetch, the role check, and three context
> providers.** Swapping it for a visual equivalent removes authentication from the entire
> dashboard. Flagged again in §9.2.

## 7.6 Post-login / post-signup destinations

After login: `redirect('/overview')`. After signup: `redirect('/overview')` when a session
exists, otherwise an inbox message. Both **RELATIVE**. Sign-out: `redirect('/login')`,
relative. The login page's already-signed-in bounce: `redirect('/overview')`, relative.

🔴 **All four break across the subdomain move.** With auth on `uwumat9.com`,
`redirect('/overview')` resolves to `uwumat9.com/overview` — a 404 (or, if the apex is the Next
app, a page whose layout immediately redirects to `/login`, producing a loop). These need
absolute URLs built from a `DASHBOARD_URL` env var. Note that `redirect()` from a Server Action
to a **different origin** is not something Next's `redirect()` does natively for external URLs
in all cases — verify the approach; a `NextResponse.redirect` in a route handler, or a
client-side `window.location`, may be needed.

## 7.7 Email verification, OAuth, magic links, 2FA

| Mechanism | Present | Callback URL |
|---|---|---|
| **Email verification** | ✅ Yes — Supabase confirmation, `emailRedirectTo: ${origin}/auth/callback` | `/auth/callback` |
| **Magic links** | ✅ Yes — `signInWithOtp`, the login form's second mode | `/auth/callback` |
| **OAuth (user sign-in)** | ❌ **No.** No `signInWithOAuth` anywhere — users authenticate by password or magic link only. | — |
| **2FA / MFA** | ❌ No | — |

There **is** extensive OAuth, but it is for **connecting publishing platforms**, not for
signing in. Those callbacks are registered in five external consoles and must not move:

```
https://dashboard.uwumat9.com/auth/youtube/callback
https://dashboard.uwumat9.com/auth/tiktok/callback
https://dashboard.uwumat9.com/auth/facebook/callback
https://dashboard.uwumat9.com/auth/instagram/callback   (shares the Facebook Meta app)
https://dashboard.uwumat9.com/auth/snapchat/callback
```

Since the dashboard **stays** on `dashboard.uwumat9.com`, these are safe — provided
`/auth/[platform]/callback` remains a dashboard route and does not migrate to the apex with the
other auth pages. **Do not move `/auth/*` just because it looks like auth.**

---

# §8 · Data layer and state

## 8.1 How the frontend gets data

**Server Components calling Supabase directly, plus Server Actions for writes. No REST layer,
no tRPC, no GraphQL, no React Query/SWR.** There is a `lib/supabase/client.ts` browser client,
but the codebase comments are explicit that the browser never talks to Supabase directly; data
flows through the server.

Representative read:

```typescript
// e:\n8n ERP ZAC CODES\app\src\app\api\cron\publish-due\route.ts (excerpt)
  const admin = createSupabaseAdminClient()
  const nowIso = new Date().toISOString()

  const { data: due, error } = await admin
    .from('posts')
    .select('id, org_id, clip_id, platform, title, hashtags')
    .eq('status', 'scheduled')
    .lte('scheduled_at', nowIso)
    .order('scheduled_at', { ascending: true })
    .limit(BATCH)
  if (error) return NextResponse.json({ error: 'query failed' }, { status: 500 })
```

Client-side polling is hand-rolled: `components/activity/use-pipeline-status.ts` polls
`GET /api/pipeline/status` on an adaptive interval (2.5 s busy / 4 s panel-open / 15 s idle).

## 8.2 Client state

**React Context only. No Redux/Zustand/Jotai/MobX.** Two providers, both mounted in
`(dashboard)/layout.tsx`:

| Provider | File | Holds |
|---|---|---|
| `AppearanceProvider` | `components/appearance/appearance-context.tsx` | theme / glass / backdrop prefs, persisted to `localStorage` (`rf-theme`, `rf-glass`, `rf-bg-mode`, `rf-bg-image`) |
| `CurrencyProvider` | `components/currency-provider.tsx` | USD/EGP toggle, read by every price display |

Everything else is component-local `useState` / `useFormState`. **50 files are `'use client'`;
the other 114 are Server Components.**

## 8.3 API routes and Server Actions

| Route | Method | Purpose |
|---|---|---|
| `/api/health` | GET | Public liveness — **used by the Docker healthcheck** |
| `/api/pipeline/status` | GET | n8n run status for the activity centre; **also triggers the publish reconciler (a GET with writes, deliberate)** |
| `/api/connections/status` | GET | Per-platform connection state |
| `/api/connections/[platform]/insights` | GET | Platform analytics (YouTube real, Facebook partial) |
| `/api/connections/[platform]/oauth/start` | GET | Mints state/PKCE, 302s to the provider |
| `/api/cron/publish-due` | POST | Scheduler tick — fires due posts. Auth: `x-rf-secret`, constant-time compare |
| `/auth/callback` | GET | Supabase email-confirm / magic-link exchange |
| `/auth/[platform]/callback` | GET | Platform OAuth code exchange |

| Server Action file | Exports |
|---|---|
| `(auth)/login/actions.ts` | `loginAction`, `signupAction` |
| `lib/auth/actions.ts` | `signOut` |
| `(dashboard)/pipeline/actions.ts` | start clip job, approve/reject/reset, publish, delete |
| `(dashboard)/connections/actions.ts` | n8n connect/test/install |
| `(dashboard)/connections/oauth-actions.ts` | OAuth start/disconnect |
| `(dashboard)/connections/platform-actions.ts` | manual credential save, disconnect |
| `(dashboard)/profile/actions.ts` | save content profile |
| `(dashboard)/settings/actions.ts` | save settings |

## 8.4 Database

**Postgres via Supabase.** Schema directory: `supabase/migrations/` — 9 files, applied
**manually** (no migration runner in the app):

```
0001_schema.sql          0006_clips_dashboard.sql
0002_rls.sql             0007_source_dedup.sql
0003_n8n_connections.sql 0008_snapchat_platform.sql
0004_n8n_api_key.sql     0009_publish_studio.sql
0005_org_secrets.sql
supabase/seed.sql
```

19 tables, row-level security on all of them, hand-written types in `app/src/types/db.ts`
(covering 12 of the 19). **None of this is touched by a design migration** — but note that
`next build` does not validate it, so schema drift will not surface in the gates.

## 8.5 Environment variables (names only)

Referenced in `app/src` (11 distinct, all funnelled through the validated `lib/env.ts` — no raw
`process.env` in business code):

```
NEXT_PUBLIC_SUPABASE_URL       ← must exist at BUILD time (Next inlines it)
NEXT_PUBLIC_SUPABASE_ANON_KEY  ← must exist at BUILD time
SUPABASE_SERVICE_ROLE_KEY
STORAGE_BUCKET
R2_ACCOUNT_ID
R2_ACCESS_KEY_ID
R2_SECRET_ACCESS_KEY
R2_BUCKET
TOKEN_ENCRYPTION_KEY
APP_URL
```

`.env.example` exists at **both** the root and `app/`. Root additionally declares (names only):
`APP_DOMAIN`, `NODE_ENV`, `N8N_WEBHOOK_BASE`, `N8N_SHARED_SECRET`, `NVIDIA_API_KEY`,
`OLLAMA_BASE_URL`, `GOOGLE_API_KEY`, `AI_PRIMARY`, `AI_FALLBACK`, `YOUTUBE_CLIENT_ID`,
`YOUTUBE_CLIENT_SECRET`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `FACEBOOK_APP_ID`,
`FACEBOOK_APP_SECRET`.

> ⚠️ **`APP_URL` already exists and is already used by `lib/oauth/index.ts`'s
> `getPublicOrigin()`** to defeat exactly the reverse-proxy origin problem the subdomain split
> will hit. Reuse it; do not invent a parallel variable.

---

# §9 · The components that will be replaced

## 9.1 Full inventory — 79 component files

| Path | Export(s) | What it is |
|---|---|---|
| `components/ui.tsx` | `Card`, `CardBody`, `PageHeader`, `SectionTitle`, `Badge`, `EmptyState` | **The entire "design system" — 115 lines, one file, 6 primitives.** |
| `components/kpi-card.tsx` | `KpiCard` | Metric tile: value, delta, sparkline, link |
| `components/ai-insight-card.tsx` | `AiInsightCard` | Generated-insight panel |
| `components/submit-button.tsx` | `SubmitButton` | `useFormStatus` pending button |
| `components/setup-notice.tsx` | `SetupNotice` | Shown when Supabase env is missing |
| `components/sidebar.tsx` | `Sidebar` | Primary nav (12 items) + clock + admin gate |
| `components/topbar.tsx` | `Topbar` | Activity pill, world clock, currency, user menu |
| `components/mobile-nav.tsx` | `MobileNav` | Drawer nav |
| `components/nav-items.ts` | `NAV`, `NavItem` | **Single source of truth for navigation** |
| `components/theme-toggle.tsx` | `ThemeToggle` | light/dark, writes `localStorage` |
| `components/currency-provider.tsx` / `currency-toggle.tsx` | `CurrencyProvider`, `CurrencyToggle` | USD/EGP context |
| `components/world-clock.tsx` | `WorldClock` | 7-timezone chip |
| `components/charts/` — 9 files | `AreaTrend`, `CostBarChart`, `DonutChart`, `DualLineChart`, `GradientBars`, `RadialGauge`, `+ lazy`, `+ theme` | recharts wrappers + a shared palette module |
| `components/audience-map/` — 4 files | `AudienceMapCard`, `WorldChoropleth` | d3-geo/topojson choropleth |
| `components/hero/` — 4 files | `HeroSection`, `HeroOrb` | three.js/R3F animated orb |
| `components/decor/` — 3 files | `ReelsMosaic`, `Sparkline` | Pure decoration |
| `components/motion/` — 2 files | `PageTransition`, `FadeIn`/`Stagger`/`StaggerItem`/`Reveal`/`CountUp` | framer-motion primitives |
| `components/marketing/` — 10 files | `MarketingNav`, `Hero`, `HowItWorks`, `Features`, `StatsBand`, `FinalCta`, `Footer`, `Cta`, `ease` | **The landing page** |
| `components/activity/` — 8 files | `ActivityCentre`, `ActivityFeed`, `ActivityToasts`, `ActiveTaskCard`, `TaskVisuals`, `format`, `usePipelineStatus`, `useRunAnnouncements` | Live run monitor |
| `components/platforms/` — 6 files | `PlatformGrid`, `PlatformDrawer`, `OAuthConnect`, `ManualConnectForm`, `InsightsPanel`, `PlatformIcons` | Connections UI |
| `components/publishing/publish-modal.tsx` | `PublishModal` | Multi-platform publish + schedule |
| `components/clips/clip-edit-modal.tsx` | `ClipEditModal` | Caption/hashtag editor |
| `components/media/cover-image.tsx` | `CoverImage` | Signed-URL thumbnail with fallback |
| `components/appearance/` — 4 files | `AppearanceProvider`, `AppearancePanel`, `AppBackdrop`, `GradientBackdrop` | Theme/backdrop prefs |
| `(dashboard)/pipeline/clip-card.tsx` | `ClipCard` | **Shared by pipeline, content and studio** |
| `(dashboard)/*/…-form.tsx`, `…-controls.tsx`, `…-library.tsx`, `source-grid.tsx`, `source-workflow.tsx`, `top-clips-table.tsx`, `n8n-connect-form.tsx` | route-local | Page-specific composed UI |

## 9.2 Split by migration risk

**Atoms (safe to swap visually) — 14**
`Card` · `CardBody` · `PageHeader` · `SectionTitle` · `Badge` · `EmptyState` · `SubmitButton` ·
`KpiCard` · `AiInsightCard` · `Sparkline` · `ReelsMosaic` · `CoverImage` · `PlatformIcons` ·
`motion/primitives`

**Composed (swap with care — layout + copy) — 26**
`Sidebar` · `Topbar` · `MobileNav` · `WorldClock` · `CurrencyToggle` · `ThemeToggle` ·
`PageTransition` · all 10 `marketing/*` · all 6 chart wrappers · `AudienceMapCard` ·
`HeroSection`/`HeroOrb` · `AppearancePanel` · `AppBackdrop`/`GradientBackdrop` ·
`top-clips-table`

**🔴 Logic-bearing — CANNOT be replaced with a visual equivalent — 21**

| Component | What is baked in |
|---|---|
| **`(dashboard)/layout.tsx`** | **The auth gate.** `getUser()` → `redirect('/login')`, profile fetch, `role === 'owner'` admin gate, 3 providers. Replacing this with incoming `shell/` **removes authentication from the whole dashboard.** |
| **`(auth)/login/login-form.tsx`** | Two `useFormState` bindings to `loginAction`/`signupAction`, the hidden `mode` field, magic-link toggle, error rendering |
| **`pipeline/clip-card.tsx`** | The clip state machine's UI — approve/reject/reset/publish/delete actions, per-status button sets, published-platform icons. Used by **three** routes |
| **`publishing/publish-modal.tsx`** | Per-platform toggles, per-platform title/hashtag editing, schedule picker → `publishClipToTargets` |
| **`clips/clip-edit-modal.tsx`** | Caption/hashtag mutation |
| **`pipeline/pipeline-controls.tsx`** | URL paste + pre-flight duplicate check + `force=true` re-cut |
| **`content/content-library.tsx`** | Client-side status filtering |
| **`studio/source-grid.tsx`**, **`studio/[id]/source-workflow.tsx`** | Source→clip graph rendering from live data |
| **`connections/n8n-connect-form.tsx`** | n8n credential entry, connection test, workflow install |
| **`platforms/oauth-connect.tsx`**, **`manual-connect-form.tsx`**, **`platform-drawer.tsx`**, **`platform-grid.tsx`** | OAuth start/disconnect, secret entry, URL-param cleanup |
| **`platforms/insights-panel.tsx`** | Live analytics fetch + rendering |
| **`activity/*`** (8 files) | Adaptive polling loop, run classification, `aria-live` announcements, error toasts that persist until dismissed |
| **`profile/profile-form.tsx`**, **`settings/settings-form.tsx`** | Server-action forms with `[&>option]:` select styling |
| **`appearance/appearance-context.tsx`** | `localStorage` contract with the pre-paint script in `layout.tsx` — **must stay in sync or the theme flashes** |
| **`currency-provider.tsx`** | Read by every price display |

## 9.3 Icon system

**`lucide-react` 0.454.0, tree-shaken named imports. No sprite, no icon font, no per-file SVG
components.** Plus `components/platforms/platform-icons.tsx`, which holds hand-written brand
SVGs for the five publishing platforms — lucide has no reliable brand set.

**80 distinct icons in use** (79 glyphs + the `LucideIcon` type):

```
Activity, AlertTriangle, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpLeft,
ArrowUpRight, Award, BarChart3, Bell, Calendar, CalendarClock, CalendarDays,
ChartNoAxesCombined, Check, CheckCircle2, ChevronDown, Clapperboard, Clock,
Clock3, Coins, ExternalLink, Eye, Film, Flame, Gauge, Gift, Heart, ImageIcon,
Inbox, KeyRound, Layers, LayoutDashboard, LibraryBig, Lightbulb, LineChart,
Link2, Loader2, LogIn, LogOut, LucideIcon, Mail, Menu, MessageCircle,
MessageSquare, Moon, MoreVertical, MousePointerClick, Pencil, PieChart, Play,
PlayCircle, PlugZap, RefreshCw, Rocket, RotateCcw, Save, Scissors, Search, Send,
Settings, Share2, ShieldCheck, Sliders, Sparkles, SquareDashed, Sun, Trash2,
TrendingUp, Unplug, Upload, UserPlus, UserRound, Users, Wand2, Wrench, X,
XCircle, Youtube, Zap
```

> ⚠️ The incoming `Icon` component has a **fixed name union**. Mapping 79 lucide names onto it
> is a real task. Several are semantically specific and unlikely to have direct equivalents:
> `ChartNoAxesCombined`, `SquareDashed`, `Clapperboard`, `LibraryBig`, `PlugZap`, `Unplug`,
> `MousePointerClick`, `Wand2`, `Clock3`. **Plus:** the five brand SVGs in
> `platform-icons.tsx` are not lucide at all and have no design-system equivalent — they must
> survive as-is.

## 9.4 Existing design system / Storybook / tokens

**No Storybook, no separate token file.** The "design system" is three artefacts:
`app/tailwind.config.ts` (§3.2, pasted in full), `app/src/app/globals.css` (`:root` custom
properties, §3.6, all values listed), and `components/ui.tsx` (6 primitives, 115 lines).

There is also `components/charts/theme.ts` — a shared chart palette module, which is a de-facto
token file for anything recharts renders (it exists because recharts writes axis ticks as SVG
presentation attributes where `var()` does not resolve, so those values must be literal hex).

`app/components.json` is a **shadcn config with no shadcn installation** — a dead artefact.

## 9.5 Load-bearing and fragile

| Component | Why a visual change breaks behaviour |
|---|---|
| **`appearance/appearance-context.tsx` ↔ the inline script in `layout.tsx`** | They share an undeclared contract over four `localStorage` keys (`rf-theme`, `rf-glass`, `rf-bg-mode`, `rf-bg-image`) and the `data-theme`/`data-bg` attributes. Change either side alone → theme flash on every load, or a stuck theme. |
| **`activity/*`** | Timing constants are tuned to real n8n behaviour (per-trigger-kind ETAs, a 98 % progress cap, 15-min stuck threshold matched to the reconciler). Errors **persist until dismissed** and carry the real n8n message — a redesign that auto-dismisses them re-introduces the silent-failure bug this was built to fix. `aria-live="polite"` is load-bearing for accessibility. |
| **`pipeline/clip-card.tsx`** | Button sets are keyed to clip status. A design pass that "tidies" the action row can expose a publish button on a non-approved clip — the server rejects it, but the UI would be lying. |
| **`(dashboard)/layout.tsx`** | Auth gate (see 9.2). |
| **`components/charts/theme.ts`** | `axis: '#718096'` is a deliberate single literal that clears AA on **both** themes because `var()` cannot resolve there. Tokenising it will silently fail. |
| **`media/cover-image.tsx`** | Handles expired signed URLs (R2 objects are deleted after 10 days) with a graceful fallback. A naive `<img>` swap turns every old clip into a broken image. |
| **`.ltr` utility** | Applied to **inline** spans only. Applying it to a block flips that block's alignment. Four instances of exactly this bug were fixed in the last reskin. |

---

# §10 · Assets, quality gates, and things that must not change

## 10.1 public/

`app/public/` contains exactly one file:

| File | Size | Flag |
|---|---|---|
| `bg.jpg` | **427,918 B (418 KB)** | ⚠️ Under the 500 KB bar, but it is the only asset and it is large. |

Also `app/src/app/icon.svg` (473 B) — the favicon, served from the App Router, not `public/`.

## 10.2 Logo and brand assets

**There is no logo file.** No `logo.svg`, no wordmark, no brand image anywhere in `app/`.
Branding is **typographic only**: the string `مصنع الريلز` / `Reels Factory` rendered in Plus
Jakarta Sans / IBM Plex Sans Arabic, plus `icon.svg` as the favicon. The separate
`uwumat9-site/assets/` may hold brand files — not enumerated, as it is outside the Next app.

## 10.3 Images

**Plain `<img>`. `next/image` is used ZERO times.** 3 raw `<img>` tags. `next.config.mjs` has
**no `images` block**, so no `remotePatterns` and no `domains` are configured.

> ⚠️ **If the incoming system uses `next/image` for remote media, it will fail immediately.**
> Clip thumbnails come from signed R2/Supabase URLs; `next/image` would need `remotePatterns`
> for `*.r2.cloudflarestorage.com` and `*.supabase.co` — and the CSP `img-src` already allows
> those, so the two configs must be kept in agreement. Also note that signed URLs expire in 1
> hour and the objects themselves are lifecycle-deleted after 10 days, which interacts badly
> with Next's image cache.

## 10.4 Tests

**NONE. Zero test files, zero test framework.** No `*.test.*`, no `*.spec.*`, no
`vitest.config.*`, no `jest.config.*`, no `playwright.config.*`, no test script in either
`package.json`.

> 🔴 **There is no automated way to detect a regression from this migration.** The only gates
> are `tsc --noEmit` and `next lint` — and by construction, **neither one detects a dead
> Tailwind class.** That is precisely the failure mode §4 is about. Manual visual QA of all 17
> routes in both themes is the only available verification.

## 10.5 Analytics and third-party scripts

**None.** No analytics, no tag manager, no pixel, no Sentry. The only `<script>` in the app is
the inline theme pre-paint script in `layout.tsx` (§3.7), which contains no IDs. Nothing to
preserve.

## 10.6 Must not change

| # | Item | Why |
|---|---|---|
| 1 | **OAuth redirect URIs** — `https://dashboard.uwumat9.com/auth/{youtube,tiktok,facebook,instagram,snapchat}/callback` | Registered in five external developer consoles. Changing host or path breaks live publishing and requires re-approval on each platform. **`/auth/*` must stay on the dashboard subdomain** even though it looks like auth. |
| 2 | **`uwumat9.com/terms` and `uwumat9.com/privacy`** | Submitted to TikTok, Meta and Google for app review. Third-party-verified URLs. |
| 3 | The other 10 static-site pages | `/about` `/aup` `/careers` `/contact` `/faq` `/features` `/partners` `/pricing` `/tools` `/` — currently served by Cloudflare Pages at the apex. **The target routing puts the Next landing page at that same apex.** Whatever answers `uwumat9.com/` after the move must not 404 the other ten. |
| 4 | **`GET /api/health` returning 200** | The Docker healthcheck calls it. If it breaks, `docker compose up` never reports healthy and the deploy script fails after 40 retries. |
| 5 | **`POST /api/cron/publish-due` + the `x-rf-secret` header** | Called by a live n8n Schedule trigger. Breaking it silently stops all scheduled publishing. |
| 6 | **`GET /api/pipeline/status`** | Polled by the dashboard **and** runs the publish reconciler as a side effect. If the activity centre is redesigned away, stuck clips are never repaired. |
| 7 | **The four `localStorage` keys** `rf-theme` `rf-glass` `rf-bg-mode` `rf-bg-image` | Contract between the pre-paint script and `AppearanceProvider`. |
| 8 | **`NEXT_PUBLIC_*` at build time** | Inlined by Next; passed as Docker build args. A build without them produces a bundle that cannot reach Supabase. |
| 9 | **`TOKEN_ENCRYPTION_KEY`** | 🔴 Rotating or losing it makes **every stored platform token permanently undecryptable**. Not a design concern, but it lives in the same `.env` a careless deploy touches. |
| 10 | **Traefik labels in `docker-compose.yml`** | ``Host(`dashboard.uwumat9.com`)`` + `n8n_default` external network. The compose file **fails outright** if that network is absent. |
| 11 | **Arabic RTL and the IBM Plex Sans Arabic fallback** | Plus Jakarta Sans has no Arabic glyphs. Dropping the fallback loses the typeface for 100 % of visible text. |
| 12 | Currency toggle (USD/EGP) and the 7-zone world clock | Owner-facing features wired through context into many price/time displays. |

## 10.7 Things that were surprising

1. **🔴 The apex/subdomain split is not a routing change — it is a hosting change.** The brief
   reads as though `uwumat9.com` and `dashboard.uwumat9.com` are two paths through one Next
   app. They are not: the apex is Cloudflare Pages serving a **separate, gitignored,
   hand-written static site**, and Traefik only routes `dashboard.uwumat9.com` to the Next
   container. Putting the incoming landing page at the apex means either moving the apex DNS to
   the VPS (and re-homing 10 legal/marketing pages, two of which are under third-party review)
   or deploying the Next app twice. **This should be decided before any code is written.**
2. **🔴 `uwumat9-site/` is excluded from git** (`.gitignore:57`, comment: *"Standalone site (own
   git repo, deployed separately to Vercel)"*). The comment is also **stale** — it is deployed
   to **Cloudflare Pages**, not Vercel. A live customer-facing surface is outside version
   control and outside this repo's history.
3. **This project already made the same bet, twice.** `tailwind.config.ts` overrides
   `fontSize`/`fontWeight`/`borderRadius`/`boxShadow` deliberately, with a comment explaining
   that it "makes ~90 existing UI files conform without touching their call sites". The header
   also records this as the **sixth** reskin on the same token rails (fintech-dark → Apple Glass
   → Raw Studio → Rhombus → Apple → Vision UI). Class names like `.card`, `.btn-pop`,
   `.overlay-glass` are **historical** — their names survived five redesigns while their
   implementations flipped completely. Do not read intent from a class name here.
4. **Two ESLint configs, one dead.** Root `eslint.config.mjs` (flat, typed-linting, strict
   rules) is never executed — `next lint` reads `app/.eslintrc.json`, and the flat config's own
   dependencies (`@eslint/js`, `typescript-eslint`) are in neither `package.json`. An abandoned
   migration.
5. **`app/components.json` is a shadcn config with no shadcn.** No `components/ui/` tree, no
   `cva`, no Radix. Dead file that will mislead any tool that probes for shadcn.
6. **Three stale workflow builders.** `n8n/workflows/build-workflow.mjs`, `build-resolver.mjs`,
   `build-publish.mjs` were superseded by `build-unified.mjs`; running any of them registers
   **duplicate webhook paths**. Documented as tech debt, not deleted.
7. **The whole design system is 115 lines.** `components/ui.tsx` exports six primitives. There
   is no `Button` component at all — buttons are the `.btn-pop`/`.btn-ghost`/`.btn-info`/
   `.btn-utility` classes in `globals.css`, applied by hand. The incoming `components/ui/` (19
   files including `Button`) is a substantial **increase** in structure, which is good, but it
   means "replace the Button component" has no target — it is a find-and-replace across every
   `.btn-*` call site.
8. **`GET /api/pipeline/status` performs writes.** Deliberate and documented (the poll is the
   cheapest available heartbeat for the reconciler), but it will surprise anyone who assumes
   GETs are safe to cache, prefetch, or dedupe.
9. **Node 24 locally vs. `engines: >=20`.** Not currently breaking anything, but `npm install`
   on Node 24 can resolve differently from the CI-less Docker build.
10. **`app/tsconfig.tsbuildinfo` is a build artefact.** It is gitignored, but `incremental: true`
    means every `typecheck` rewrites it — worth knowing when diffing working trees.

---

# Ambiguities left unresolved

1. **Does the incoming config also replace `maxWidth`, `lineHeight` and `boxShadow`?** The §4
   scales do not list them, but the brief's examples name `max-w-md` and `leading-6` as
   casualties. 20 more distinct classes hang on this — including `max-w-7xl` on the dashboard's
   main content wrapper and `shadow-glow`/`shadow-product`, which are custom keys in the current
   config. Reported separately as "Ambiguous"; **not** included in the A/B/C totals.
2. **Which host actually serves `uwumat9.com/` after the migration?** See 10.7 item 1. This
   changes whether the split is a cookie-domain problem or a full re-hosting project.
3. **Does the incoming `Icon` union cover the 79 lucide glyphs, and what happens to the 5
   hand-written platform brand SVGs?**
4. **Does the incoming auth code use `useActionState` (React 19) or `useFormState` (React 18)?**
   This project is on React 18.3.1.
5. **Should `/auth/[platform]/callback` stay on the dashboard when the other auth routes move to
   the apex?** It must (10.6 item 1), but the brief groups all auth together.

---

# SUMMARY FOR THE MIGRATION AGENT

```
- Framework: Next.js 14.2.35 (incoming targets 14.2.18) · React 18.3.1 · monorepo, Next project lives at <repo>/app, App Router at <repo>/app/src/app — every incoming path needs an `app/src/` prefix
- Router: App Router only. No pages/. 17 pages + 8 route handlers, ALL force-dynamic. No /signup, no /forgot — those URLs do not exist yet.
- Tailwind: YES, 3.4.15 · and it ALREADY REPLACES fontSize, fontWeight, borderRadius, boxShadow (theme.*, not theme.extend.*). colors/fontFamily/backgroundImage are extended. spacing, letterSpacing, lineHeight, screens, zIndex, maxWidth are untouched defaults.
- Token casualties: A=71 B=103 C=11 (185 distinct, 1,222 occurrences) across 56 files
  + 20 ambiguous (max-w-*, leading-*, shadow-glow/product) pending the maxWidth/lineHeight/boxShadow answer
  → 3.7x the ~50 "mechanical sweep" threshold. Group B is not stragglers — it is the ENTIRE semantic palette (bg/fg/muted/card/card2/surface/border/divider/brand/success/warning/danger/tile), with no mechanical mapping onto paper/canvas/ink/brand-N. Recommend prefix or scoped-layer coexistence.
  ⚠️ `text-ink` exists in BOTH systems with OPPOSITE meanings (here --ink = hairline colour; there ink = text). Silent visual inversion, not a blank render.
  ⚠️ `brand` has no DEFAULT incoming, so bare bg-brand/text-brand/border-brand die despite the name surviving. Same for success/warning/critical/info.
  ⚠️ 28 globals.css component classes (.card .btn-pop .chip .input-base .surface-chrome .ring-gradient …) are invisible to class-scale analysis and need porting regardless.
  Arbitrary values: 41 distinct / 93 occurrences (~7%) already bracket-escaped and safe.
- RTL: YES (<html lang="ar" dir="rtl">, single global declaration) · logical:physical = 4.00 : 1 (36 logical, 9 physical, measured across 165 files). The 9 physical uses are deliberate decorative pins. Minimal rework.
- Numerals: MIXED and unintentional — `latn` for ALL numbers (7x Intl.NumberFormat('en-US')), `arab` for ALL display dates (4x Intl.DateTimeFormat('ar-EG') → ٢٩‏/٠٧‏/٢٠٢٦, verified empirically). No NUMERALS setting exists. Choke points: lib/utils.ts and lib/time/zones.ts.
- Auth provider: Supabase Auth (@supabase/ssr 0.5.2). Password + magic link only — NO social OAuth sign-in, no 2FA, no password reset flow at all. The extensive OAuth in this repo is for PUBLISHING platforms, not login.
- Session cookie Domain: 🔴 NOT SET → HOST-ONLY. Zero `cookieOptions` anywhere in app/src; the only cookie attributes in the codebase belong to the OAuth CSRF state cookie. A session made on uwumat9.com will NOT reach dashboard.uwumat9.com. Fix needs `cookieOptions.domain = '.uwumat9.com'` on BOTH lib/supabase/server.ts AND lib/supabase/middleware.ts, and will log out all existing sessions once.
- Logic-bearing components that cannot be visually swapped: 21 — headlined by (dashboard)/layout.tsx, which IS the auth gate (getUser → redirect('/login') + role check + 3 providers); login-form.tsx (bound to loginAction/signupAction via React 18 useFormState); clip-card.tsx (status→action state machine, used by 3 routes); publish-modal.tsx; the 8-file activity/* subsystem; both connect forms; appearance-context.tsx (localStorage contract with the pre-paint script).
- Pre-existing build/typecheck/lint failures: NONE. `tsc --noEmit` clean, `next lint` reports "✔ No ESLint warnings or errors". `next build` was not run. Note: tsconfig is stricter than default (noUncheckedIndexedAccess, noImplicitOverride) — incoming code that indexes without a guard will fail here.
- Biggest risk: the apex/subdomain split is a HOSTING change, not a routing change. uwumat9.com is currently served by Cloudflare Pages from `uwumat9-site/` — a separate, GITIGNORED, hand-written static site whose /terms and /privacy are under active TikTok/Meta/Google app review — while Traefik routes ONLY dashboard.uwumat9.com to the Next container. Moving the landing page to the apex means re-homing 10 legal/marketing pages and either moving apex DNS to the VPS or deploying Next twice. Second-biggest: the host-only session cookie above. Third: ZERO tests, and neither tsc nor lint can detect a dead Tailwind class — the exact failure mode of §4 has no automated detector here.
- Items marked UNKNOWN:
  1. tailwindcss version inside node_modules (package.json pins 3.4.15 exactly with a committed lockfile; not opened, to stay read-only over a 28,708-file tree). Verify: node -p "require('tailwindcss/package.json').version"
  2. Exact session-cookie name/Path/SameSite/Secure/HttpOnly VALUES — these are @supabase/ssr 0.5.2 library defaults, never overridden in this repo. Domain absence is certain; the rest needs a live Set-Cookie or a read of node_modules/@supabase/ssr.
  3. Search-index status and ad/email link inventory for existing URLs — not determinable from the repo; no network access used.
```
