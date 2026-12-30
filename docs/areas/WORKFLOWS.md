# Workflows

What a customer chooses, starts and watches. **Read this before you add a workflow, or change one's page, its n8n file,
a run or an automation.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

A workflow turns something a small business repeats into a result: one long video becomes clips on its pages. This area
owns the way from "this workflow exists" to "this run ended, and here is what it made". It has its own document because
everything we sell is a workflow, so the second one has to land here without a change to a platform, an engine or a
server.

Long to Shorts (`content-repost`) is the first, and StoryX is its stories format. The daily report (`daily-report`) is
the second, built and not offered yet.

## Its borders

| Not here | There |
| --- | --- |
| Where a video comes from, and the proof that it is theirs | [Sources](SOURCES.md) |
| Cutting, framing, captions, sound, render | `addons/media/README.md` |
| Who writes a hook, a caption or a thumbnail | [AI](AI.md) |
| Sending a clip to a platform | [Publishing](PUBLISHING.md) |
| Speaking to n8n or Make: its key, its pace, its health | [Engines](ENGINES.md) |
| Who may install it, its releases, its place on a server | [Products and rights](PRODUCTS.md) |
| How its page looks and moves | `docs/DESIGN.md` |

## Its rules

- **One workflow in n8n for each template.** A new door, step or failure path goes into the file it already has.
  Whatever the owner will see inside n8n is named to them in the same reply (`PRD-30`, ADR-115).
- **The file is the workflow.** It changes in git and arrives through the installer, and it is found by its id, never by
  its name (ADR-164).
- **n8n conducts and the media service works.** A stage is a call and a wait; no node runs code or a media command
  (ADR-163).
- **No node holds a customer's sound, words or picture.** n8n keeps what a node hands out for the 14 days it keeps a
  failed run, so the workflow names a file the run lends and the media service sends it, `POST /v1/runs/<id>/ask`
  (ADR-241).
- **A start is sent under a key made of what names it.** A start with no answer is asked about by that key before
  anything is sent again (ADR-202).
- **A start stands inside the server's lease,** `startFenced`. A new call that starts work joins `STARTS` in
  `app/src/test/fenced-starts.test.ts` (ADR-199).
- **We keep what a run was asked and where it stands.** What passes through it stays on the engine (ADR-061).
- **A run is stopped by the media service, never by stopping n8n.** The page asks through the workflow's cancel door, says
  "Stopping…" until the service says it ended, and the sync never turns a cancelled run into a failed one (ADR-248).
- **A run ends in our rows with no page open:** the minute asks about the ones nobody watches (ADR-238).
- **The producer reports facts and we draw them once,** in `app/src/lib/progress` (ADR-098). A write that changes a
  status tells the open pages, `publishLive` (ADR-091).
- **What goes out is what the gallery shows:** a run's files are read through `filesRunOf` (`ME-203`).
- **"Customise" offers what works today.** Each choice is a registry that a test holds to the media service's own source
  (ADR-114).
- **Full automation never waits for a person, and the writer is never a lock** (ADR-139). A job is one video, moved one
  step a minute, taken with its `updated_at` as its version (ADR-142). A start by hand is a job too (ADR-143).
- **A second run of one video is a question to the person** (ADR-216).
- **A workflow is measured before it is offered,** its quality and what it takes of a server (ADR-103). Whether a server
  has room for one more is asked in [Products and rights](PRODUCTS.md).

## To add a workflow

1. Its entry in `app/src/lib/templates/catalog.ts`, `soon`, with the engines and the permissions it needs.
2. Its folder beside `content-repost`, with one n8n file and one product source ([Products and rights](PRODUCTS.md)).
3. Its page and its address in `app/src/lib/templates/pages.ts`, and its row in `workflow-list.ts`.
4. A builder for every engine the entry names, then `built`. The file does not compile without one.
5. Its words in both languages, and the legal pages if it stores or sends something new.

## Where its code lives

| Path | What |
| --- | --- |
| `app/src/lib/templates` | The catalogue, page addresses, and each workflow's folder. In `content-repost`, `engine.ts` is the one door to its n8n workflow |
| `app/src/lib/runs`, `app/src/lib/progress` | A run kept, a run's failure told, its stages and their words |
| `app/src/lib/workspace` | What every dashboard page reads of the organization, once a request |
| `app/src/lib/automation` | The conductor, its jobs, its settings, the clips branch |
| `app/src/app/(dashboard)/workflows` | The list, each workflow's page, a run's clips |
| `app/src/app/(dashboard)/runs`, `app/src/components/runs` | The Processing page |
| `app/src/components/tour` | The first-open tour, one for every workflow |
| `app/src/app/api/clips`, `app/src/app/api/internal/automation` | Following a run, a clip's bytes, the minute's jobs |

`app/src/lib/automation`, `app/src/app/(dashboard)/workflows` and `app/src/app/api/clips` are shared: what a neighbour
owns inside them is in the neighbour's table, and the longer path wins.

## What it touches

- **Database:** `workflow_installs`, `workflow_runs`, `automations`, `automation_jobs`.
- **The full story of Long to Shorts:** `docs/CONTENT_REPOST_SPEC.md`.
- **Traps:** search `ISSUES.md` §3 for `n8n`, `channel_videos.run_id` and `Data table`.

## How a change is proven

- `cd app && npx vitest run src/lib/templates src/lib/runs src/lib/automation "src/app/(dashboard)/workflows"`
- A change to the n8n file: `addons/media/tests/contract/run.sh`, on a throwaway n8n, by hand.
- A change under `addons/media`: `npm run media:test`, and the app's tests too, since two suites read its sources. A
  change to its `compose.yaml`: `npm run runtime:test` too ([Customer servers](CUSTOMER-SERVERS.md)).
- A page: the interface gate (`docs/DESIGN.md`, "How a change is judged").

**Skills:** `uwu-product-runtime`; for the n8n file `n8n-workflow-patterns`, `n8n-validation-expert`,
`n8n-error-handling` and `n8n-binary-and-data`.
