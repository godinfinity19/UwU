# The public site

What a stranger reads before they sign up, and what we have promised them once they do. **Read this before you change a
public page, a legal page, a price, a partner's logo or anything a search engine reads.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

It explains the product to someone who has never seen it, and it holds our promises: the terms, the privacy policy, the
cookies. It has its own document because a sentence here is a commitment. A feature can be mended after it ships; a
claim that was not true when a customer, or a platform's reviewer, read it cannot.

## Its borders

| Not here | There |
| --- | --- |
| Everything after sign-in | `docs/PRD.md`, and the area's own document |
| Type, colour, material, motion | `docs/DESIGN.md` |
| Which host answers, and headers | [Infrastructure](INFRASTRUCTURE.md) |
| What we keep of a person, in fact | [Accounts and data](DATA.md) |

## Its rules

- **A page says what production does that day.** What is not built wears "Soon" from the registries, never from a page
  (ADR-058).
- **It promises and never explains our machinery:** no name of ours, no supplier except where the law asks for one, no
  internal word (ADR-087).
- **A legal page follows the code.** What stores, sends or sets something new changes its page in the same commit, in
  both languages. A legal sentence, a promise and a price go to the owner before they are published.
- **No price is printed while nothing is sold.**
- **English first, Arabic complete, one language to a version** (ADR-057, ADR-079).
- **Product nouns come from `app/src/lib/messages.ts`.** `content.ts` holds only what the site alone says (ADR-063).
- **A partner is listed once the owner confirms the program,** with where it truly stands and its official logo
  (ADR-123, ADR-125).
- **A site address never repeats a dashboard address,** and a link that crosses the two hosts is the browser's.
- **A page describes itself from one table:** its canonical, its card, the sitemap and `llms.txt` follow (ADR-078).

## To add a page

1. Its folder in `app/src/app/(site)`, opening with `PageIntro` and ending with `CallToAction`. A legal page is prose.
2. Its path in `app/src/lib/site-paths.ts`.
3. Its row in `app/src/app/_site/metadata.ts`, and `export const metadata = sitePageMetadata('/its-path')`.
4. Its words in both languages.
5. A link to it, or nobody will find it.

## Where its code lives

| Path | What |
| --- | --- |
| `app/src/app/(site)` | The pages |
| `app/src/app/_site` | What they are made of: the site's own words, sections, partners, metadata, structured data |
| `app/src/lib/site-paths.ts`, `app/src/lib/seo` | Every public address, and what a crawler is told |
| `app/src/app/robots.ts`, `app/src/app/sitemap.ts`, `app/src/app/llms.txt` | The files machines read |
| `app/src/lib/media` | Which browser can play the hero's transparent loop |
| `app/scripts/eco-factory`, `app/scripts/og-card` | The hero's picture and the share card, made from code |
| `app/public/brand` | The brand's files, and the partners' |

## What it touches

- **Nothing in the database.** The site opens with the dashboard down, and keeps that.
- **Every area,** through the legal pages: `app/src/app/(site)/legal-pages.test.tsx` names what each promise is held to.
- **The blog and the pages still to come:** `docs/SITE_AND_BLOG_PLAN.md`.
- **Traps:** search `ISSUES.md` §3 for `الصفحة الرئيسية`, `مبدّل اللغة` and `Blender`.

## How a change is proven

- `cd app && npx vitest run "src/app/(site)" src/app/_site src/lib/site-paths.test.ts src/test/copy-rules.test.ts`
- The interface gate, in both languages, at every width (`docs/DESIGN.md`, "How a change is judged").
- The hero's or the card's source changed: `npm run eco:hero`, `npm run eco:test`, `npm run og:card`.

**Skills:** `emil-design-eng`, `frontend-ui-engineering`, `frontend-design` and `impeccable`.
