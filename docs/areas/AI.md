# AI

Where a model listens, writes or paints for a customer. **Read this before you touch a prompt, a model's name, what is
sent to one, what it may cost, or what its answer is allowed to be.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

The product promises a finished clip, and a clip needs words: what was said, a hook, a caption for each platform, a
cover. A model writes them and code decides what may leave. It has its own document because this is the one area that
spends our money on every press, hands a customer's content to another company, and can say something wrong in their
name.

## Its borders

| Not here | There |
| --- | --- |
| When a run asks for words, and what happens when none come | [Workflows](WORKFLOWS.md) |
| Which fields a platform takes, and their lengths | [Publishing](PUBLISHING.md) |
| Drawing the words on the picture | `addons/media/README.md` |
| A plan a customer asks a model to build | [Products and rights](PRODUCTS.md), the workflow builder |
| A function of ours that a server calls | [Products and rights](PRODUCTS.md), Vault functions |

## Its rules

- **The seat is a port.** `EditorModel` is what the product knows; one file names a provider, `router.ts`, and another
  model is one adapter and one line there (ADR-137).
- **The seat is ours, never the customer's.** One key of the platform's; a page learns only whether the writer is ready
  (ADR-150).
- **The clip is all a model is handed** (ADR-138), and Gemini is asked to store nothing. A sentence that says what is
  sent is written with the code that sends it.
- **No model is trusted with a rule.** Lengths, forbidden words and what fits a platform are checked in code after the
  answer (`guard.ts`, `lexicon.ts`). Words nobody read a second time stay in the room (ADR-137).
- **A caption is put right in its letters alone.** The one answer no second model reads, because code bounds it: a few
  letters of a word that was heard, or the word stays (`spelling-fit.ts`, ADR-247).
- **A painted cover is compared with its frame by a reader that painted nothing.** In doubt, there is no cover
  (ADR-151).
- **A letter on a picture is set by our typesetter,** never painted (ADR-161).
- **The writer's failure costs words, never clips** (ADR-139).
- **Whatever costs asks for its place first:** `withinAllowance`, one count for the organization (ADR-205).
- **A model's name is written in `app/src/lib/editor/gemini/models.ts` alone,** and read on its maker's page before it
  changes.
- **An engine never holds a model's key.** A run carries a pass that opens the gateway for a while (ADR-166).
- **The craft lives in the workflow's node and in one file here,** and the two are kept the same (ADR-166, ADR-167).
- **Ordinary calls only,** no batch path (ADR-160). No customer's run calls Claude (ADR-099).
- **Learning from customers' work is opt-in and waits for the legal pages** (ADR-104, `PRD-24`).

## Where its code lives

| Path | What |
| --- | --- |
| `app/src/lib/editor` | The room: its principles, each job, the checks, and in `gemini` the adapter |
| `app/src/lib/engine-model` | The gateway a run's workflow and its media service ask: hook, thumbnail, words, file, spelling |
| `app/src/lib/transcription` | The recogniser that hears a video's own file |
| `app/src/app/api/engine-model`, `app/src/app/api/clips/[run]/editor` | The gateway's door, and a page's asks |
| `app/src/app/(dashboard)/workflows/editor-actions.ts`, `app/src/app/(dashboard)/workflows/editor-over-http.ts`, `app/src/app/(dashboard)/workflows/editor-refusals.ts`, `app/src/app/(dashboard)/workflows/hooks-actions.ts`, `app/src/app/(dashboard)/workflows/hooks-model.ts`, `app/src/app/(dashboard)/workflows/writer-card.tsx` | What the page asks of the writer |

## What it touches

- **The allowance** is counted in the organization's room ([Infrastructure](INFRASTRUCTURE.md)).
- **The privacy policy** says what is sent and to whom; `legal-pages.test.tsx` holds it ([The public site](SITE.md)).
- **The models we mean to train:** `REMASTER-PLAN/MODEL-PROGRAM.ar.md`. None of them answers a customer.
- **What was never measured live** is `W-138` and its neighbours in `ISSUES.md` §4.

## How a change is proven

- `cd app && npx vitest run src/lib/editor src/lib/engine-model src/lib/transcription src/app/api/engine-model`
- A new rule about words gets a test with the words that broke it, in both languages.
- A change to a prompt is tried on a real clip before it ships: the tests hold the rules, not the taste.

**Skills:** `uwu-api-contracts`, `sharp-edges`.
