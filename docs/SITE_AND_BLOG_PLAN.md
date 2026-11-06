# SITE_AND_BLOG_PLAN — retire the static site, then add the blog

> **بالعربي، السطر الواحد:** الموقع الجديد **متبني خلاص** — الدومين بس هو اللي
> لسه بيشاور على القديم. فمش هنعيد بناء ديزاين؛ هنحوّل الدومين ونمسح القديم.
> وبعدها المدونة بتبقى صفحة عادية في نفس التطبيق، مش مشروع تاني.

> **Status (2026-11-06).** Phase A is done another way: the apex is the Next.js app, on the same Worker
> as the dashboard, in `app/(site)/` (ADR-063), and `uwumat9-site/` left `main` (ADR-061). Phase B, the
> blog, is not built (`PRD-6`). Re-read it against today's code first (the next migration is `0019`;
> `lib/plans/` and `useStudio()` are archived; the design is Liquid Glass, ADR-060). What follows is kept
> as it was written.

---

## 1. The finding this plan is built on

Measured 2026-07-31, live:

| | `www.uwumat9.com` (Cloudflare Pages) | `dashboard.uwumat9.com` (Next.js) |
|---|---|---|
| Design | **`#030c1d` — retired Vision UI** | persimmon `#D9542B` / paper `#FBFAF7` ✅ |
| `/about` `/features` `/pricing` | old design | **exists, current design, HTTP 200** |
| `/faq` `/contact` `/partners` `/careers` | old design | **exists, current design, HTTP 200** |
| `/privacy` `/terms` `/aup` | old design | **exists, current design, HTTP 200** |
| Real 404 | ❌ everything returns 200 | ✅ Next.js |
| Sitemap / metadata per route | ❌ | partially |

**The marketing site was already rebuilt** during the persimmon transplant — as
routes inside `app/`. Nobody pointed the domain at it. `uwumat9-site/` has been
dead weight since, and it is what the public and every platform reviewer sees.

**So the task is not "port the design". It is "switch the door and delete the
old building".**

---

## 2. The decision

**`uwumat9.com` is served by the Next.js app. `uwumat9-site/` is deleted.**

### Why this and not "restyle the static site"

- **One design system.** Two front-ends have drifted twice already (Apple →
  Vision UI → persimmon); the static one lost both times. A second codebase does
  not stay in sync — it stays behind.
- **One source for the numbers.** Pricing on the app's landing page is derived
  from `lib/plans/catalog.ts` (ADR-040). The static page hand-wrote its tiers and
  every figure was wrong. Deleting it removes the drift structurally.
- **The blog needs a server.** Articles, an editor, drafts, images and slugs are
  a database and an authenticated write path. The app already has Supabase, auth,
  org scoping, storage and the design system. On a static site the blog would be
  a second CMS, a second deploy and a second design.
- **SEO and AI-readiness need control.** Real 404, generated `sitemap.xml`,
  per-route metadata, JSON-LD — all of them are ~10 lines in Next.js and a fight
  in a static folder about to be deleted.
- **§A4 of the constitution: prefer deletion.** −12 HTML files, −1 stylesheet,
  −1 deploy pipeline, −1 design system to maintain.

### What we give up, and how it is covered

Leaving Cloudflare Pages means the marketing site is served by the VPS instead of
the edge. **Mitigation:** the DNS record stays **proxied** (orange cloud), so
Cloudflare still caches and shields it, and the marketing routes are static-
rendered by Next.js so they cost the server almost nothing. The dashboard has
been on this exact path for weeks.

**Risk accepted and stated:** the marketing site's uptime becomes the VPS's
uptime. Today they are already coupled — a customer who cannot reach the
dashboard has no product anyway.

---

## 3. Phase A — the domain switch

*No new features. Just: the public sees the current design.*

| # | Step | Where | Note |
|---|---|---|---|
| A1 | Add `uwumat9.com` + `www` to Traefik's router rule for `web` | `docker-compose.yml` | the dashboard host stays as it is |
| A2 | Point both DNS names at the VPS | Cloudflare DNS | `www` CNAME leaves Pages; apex A → `76.13.3.213` |
| A3 | Let Traefik issue TLS for both | automatic | the same `mytlschallenge` resolver n8n uses |
| A4 | Verify all 12 routes on the real domain | curl | 200, and the persimmon token in the CSS |
| A5 | Delete `uwumat9-site/` + its Pages project | repo + Cloudflare | after A4 is green, never before |

**Ordering note.** A2 must be **DNS-only (grey cloud) first** so Traefik can
answer the ACME challenge, then re-proxied. This is the same sequence that put
`dashboard.uwumat9.com` live (ADR-025) and it is the step that fails if skipped.

**Redirect policy.** One canonical host. `www` → 301 → apex, as a Traefik/Next
redirect. Both must keep answering: the **TikTok verification TXT is on `www`**.

---

## 4. Phase B — the blog

*A place to write an article and press publish, in our design, with real SEO.*

### B1 — The data

Migration `0015_posts_blog.sql`:

```
articles
  id            uuid pk
  org_id        uuid not null references organizations(id)
  slug          text not null              -- the URL; unique per org
  title         text not null
  excerpt       text                       -- the card + meta description
  body          text not null              -- the editor's output
  cover_path    text                       -- object key, not a URL
  status        enum draft | published | archived
  published_at  timestamptz
  author_id     uuid references profiles(user_id)
  seo_title     text
  seo_description text
  tags          text[]
  created_at / updated_at
  unique (org_id, slug)
```

RLS in the same migration, matching `0014`: read published rows publicly, write
only for `can_write_org`.

### B2 — The editor

**Not a "code editor". A writing surface that produces clean, safe HTML.**

- **TipTap** (ProseMirror) — headings, bold/italic, lists, quote, code block,
  link, image, horizontal rule. Arabic/RTL is first-class in ProseMirror, which
  is the deciding factor: several editors handle RTL badly and this product is
  Arabic-first.
- A **source view** for when the owner wants to write raw HTML — his explicit
  ask — round-tripping through the same schema so the two views cannot diverge.
- **Sanitised on the server before it is stored.** Never trust editor output:
  an allow-list of tags and attributes, no `<script>`, no inline handlers, no
  `javascript:` URLs. This is a stored-XSS surface on a page every visitor loads.
- Images upload to the existing object store; the row keeps the **key**, and the
  page renders a URL — same rule the clips use, so nothing breaks when storage
  moves.
- Autosave to `draft`. Publishing is an explicit, separate action.

### B3 — The public pages

- `/blog` — the index, in the persimmon card language already in `_site`.
- `/blog/[slug]` — the article: real `<h1>`, reading time, author, cover,
  `prose` typography tuned for Arabic, and internal links.
- `Article` JSON-LD per post, `BreadcrumbList`, per-post OG image.
- Every published slug joins `sitemap.ts` automatically (**S4** in
  `ISREADY_SPEC.md` — the two tracks meet here).
- `revalidate` on publish so a new article is live without a deploy.

### B4 — The writing surface in the dashboard

`/(dashboard)/articles` — list, filter by status, new, edit, publish, unpublish.
Same shell, same components, `useStudio()` for org scoping.

### Deliberately NOT in v1

Comments · categories taxonomy · multi-author workflow · scheduled publishing ·
newsletter · i18n per article. Each is a real feature and none is needed to
publish the first article. **YAGNI** (§1).

---

## 5. Order, and why

```
Phase A  (domain switch)        ← unblocks the platform reviews, ~1 day
   ↓
ISREADY S3–S6                   ← 404, sitemap, JSON-LD, metadata
   ↓
Phase B  (blog)                 ← the big one
```

Phase A first because **the platform submissions are waiting on it**: a reviewer
opening `uwumat9.com/privacy` today gets GoDaddy, and after the switch gets the
real page in the real design. The blog is worth more long-term and blocks
nothing.

---

## 6. Open questions for the owner

1. **`www` or the apex as the canonical host?** The TikTok TXT is on `www`;
   the apex is the cleaner public name. Recommendation: **apex canonical, `www`
   redirects, both verified.**
2. **Who writes?** If it is only the owner, `can_write_org` is enough and no
   author role is needed.
3. **One blog for the whole product, or one per organization?** The schema above
   is org-scoped either way; the question is only whether `/blog` shows one org's
   articles or ours. Recommendation: **ours only in v1** — a customer-facing
   multi-tenant blog is a different product.
