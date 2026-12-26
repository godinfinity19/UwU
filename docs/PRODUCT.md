# Product principles

How UwUMat9 decides what to build, what to show and what to promise. **Read this before a change to what a customer can
do, sees or is told:** a feature, a flow, a default, an error, a word on the site.

This file holds the principles and their reasons. Every other fact has its own home, and that home wins:

| Question | Home |
| --- | --- |
| What must each page contain and do? | `docs/PRD.md` |
| What is built today? | `app/src/lib/engines/registry.ts`, `app/src/lib/templates/catalog.ts` |
| Where is the product going, and what of it is live? | `NewVisionRust/MASTER-PLAN.md` (the target), `ROADMAP.md` (what is live) |
| What does a word mean here? | `GLOSSARY.md` |
| How does it look and move? | `docs/DESIGN.md` |
| What does it protect, and from whom? | `docs/SECURITY.md` |

A principle changes by the owner's word and an ADR, and this file changes in the same commit.

## The areas

The product is divided into areas, and each has one document: what it is for, its borders, its rules, where its code
lives and how a change is proven. **Open the area's document before you work in it.** One video crosses them so:

```text
Sources  >  Workflows  >  Engines  >  Media service  >  AI         >  Publishing
its owner   what they     n8n, on     cuts the clips,   writes the    one clip,
proven      asked for     a server    on that server    words         one account

under all of it:   Customer servers · Products and rights · Accounts and data · Infrastructure
in front of it:    The public site · the dashboard's look
```

| Area | Go there for | Why it stands alone |
| --- | --- | --- |
| [Workflows](areas/WORKFLOWS.md) | A template, its page, its n8n file, a run, an automation | Everything we sell is one, so the next has to fit without touching the rest |
| [Sources](areas/SOURCES.md) | A video coming in, and the proof that it is theirs | Google's rules and a person's ownership decide the design here |
| [Engines](areas/ENGINES.md) | n8n and Make: a key, a health look, a list, a switch | An engine is replaceable, and each call carries a customer's key |
| [AI](areas/AI.md) | A prompt, a model, what is sent to one, what comes back | It writes in the customer's name, on our bill |
| [Publishing](areas/PUBLISHING.md) | A platform, its sign-in, its options, a schedule | What it does cannot be taken back, and each platform changes its rules alone |
| [Customer servers](areas/CUSTOMER-SERVERS.md) | Ordering, handing over, taking back, the Rust programs | A second order is money, and a wipe is a customer's data |
| [Products and rights](areas/PRODUCTS.md) | A package, a grant, a release, a Vault function | It decides what is sold and what never leaves the company |
| [Accounts and data](areas/DATA.md) | Sign-in, roles, a table, a secret, an erasure | Every customer shares one database |
| [Infrastructure](areas/INFRASTRUCTURE.md) | The Worker, our server, requests, the minute, a deploy | The product runs in two homes, and each forgives different mistakes |
| [The public site](areas/SITE.md) | A public or a legal page, a partner, search engines | A sentence there is a commitment |

Two more areas had a home before this map, and keep it:

| Area | Its document | Its code |
| --- | --- | --- |
| The media service | `addons/media/README.md` | `addons/media` |
| The dashboard's look, and the pages every area shares | `docs/DESIGN.md`, `docs/PRD.md` | `app/src/components`, `app/src/app/(dashboard)/overview`, `app/src/app/(dashboard)/help`, `app/src/app/design-preview`, `app/public/uwu`, `app/scripts/lts-art`, `app/src/app/globals.css`, `app/tailwind.config.ts` |

**Splitting work.** One area is one task, in one thread, on one branch. A task that crosses a border belongs to the area
whose rule decides it, and reads the other's document first. Whatever the area, these take one writer at a time:

- the memory files, and every new ADR, issue and migration number (ADR-047);
- `app/src/lib/messages.ts`, `app/src/types/db.ts` and the two Wrangler files;
- a template's one n8n file;
- `app/src/app/(dashboard)/workflows`, which four areas share.

**Keeping the map true.** A folder made under `app/src/lib`, the dashboard, the API, `runtime`, `infra` or `addons`
joins one area's table in the commit that makes it. An area earns a document of its own when it has rules, code and a
promise to the customer that no other area holds; until then it is a row in the nearest one.

## Platform

web

## Users

- **The customer:** the owner of a small business, or a creator. Not technical. They think in results ("my long video
  became clips on my pages"), read Arabic or English, and are often on a phone. They have never opened n8n and owe us
  no interest in it.
- **The customer who runs their own engine** (self-managed, ADR-080): knows n8n or Make, connects it with a key, keeps
  the editor and may revoke us. Nothing about their engine is hidden from them.
- **Customer zero:** the owner's own channel, the one workspace in daily use. Served by the same code as any customer.
  What works only because we prepared it by hand is not built yet.
- **The company's operator:** works on `/platform`, a 404 to everyone else (ADR-087).
- **A platform's reviewer** (Google, Meta, TikTok): reads our pages against the running product. Each sentence has to be
  true of production on the day it is read.

## Product Purpose

UwUMat9 is an **automation control plane** (ADR-079): connect an engine, install a workflow, watch it run. The engine
executes and holds the data; we configure, observe and publish. It succeeds when a person who cannot build a workflow
gets its result every week without asking us how.

## Positioning

Automation for people who will never open a workflow editor. They choose a result, connect their accounts in clear steps
and watch it run, and are spared the nodes, HTTP and APIs behind it (`docs/PROJECT_BRIEF.md`, "Product identity"). The
engine behind it can be replaced; what the customer sees does not change with it (ADR-079).

## Product Principles

**1. The result leads.** Offer the outcome and let the machinery stay behind it. A screen that has to explain a webhook,
a node or a queue is redesigned, not documented (ADR-087).

**2. The shortest path they would understand.** One field and one button where the job allows it, good defaults for this
customer's trade, everything else behind a closed "Customise" that keeps each change (ADR-211). Study how the leading
competitor does it (OpusClip first for clips), then remove a step. A change that adds a press says what the press buys.

**3. Route before you block.** A limit of a platform or of ours is ours to work around: a clip too long for one door
goes through another (`ME-182`), a second run of the same video is a question, not a refusal (ADR-216). Refuse only
what is impossible, unsafe or forbidden by a platform, and then name the cause and the next step in the customer's
words.

**4. True on the day it is read.** A capability is built, or it is shown locked with "Soon", or it is absent. The state
comes from the registry, never from the page (ADR-058). A button does the thing and shows what the server said. Figures,
customers, dates, prices and quotes appear once they exist.

**5. The engine works, the control plane controls.** Runs and the data inside them stay on the engine; we read status,
timing and names. The product stands on `AutomationEnginePort`, so it opens, signs in and answers with no engine up, and
an engine is replaced by an adapter (ADR-061, ADR-069).

**6. A right, a server and a secret are three things.** Paying for a second compatible product orders no second server.
Taking control of a server cancels neither the hosting, nor another product, nor Vault use. A place in one organization
opens nothing in another (`NewVisionRust/MASTER-PLAN.md`, "A business invariant to defend"; ADR-184, ADR-185).

**7. One holder for each server, and the customer knows who.** Managed: ours to run, n8n closed, described as "a managed
automation server, powered by n8n". Self-managed: theirs to run. Every feature that touches a server names its mode; one
that would let a customer see inside or change a workflow on a managed server is out of scope (ADR-080, `PRD-11`).

**8. The official door, or no door.** A platform is reached the way its owner documents (ADR-135). For YouTube the owner
brings the file and YouTube itself confirms the channel; content is never fetched from a pasted link (ADR-173, ADR-211).

**9. Their content is theirs.** The speaker owns what a clip says. Our checks judge the words we write (ADR-139).
Learning from customers' work is opt-in, per industry, and starts only after the legal pages say so (ADR-104,
`PRD-24`).

**10. Our trouble stays ours.** The writer and the models run on our keys (ADR-150), and their failure delays words,
never the clips (ADR-139). A limit inside our system is never presented to the customer as a smaller file or a lower
quality. A wait says what it is waiting for. The screen gives the person's version, the server log keeps the technical
one.

**11. Once.** A post, a purchase or a server order happens once, however often the button is pressed or the network
drops. An unanswered send is asked about before it is repeated (ADR-140).

**12. Know the price before the promise.** A workflow is measured, quality and footprint, before it is offered (ADR-103:
decided, its check at install not built yet). Whatever spends the platform's own keys is counted per organization
before it runs (ADR-205).

**13. A trial ends.** What exists only for a trial, a move or a review leaves completely when its result is known, code,
data and wording included (ADR-228, `W-324`, `W-329`).

## When two principles pull apart

Take the higher line. The order is read from decisions already made:

1. **Lawful and true:** a platform's rules and our own legal pages (ADR-173 chose the harder flow for this).
2. **Nothing lost, doubled or leaked** (ADR-140, `docs/SECURITY.md`).
3. **The customer's shortest path** (ADR-211).
4. **The complete feature** over the quick part of it.
5. **Our convenience.**

## Defaults we overrule

What a capable engineer would assume here, and what we do.

| The usual assumption | Here |
| --- | --- |
| Paste a link and the tool fetches the video | The file, matched to the person's own connected channel (ADR-211) |
| Ask the customer for an AI provider's key | Our key, one allowance for each organization (ADR-150, ADR-205) |
| Hide what is unfinished, or fill it with sample data | Visible, locked, "Soon" (ADR-058) |
| Toast "Done!" on press | The server's answer, whatever it was |
| Print a price table and a trial countdown | No price while nothing is sold |
| Buying a workflow provisions a server | The purchase records a right; room on a server is a separate check (ADR-184) |
| Offer the n8n editor as a premium feature of hosting | Closed on a managed server, by licence (ADR-080) |
| Save the run's payload, it helps support | Never requested, never stored |
| Tell visitors about the stack to earn trust | Commitments only; vendors appear where the law asks (ADR-087) |
| Put an operator's tool in Settings behind a role | `/platform`, by allowlist (ADR-067, ADR-087) |
| Add product analytics and a cookie banner | Strictly necessary cookies only; a new tool that receives customer data is on the privacy page first (ADR-130) |
| Batch the AI calls to halve the bill | No batch path (ADR-160) |
| Auto-publish everything once automation is on | The customer's timeline or drafts; a clip marked sensitive waits as a draft; Pinterest is asked about on its own (ADR-139, ADR-143) |

## Brand Commitments

- **Name** UwUMat9, by UwU Technologies LLC. **Category** "automation control plane", never "broker" (ADR-079).
- **One version, one language:** English first, Arabic complete, names of brands and standards in their own form.
- **Real logos, as their owners publish them** (ADR-135). Program partners are described as exactly that (ADR-123).

## Evidence on Hand

Real: the running product, customer zero's own runs, and measurements recorded in the ADRs. There are no paying
customers, testimonials, case studies or published benchmarks yet, so none is written, implied or illustrated.

## Accessibility & Inclusion

Arabic and English are equals, the keyboard reaches everything, movement stops when the person's system asks for less,
and the bar is zero findings in the interface gate (`docs/DESIGN.md`, "How a change is judged"). It is our own bar,
never a claim of conformance.

## Not decided

Work around these and leave them open. Presenting one as settled is an error, on a page and in a plan.

- What is sold and on which terms: `PRD-73`, and "said but not yet decided" in `docs/PROJECT_BRIEF.md`.
- What a customer may build on a managed engine: n8n's written answer (`PRD-11`).
- How long a plan keeps its clips: `INF-18`.

## Before you call it done

- [ ] A person who has never heard of n8n could finish it, in Arabic, on a phone.
- [ ] The steps from intent to result are counted, and are no more than before, or the new one is explained.
- [ ] Every sentence and state on the screen is true of production once this ships.
- [ ] Each failure says what happened and what to do next.
- [ ] `docs/PRD.md` matches the new behaviour, and the legal pages still tell the truth.
