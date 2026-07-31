# ISREADY_SPEC — the AI-readiness side track

> **للمالك بالعربي:** ده ملف الشغل الجانبي بتاع `isready.ai`. كل خطوة مكتوبة
> بحيث إن أي عامل (سب-إيجنت) يفتح الملف ويعرف يعمل إيه بالظبط من غير ما يسأل.
> الجدول في الآخر هو الحالة — يتحدّث بعد كل خطوة. **خطوة واحدة في المرة.**

---

## 0. Read this first — you are one worker on a shared tree

You have been handed **one step** from the table at the bottom. Not the file.
One step.

**Non-negotiable rules:**

1. **Do exactly one step, then stop and report.** Do not "also fix" the next
   thing you notice. Write what you noticed in `## Findings` instead.
2. **Never touch a file outside your step's `Files` list.** Another worker or the
   main session may be editing the rest of the tree at the same moment. A file
   you edit "while you are in there" is a file somebody else loses.
3. **A step marked `BLOCKED` is not yours to start.** Its blocker is named. Doing
   it early means your work is thrown away — see §2.
4. **Run the gates before you report** (§4). A step is not done because the edit
   was made; it is done because the gates are green.
5. **Report in the shape of §5.** Nothing else.
6. **Do not invent policy copy.** Privacy, terms, retention and commercial
   promises are the owner's, and he has explicitly reserved them for a meeting.
   If a step seems to need one, stop and say so.

---

## 1. What this track is, and what it is not

**`isready.ai`** is a free scanner from **Smart Squad S.r.l.** — *not* Anthropic,
despite what the name suggests to people. It runs ~32 checks and returns a
weighted **0–100** score over five dimensions:

| # | Dimension | Plain meaning |
|---|---|---|
| 1 | **Crawler access** | Can an AI bot fetch the page at all — robots.txt, challenges, redirects, TTFB |
| 2 | **Rendering** | Is the content in the raw HTML, or only after JavaScript runs |
| 3 | **Structured data** | JSON-LD, meta, Open Graph, author / E-E-A-T signals |
| 4 | **Trust & security** | HTTPS, TLS, HSTS |
| 5 | **Content (GEO)** | Depth, headings, statistics, citations |

Run it with **no signup, no key**:

```bash
npx isreadyai https://uwumat9.com
```

**The goal is not the score.** The goal is that a model asked *"what is
UwUMat9?"* can answer correctly. The score is a proxy we can measure.

### The owner's stance — read this before changing any crawler rule

He **wants** AI to discover the site, the platform and its services. He does
**not** want the site's source or operational structure taken. He did **not**
enable Cloudflare's AI block — it was on by default and he did not know.

So: **open the discovery crawlers.** Treat `ai-train` as a separate, explicit
decision that belongs to him — it is not needed for a model to *describe* the
product, and nobody may flip it without his word.

---

## 2. ⚠️ The coordination fact that decides the order

**The public site is moving.** `www.uwumat9.com` is served today from the static
folder `uwumat9-site/`, which still carries the **retired Vision UI** design
(`#030c1d` navy). The same pages already exist, in the current persimmon design,
as **Next.js routes in `app/`** — verified live on `dashboard.uwumat9.com`.

The plan (see `docs/SITE_AND_BLOG_PLAN.md`) is to point `uwumat9.com` at the
Next.js app and **delete `uwumat9-site/`**.

**Therefore:**

- Any step whose fix lives in `uwumat9-site/` is **BLOCKED** — doing it now means
  writing code into a folder that is about to be deleted.
- Steps that live at the **platform** level (Cloudflare, DNS) or in `app/` are
  **READY** and can run today.

This is exactly the coordination the table below exists to carry. Respect it.

---

## 3. The steps

### S1 — Unblock the AI crawlers · **READY** · owner action

**Goal.** Stop Cloudflare's managed `robots.txt` from disallowing every AI
crawler, so a model can read the site at all. Nothing else in this file matters
while every bot is refused at the door.

**Current state, measured 2026-07-31:** `https://www.uwumat9.com/robots.txt`
serves `# BEGIN Cloudflare Managed content` with `Disallow: /` for `ClaudeBot`,
`GPTBot`, `Google-Extended`, `CCBot`, `Applebot-Extended`, `Bytespider`,
`Amazonbot`, `meta-externalagent`, plus `Content-Signal: ai-train=no`.

Note that **`meta-externalagent`** (Meta) and **`Bytespider`** (ByteDance/TikTok)
are on that list — the two companies the product is applying to.

**Steps.**
1. Cloudflare dashboard → zone `uwumat9.com` → **AI Crawl Control** (older UI:
   Security → Bots → *Block AI bots*).
2. Turn the blanket block **off**.
3. Keep `Content-Signal: search=yes, ai-input=yes` and leave `ai-train` at the
   owner's stated preference — **ask, do not choose.**
4. If the managed block cannot be disabled per-bot, replace it with our own
   `robots.txt` (that becomes part of **S4**, after the migration).

**Done when.** `curl https://uwumat9.com/robots.txt` no longer contains
`Disallow: /` under `ClaudeBot` or `GPTBot`.

**A worker cannot do this** — it is a dashboard setting on the owner's account.
Report it as `NEEDS-OWNER`.

---

### S2 — Baseline scan · **READY**

**Goal.** A number to improve against, taken *before* any change, so every later
claim of improvement is measured rather than asserted.

**Steps.**
1. `npx isreadyai https://www.uwumat9.com` — the site as it is served today.
2. `npx isreadyai https://dashboard.uwumat9.com` — the Next.js app, which is
   what the public site is about to become.
3. Save both raw outputs to `docs/isready/baseline-<yyyy-mm-dd>.md`.
4. Fill the **Score log** table at the bottom of this file.

**Files.** `docs/isready/` (new), this file's score table.

**Done when.** Two scores recorded with their dates, and the top three failing
checks for each written into `## Findings`.

---

### S3 — Real 404 · **BLOCKED** by the site migration

**Goal.** Stop the site answering `HTTP 200` for pages that do not exist.

**Current state, measured:** `https://www.uwumat9.com/this-page-does-not-exist-12345`
returns **HTTP 200** with `content-type: text/html`. So does `/llms.txt` and
`/sitemap.xml` — they do not exist and the server says they do. This is a
"soft 404": crawlers index infinite ghost pages, and any `sitemap.xml` submitted
to Search Console fails because it is served as HTML.

**Steps (after migration).**
1. Add `app/src/app/not-found.tsx` — the persimmon design, a real `<h1>`, links
   back to the main sections. Next.js returns a genuine 404 status for it.
2. Confirm no catch-all rewrite is reintroducing a 200.
3. Verify with `curl -o /dev/null -w '%{http_code}' https://uwumat9.com/nope-12345`
   → must print `404`.

**Files.** `app/src/app/not-found.tsx`.

---

### S4 — `robots.txt` + `sitemap.xml`, generated · **BLOCKED** by the site migration

**Goal.** One machine-readable map of the site that cannot drift from the routes,
and a robots policy we own rather than inherit.

**Why generated, not hand-written.** A static `sitemap.xml` is a list somebody has
to remember to update. Next.js can emit both from code, so a new page is in the
sitemap because it exists — which is the only version that stays true. Once the
blog lands, its posts must appear here automatically.

**Steps.**
1. `app/src/app/sitemap.ts` exporting the marketing routes, plus (later) every
   published blog slug from Supabase.
2. `app/src/app/robots.ts` — allow the discovery crawlers, keep `ai-train`
   exactly as the owner decided in **S1**, point `Sitemap:` at the new file.
3. Verify: `curl -I https://uwumat9.com/sitemap.xml` → `content-type: application/xml`.

**Files.** `app/src/app/sitemap.ts`, `app/src/app/robots.ts`.

---

### S5 — Structured data (JSON-LD) · **BLOCKED** by the site migration

**Goal.** Give a model the facts in a form it does not have to infer from prose:
what this organisation is, what the product is, who to contact.

**Steps.**
1. `Organization` on the site layout — legal name, logo, `sameAs` (the real social
   profiles, no invented ones), contact.
2. `SoftwareApplication` on `/` and `/features` — category, operating system,
   the offer. **Prices come from `lib/plans/catalog.ts`**, never typed here; the
   landing page already derives them and a second copy would drift (ADR-040).
3. `FAQPage` on `/faq`, built from the same array that renders the questions —
   again, one source.
4. `BreadcrumbList` on the deeper pages.
5. Validate every block at `validator.schema.org` and paste the result into
   `## Findings`.

**Files.** `app/src/app/_site/*`, a new `app/src/lib/seo/jsonld.ts`.

**Refuses.** No `aggregateRating`, no `review`, no follower counts we cannot
source. Structured data that overstates is worse than none — it is a machine-
readable lie and it is exactly what review teams check.

---

### S6 — Per-page metadata sweep · **BLOCKED** by the site migration

**Goal.** Every route has its own title, description, canonical and Open Graph.
Today only the old static homepage is known to have them.

**Steps.**
1. Audit all marketing routes for `export const metadata`.
2. Fill the gaps: unique `title`, a description that says what the page is for,
   `alternates.canonical`, `openGraph`, `lang`/`dir`.
3. One OG image, real, not a screenshot of a placeholder.

**Files.** each `app/src/app/<route>/page.tsx`.

---

### S7 — `llms.txt` · **BLOCKED** by the site migration · low priority

**Goal.** A curated summary for AI crawlers.

**Honest framing — put this in the report, do not oversell it.** `llms.txt` is a
community convention, **not a standard**: there is no RFC, Google has said
publicly it does not support it and does not plan to, and adoption sits around
**10%**. Server logs across the industry show AI crawlers fetching it in roughly
**0.1%** of visits. It costs an hour and it is worth an hour. It is not the thing
that makes the site visible — **S1 and S4 are.**

**Steps.** `app/src/app/llms.txt/route.ts` returning `text/plain`: what UwUMat9
is, the main sections with links, what to cite, what is out of scope.

---

### S8 — Rendering check · **READY** (read-only)

**Goal.** Confirm the marketing content is in the raw HTML, not injected by
JavaScript. Dimension 2 of the score, and the one most likely to be silently
fine or silently broken.

**Steps.**
1. `curl -s https://dashboard.uwumat9.com/features | grep -c '<h2'` — headings
   present in the raw HTML?
2. Repeat for `/pricing`, `/about`, `/faq`.
3. If a page's content only appears after hydration, name the component in
   `## Findings`. **Do not fix it** — that is a change to a shared file.

**Files.** none. Read-only.

---

### S9 — Re-scan and close · **BLOCKED** by S3–S6

Re-run S2's commands, record the new scores in the log, and write a short
before/after in `## Findings`. If a dimension did not move, say so plainly.

---

## 4. The gates — run these before reporting any step that changed code

```bash
cd app && npm run typecheck && npm run lint
cd .. && node scripts/check-dead-classes.mjs
```

All three must be green. `check-dead-classes.mjs` is the only gate that catches a
Tailwind class emitting zero CSS — typecheck, lint and build all stay green while
the element renders unstyled. See `CLAUDE.md`.

Do **not** run `deploy.ps1`. Deployment is the main session's call.

---

## 5. How to report

Return exactly this, and nothing else:

```
STEP:      S<n>
STATUS:    DONE | NEEDS-OWNER | BLOCKED | FAILED
FILES:     <every file you touched, or "none">
GATES:     typecheck=<pass/fail> lint=<pass/fail> dead-classes=<pass/fail>
EVIDENCE:  <the command you ran and its actual output — not a summary>
FINDINGS:  <anything you noticed and deliberately did not touch>
NEXT:      <the step you believe should run next, and why>
```

`EVIDENCE` must be real output. "It works now" is not evidence.

---

## 6. Score log

| Date | Target | Crawler | Render | Structured | Trust | Content | **Total** |
|---|---|---|---|---|---|---|---|
| — | www.uwumat9.com | — | — | — | — | — | **not scanned** |
| — | dashboard.uwumat9.com | — | — | — | — | — | **not scanned** |

## 7. Step status

| Step | What | State | Blocker |
|---|---|---|---|
| S1 | Unblock AI crawlers | **NEEDS-OWNER** | Cloudflare dashboard access |
| S2 | Baseline scan | **READY** | — |
| S3 | Real 404 | BLOCKED | site migration |
| S4 | robots + sitemap | BLOCKED | site migration |
| S5 | JSON-LD | BLOCKED | site migration |
| S6 | Metadata sweep | BLOCKED | site migration |
| S7 | llms.txt | BLOCKED | site migration |
| S8 | Rendering check | **READY** | — |
| S9 | Re-scan | BLOCKED | S3–S6 |

## 8. Findings

_(workers append here — one bullet per finding, dated, never edited by anyone else)_

- **2026-07-31** — `robots.txt` is Cloudflare-managed and disallows every AI
  crawler including `meta-externalagent` and `Bytespider`. The owner did not set
  this and does not want it.
- **2026-07-31** — soft 404: any unknown path returns `HTTP 200` + `text/html`,
  so `/llms.txt` and `/sitemap.xml` "exist" and serve HTML.
- **2026-07-31** — `www.uwumat9.com` still serves the retired Vision UI design
  (`#030c1d`), two design systems behind the app.
