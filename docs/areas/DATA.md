# Accounts and data

Who a person is, which organization they act in, and everything we keep about both. **Read this before you add a table,
a column or a migration, change sign-in, a role, an invitation or an erasure, or seal a secret.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

Every customer shares one database, and a customer's keys are in it. This area makes sure one organization never sees
another's row, that a secret cannot be read from outside the server, and that an account which leaves takes its data
with it. It has its own document because every other area stores something, and a table made carelessly is one a client
role can read or write through the data API. On our server a door key stands in front of that API (ADR-229); a table's
grants are written as if it did not.

`docs/SECURITY.md` says what we protect and why. This file says how a table, a secret and a sign-in are made.

## Its borders

| Not here | There |
| --- | --- |
| What an area's own tables mean | That area's document |
| Signing in to a publishing platform | [Publishing](PUBLISHING.md) |
| Which machine and which setting the database is reached by | [Infrastructure](INFRASTRUCTURE.md) |
| The threat model | `docs/SECURITY.md` |

## Its rules

**Tables**
- **A table is born closed.** Its migration writes its own grants and revokes: the server alone writes, and a signed-in
  person reads only what a policy allows (ADR-066, ADR-068).
- **A table that holds a sealed secret answers the server alone,** reads included (ADR-204).
- **Its key to `organizations` says what an erasure does with its rows:** they go with the organization, or they are
  erased by name, or they are kept for good with a reason (ADR-195). What an organization holds outside the database
  gets its step in `eraseAccount` (ADR-196).
- **A record that must not be rewritten says so in its grants,** and joins the matching list in
  `app/src/test/sql/default-privileges.test.ts` and `erase-account.test.ts`.
- **A migration only adds** while the release before it still runs, and it is applied before the deploy that reads it
  (ADR-102, ADR-228). It is proven on a real Postgres first and carries its check, `supabase/checks/after-<number>.sql`.
- **A migration gives up on a busy lock after 5 seconds and is undone whole by the statements in its header.**
  `app/src/test/sql/migrations.test.ts` holds it for every one written since the move. How one is run on the server:
  `supabase/README.md`.
- **Deleting rows, a column or a table waits for the owner's own press:** `CLAUDE.md` §14.
- **A copy of an engine holds what brings it back and no file of a run,** and its database is written anew with `vacuum
  into`, so nothing the engine deleted goes along (`infra/database/stack/copies.py`, ADR-241).

**People**
- **The organization a person acts in is chosen, then checked:** a selection is never a claim (ADR-039). A server action
  asks `can()`, then writes with the server's role and names the organization in the query.
- **The server's client is made in the function that queries with it,** so the scanner sees a missing organization
  filter.
- **An operation across organizations asks for a platform administrator,** never for an owner (ADR-067).
- **Google hands a sign-in to our own domain** (ADR-127), and every sign-in door has its two limits.
- **The session is the dashboard host's alone** (ADR-250): a cookie of the dashboard takes `DASHBOARD_COOKIE` and a
  `__Host-` name, and is taken back with `TAKEN_BACK` beside them. The public site reads none.

**Secrets**
- **A secret names the key that sealed it, and is never sent to a new destination** (ADR-044).
- **A request to our database carries its door's key and follows no redirect** (ADR-229).
- **The database's socket opens to root and one group,** `uwu-data-socket`, made by the stack's `install.sh`. A program on the
  server that needs the database asks for that group in its unit, and has a role and a password of its own.
- **A write whose answer never came is not sent again** unless its caller marks it as safe to repeat (ADR-193).

## Where its code lives

| Path | What |
| --- | --- |
| `app/src/lib/org`, `app/src/lib/auth` | The active organization, roles, invitations, erasure; signing in and out |
| `app/src/lib/supabase`, `app/src/lib/database` | The clients, how a request is tried again, and which database answers |
| `app/src/lib/crypto`, `app/src/lib/secrets` | Sealing, key rotation, the vault |
| `app/src/lib/status-cache` | One disposable copy of the dashboard's summary, in Redis |
| `app/src/app/(auth)`, `app/src/app/invite`, `app/src/app/auth/callback`, `app/src/app/auth/google`, `app/src/app/auth/verify`, `app/src/app/api/auth` | Sign-in's pages and returns |
| `app/src/app/(dashboard)/team`, `app/src/app/(dashboard)/settings`, `app/src/app/(dashboard)/account` | The pages about people |
| `app/src/types` | The rows as the code knows them |
| `supabase` | The migrations and their checks |
| `infra/database` | The database's own services, its sign-in mail, its copies, and what is left of the move |

## Redis's one job

`app/src/lib/status-cache` keeps the dashboard's summary for a few seconds. Redis holds nothing that cannot be read again from PostgreSQL: queues, limits, locks and
permissions stay out of it.

## What it touches

- **Database:** `organizations`, `memberships`, `invitations`, `profiles`, `org_secrets`; and the shape of everybody
  else's.
- **The privacy policy** names what we keep and for how long: a new thing kept changes it in the same commit.
- **Runbooks:** `infra/database/README.md`, `infra/database/stack/README.md`.
- **Traps:** search `ISSUES.md` §3 for `PostgREST`, `Supabase`, `Postgres` and `قاعدتنا`.

## How a change is proven

- A migration: `cd app && npx vitest run src/test/sql`, which runs every migration under both sets of default grants.
- An action: `app/src/test/fake-supabase.ts` records its queries. Seed a second organization beside the first, then
  break each guard once and see its test turn red.
- Sign-in and people: `npx vitest run src/lib/org src/lib/auth src/lib/supabase src/lib/database src/lib/crypto`
- The database's services and their copies: `npm run stack:test`

**Skills:** `uwu-data-jobs`, `supabase-postgres-best-practices`, `postgresql-table-design`, `secrets-management`.
