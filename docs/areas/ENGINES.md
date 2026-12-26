# Engines

The automation tools we control and never become. **Read this before you speak to n8n or Make, store an engine's key,
show something read from one, or add another.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

A customer's automations run in an engine: n8n on their server, or an account of theirs elsewhere. This area is the one
way in: it connects an engine, asks whether it is well, lists what it holds, switches it on or off, and hears how its
runs end. It has its own document because the whole product rests on one promise, that an engine is replaceable, and
because each call here carries a customer's key to an address a customer typed.

## Its borders

| Not here | There |
| --- | --- |
| What a workflow of ours does inside n8n | [Workflows](WORKFLOWS.md) |
| The server an engine runs on, and who holds it | [Customer servers](CUSTOMER-SERVERS.md) |
| The media service beside it | `addons/media/README.md` |
| How a key is sealed | [Accounts and data](DATA.md) |

## Its rules

- **Everything asks the port.** Pages, actions and jobs import `AutomationEnginePort`, never an adapter (ADR-061).
- **The product stands with no engine up.** Signing in, reading and settings go on when every engine is unreachable.
- **A key goes only to the address it was saved for.** The adapter vets the address before anything is stored
  (`resolveBaseUrl`), the action vets the network (`assertPublicHttpUrl`), and a redirect is never followed (ADR-065).
  Moving a connection means typing its key again.
- **Every call a person causes passes `reachConnection`, or `paced` before a key is sent** (`CL-77`). The server's
  own calls, which no person waits on, are not counted against anyone and vet the host again all the same: the minute's
  health look, the drain and a release's moment ask through `askEngine` (`lib/engines/unattended.ts`); full automation,
  a scheduled publication and a platform's fetch of a clip open a run's door (`lib/publishing/run-door.ts`).
- **An engine's answer is a stranger's.** Its size is capped, its lists have a ceiling, and a word it uses is looked up
  in a `Map` (ADR-077, `CL-48`).
- **Status, timing and names cross over; what passed through a run does not** (ADR-061, `CL-35`). A workflow is shown as
  its shape, built field by field, with no setting, key or pinned data (ADR-075).
- **An engine's own workflows are read live and never stored,** and each switch is confirmed (ADR-069).
- **An error is kept as a fact and worded when it is read.** A refused key and a refused request are two answers
  (ADR-070).
- **A key is replaced in place,** and kept only if the engine takes it (ADR-071).
- **Built or soon comes from `registry.ts`,** and an engine's name in a sentence from `names.ts` (ADR-058, ADR-065).

## To add an engine

1. Its adapter, a folder of its own under `app/src/lib`, implementing the port on the shared `http.ts`.
2. Its line in `app/src/lib/engines/index.ts`. The record is typed over the built engines, so the registry's `built`
   does not compile without it.
3. Its address rule: where its key may go, checked at every call.
4. Its connect form's fields and its mark, in both languages.
5. What it has not done on a live account yet is a row in `ISSUES.md` §4, as Make's is (`W-22`).

## Where its code lives

| Path | What |
| --- | --- |
| `app/src/lib/engines` | The port, the registry, the shared request, errors, a workflow's outline |
| `app/src/lib/n8n`, `app/src/lib/make` | The two adapters |
| `app/src/lib/live/health.ts`, `app/src/lib/live/run-ingest.ts`, `app/src/lib/live/run-signature.ts` | The minute's health look, and a run's report coming in, signed |
| `app/src/app/(dashboard)/engines` | The page and its actions; every one begins in `app/src/lib/engines/access.ts` |
| `app/src/app/api/engines`, `app/src/app/api/hooks`, `app/src/app/api/internal/health` | What a page reads of an engine, an engine's reports, the minute |

## What it touches

- **Database:** `engine_connections`, which answers the server alone (ADR-204).
- **Zapier and Albato** are "Soon": no adapter exists.
- **The licence of n8n** decides what a customer may do on a managed engine: `PRD-11`, ADR-080. A workflow's steps stay
  closed on a server the company holds (`app/src/lib/ops/closed-engine.ts`), and open on an engine of the customer's own.
- **Traps:** search `ISSUES.md` §3 for `n8n API`, `Make` and `excludePinnedData`.

## How a change is proven

- `cd app && npx vitest run src/lib/engines src/lib/n8n src/lib/make src/lib/live "src/app/(dashboard)/engines"`
- `app/src/app/(dashboard)/engines/actions.test.ts` is the pattern for a new action: a second organization's row beside
  the first, each guard broken once to see its test turn red.

**Skills:** `uwu-api-contracts`, `api-design-principles`, `sharp-edges`.
