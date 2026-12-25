# Supabase: migrations, checks and seed

The product's database is our own PostgreSQL 17 on our server, with Supabase's open-source sign-in, data API and
storage beside it (ADR-229; `infra/database/README.md`). The hosted Supabase project is an old copy: nothing is written
to it.

`migrations/` is applied in numeric order, and no file is skipped: later ones amend earlier ones. `checks/` holds the
queries that read what a migration left behind.

## Writing a migration

1. A new file in `migrations/`, the next number.
2. Its own grants. A table it creates gets `grant select, insert, update, delete … to service_role` and
   `revoke all … from anon, authenticated`; no default is relied on
   (`app/src/test/sql/default-privileges.test.ts`).
3. `begin;`, then `set local lock_timeout = '5s';`, and in its header, under `-- Undo:`, the statements that undo it
   whole. `app/src/test/sql/migrations.test.ts` runs them.
4. Its check, `checks/after-<number>.sql`: one row, every column `true`.
5. Proven on the test database first: `cd app && npx vitest run src/test/sql`. Then on a copy of the database, never
   first on the one at work.

## Running it on the server

Whoever holds the server runs it, and only at the owner's word.

1. A fresh copy of the database (`infra/database/stack/README.md`, `copies.py take`).
2. The file, through the container's own socket, as the role `postgres`: it owns the database and its tables and is no
   superuser. Never as `supabase_admin`. `<db>` is the container of the stack's `db` service.

```bash
docker exec -i <db> psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 < migrations/<number>_<name>.sql
```

3. A lock that is not free within 5 seconds ends it with nothing changed: run it again.
4. Its `checks/after-<number>.sql`, every column `true`.
5. `notify pgrst, 'reload schema';`, so the data API sees what changed.

A migration goes on before the deploy that reads it (ADR-102).

## A fresh database

`seed.sql` fails on an empty database until `BUG-23` closes: skip it. It fills clip-era tables that no code on `main`
reads (ADR-061).

## Notes

- **Row-level security is on for every table.** A signed-in person sees the rows of the organizations they belong to
  (`is_org_member`, 0013). No client role writes any table: the server writes with the service role, scoped by `org_id`
  (ADR-068).
- **Each sign-up gets an organization of its own** (`handle_new_user`).
- **A secret is sealed by the app before it is stored** (`app/src/lib/crypto`, ADR-044): an engine's key and webhook
  secret in `engine_connections`.
