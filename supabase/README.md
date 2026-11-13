# Supabase — schema, RLS & seed

Apply order: **every file in `migrations/` in numeric order** (`0001_schema.sql`
→ … → `0019_run_progress.sql`); skip `seed.sql` until `BUG-23` closes (below). Do not hand-pick a subset —
later migrations amend earlier ones (e.g. 0003 adds `n8n_connections`, 0005 the
`org_secrets` vault, 0013 organizations, 0014 row-level role enforcement, 0016 the
workspace tables, 0017–0018 server-only writes). `checks/after-0018.sql` confirms the
last three: one row of five `true`; `checks/after-0019.sql` confirms 0019 with one row of four, and is read
**before** the Deploy that reads its column: a migration goes on first, then the code that reads it (ADR-102). Production may lack `0015` (a column on the clip-era
`posts`, `docs/OWNER_TASKS.md` د-٧): since ADR-061 nothing needs it, and applying it is harmless.
⚠️ A migration reaches production only with the owner's word: he pastes it into Supabase SQL Editor, or the
session's Supabase connection applies it when he says so (ISSUES §3 «Supabase DDL»).
⚠️ **A migration that creates a table writes its own grants**: `grant select, insert, update, delete … to
service_role` and `revoke all … from anon, authenticated`. Supabase announced that new tables stop getting the
three API roles by default (new projects from 2026-05-30, existing ones from 2026-10-30); production still had
the old default on 2026-11-12. `app/src/test/sql/default-privileges.test.ts` runs every migration after 0019
under both defaults.
⚠️ **On a fresh database `seed.sql` fails today** (`23503` on `content_profile_org_fk`, measured
2026-11-06 on PGlite after all 18 migrations; ISSUES `BUG-23`): it writes rows for the demo org, and
nothing creates that org on an empty database. Skip it until `BUG-23` closes; nothing on `main` reads
the tables it fills.

## Option A — Supabase Cloud (default, easiest)
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** → paste and run every `migrations/*.sql` in numeric
   order (not `seed.sql`, `BUG-23`)
3. In **Project Settings → API**, copy:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (server-only!)
4. Put them in `app/.env.local` (see `app/.env.example`).
5. Create your owner user: **Authentication → Users → Add user** (email + password),
   or just sign up via the app's login page. Since 0013 the signup trigger
   (`handle_new_user`) gives every new user an organization of their own, as its owner.

## Option B — Supabase CLI (self-host / local)
```bash
supabase db reset            # applies migrations in ./migrations
```

## Notes
- **RLS is on for every table.** Rows are scoped by `org_id` through membership
  (`is_org_member`, 0013), so a signed-in user only sees the rows of organizations they
  belong to; `auth_org_id()` is only their default org. Since 0017–0018 no client role
  writes any table: the server writes with the service role, scoped by `org_id`.
- **Multi-tenant since 0013:** `handle_new_user` creates an organization for every new
  user. The demo org `00000000-0000-0000-0000-000000000001`, which every account shared
  before 0013, became a real organization in that migration's backfill wherever it
  already had rows.
- Re-running `seed.sql` is safe: profile/settings are left untouched; ideas, tools
  and cost scenarios are cleared for the demo org and re-inserted. It seeds only
  clip-era tables, which no code on `main` has read since ADR-061.
- Platform tokens in `platform_accounts` are stored **encrypted at the app layer**
  (Phase 3) — the columns hold ciphertext only. That table is clip-era since ADR-061;
  the live secrets, an engine's key and webhook secret, are sealed the same way in
  `engine_connections` (0016).
