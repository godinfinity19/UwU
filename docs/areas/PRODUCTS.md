# Products and rights

What a customer is allowed to have, what is delivered to them, and what stays with the company. **Read this before you
touch a plan, a grant, an install's room, a release, a build for a customer's own server, a Vault function or the
workflow builder.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

A workflow becomes a product when someone can be given the right to it, when a build of it can be named and delivered,
and when it is known which part of it leaves the company. It has its own document because it is where the business is
decided: a package's size, a product sold alone, and the private methods a customer uses without ever receiving them.

## Its borders

| Not here | There |
| --- | --- |
| What the workflow does and how its page works | [Workflows](WORKFLOWS.md) |
| The server it is installed on, and how a release reaches it | [Customer servers](CUSTOMER-SERVERS.md) |
| The writer's own rules and models | [AI](AI.md) |
| Spending on the platform's keys, counted for each organization | [AI](AI.md), [Infrastructure](INFRASTRUCTURE.md) |
| What the site says about price | [The public site](SITE.md) |

## Its rules

- **A right is a fold of recorded events.** Each event goes in through `recordGrant`, and nothing keeps a second balance
  (ADR-184, ADR-189).
- **Three questions, in order, and each can say no:** does the organization hold the right, does the release fit the
  server's kind and engine, is there room (ADR-223). A right to a product says nothing about room.
- **An install is written against the installs it was decided from,** or it is decided again (ADR-222).
- **A small package never opens a larger one's workflows,** and a product may also be sold alone (ADR-185, ADR-103). The
  numbers are the owner's.
- **A test grant needs a setting no deployed file carries** (ADR-222).
- **A release is its digest.** An install, an approval and a run name that, never a version number (ADR-223).
- **One source makes the managed and the portable build,** and they differ at five points: what starts a run, how a
  result is delivered, who publishes, who the company is to it, how a new release arrives. A package the scan does not
  find clean is not a release (ADR-224).
- **What a customer's server holds, its owner can read.** A private method therefore stays with us, and the server sends
  the least that answers the question. `runtime/vault/README.md` says what each function sends out.
- **A Vault call is reserved, run and settled once, and time alone frees nothing** (ADR-225). A consumer's grant is its
  own: it can install, change or restart nothing.
- **The builder writes a plan from a closed catalogue, never a workflow,** and an approval holds for exactly what was
  shown (ADR-226).

## Where its code lives

| Path | What |
| --- | --- |
| `app/src/lib/entitlements` | Grants, their fold, tiers, room, admission, installs |
| `app/src/lib/products` | A release, its manifest, its place, and in `profiles` what makes and scans the two builds |
| `app/src/lib/vault-functions` | The company's side of a Vault call |
| `runtime/vault` | The program on the customer's server that a flow calls |
| `app/src/lib/workflow-builder` | The plan, its checks, the simulator, the approval |
| `app/src/app/(dashboard)/billing` | The customer's page of what they hold |
| `app/src/app/(dashboard)/platform/vault-actions.ts`, `app/src/app/(dashboard)/platform/vault-tool.tsx`, `app/src/app/(dashboard)/platform/vault-consumer.tsx`, `app/src/app/(dashboard)/platform/vault-issue.tsx`, `app/src/app/(dashboard)/platform/vault-waiting.tsx`, `app/src/app/(dashboard)/platform/vault-view.ts`, `app/src/lib/platform/vault-copy.ts` | The operator's cards for consumers and unresolved calls |
| `app/src/app/api/vault`, `app/src/app/api/internal/vault`, `app/src/lib/live/vault-dispatch.ts` | The door a consumer calls, and the minute that reconciles |

## Built, open to nobody yet

Everything above. What stands between it and a first sale is one row, `PRD-73`, and what is switched on today is in
`REMASTER-PLAN/HANDOFF.md`.

## What it touches

- **Database:** `grant_events`, `product_installs`, `vault_consumers`, `vault_grants`, `vault_invocations`.
- **Words a customer reads about what leaves their server** are a legal promise: `docs/SECURITY.md`, and the owner's
  word.
- **The plan behind it:** `NewVisionRust/MASTER-PLAN.md` §5, §7, §8 and §9.
- **Licences:** n8n's for a managed engine and for the builder, `PRD-11`.

## How a change is proven

- `cd app && npx vitest run src/lib/entitlements src/lib/products src/lib/vault-functions src/lib/workflow-builder`
- The tables: `npx vitest run src/test/sql`. The program: `npm run runtime:test`.
- A change to a product's source is built in both forms, and the portable one is scanned, by the same tests.

**Skills:** `uwu-product-runtime`, `uwu-api-contracts`, `property-based-testing`, `threat-mitigation-mapping`.
