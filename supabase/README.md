# Supabase — schema, RLS & seed

Apply order: `migrations/0001_schema.sql` → `migrations/0002_rls.sql` →
`migrations/0003_n8n_connections.sql` → `seed.sql`.
(0003 adds the per-org `n8n_connections` table for connecting each client's n8n.)

## Option A — Supabase Cloud (default, easiest)
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** → paste and run each file **in order**:
   - `migrations/0001_schema.sql`
   - `migrations/0002_rls.sql`
   - `seed.sql`
3. In **Project Settings → API**, copy:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (server-only!)
4. Put them in `app/.env.local` (see `app/.env.example`).
5. Create your owner user: **Authentication → Users → Add user** (email + password),
   or just sign up via the app's login page. A `profiles` row is created
   automatically and linked to the demo org, so the seeded data appears.

## Option B — Supabase CLI (self-host / local)
```bash
supabase db reset            # applies migrations in ./migrations
psql "$DATABASE_URL" -f seed.sql
```

## Notes
- **RLS is on for every table.** Rows are scoped by `org_id`; a signed-in user only
  sees their org's rows. `auth_org_id()` resolves the caller's org from `profiles`.
- **Single-tenant v1:** the `handle_new_user` trigger assigns every new user to the
  demo org `00000000-0000-0000-0000-000000000001` so seeded ideas/tools show up.
- Re-running `seed.sql` is safe: profile/settings are left untouched; ideas, tools
  and cost scenarios are cleared for the demo org and re-inserted.
- Platform tokens in `platform_accounts` are stored **encrypted at the app layer**
  (Phase 3) — the columns hold ciphertext only.
