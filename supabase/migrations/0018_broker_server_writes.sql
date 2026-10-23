-- ════════════════════════════════════════════════════════════════════════════
--  0018 — the broker tables, profiles and the clip-era tables take no client
--         writes  (ISSUES SEC-41, SEC-42, SEC-43)
-- ════════════════════════════════════════════════════════════════════════════
--
--  WHY. 0017 closed PostgREST's write door on the tenancy tables. The same door
--  was open on every table the broker added in 0016, on `profiles`, and on the
--  twenty tables the clip factory left behind (ADR-061). A signed-in user holds
--  a session JWT and the public anon key, so whatever a policy or a grant
--  allows is reachable without the interface. Proven on a real Postgres in
--  `app/src/test/sql/tenancy.test.ts` before this file existed:
--
--    · an ADMIN could `update engine_connections set base_url = …` on a
--      connection the owner made. The stored key stays; the next "Test
--      connection" decrypts it and sends it to the new host — the owner's n8n
--      API key, which opens every workflow and every credential in their n8n,
--      delivered to an address the admin chose (SEC-41);
--    · a MEMBER could insert `workflow_runs` rows no engine reported — a
--      forged "succeeded" in the run history the team trusts (SEC-42);
--    · ANY user could update their own `profiles` row: the e-mail the roster
--      shows (impersonating a colleague), and the legacy `org_id` pin — which
--      `auth_org_id()` still reads for `idea_platforms`, so an outsider could
--      pin themselves to another organization and read and write its rows
--      (SEC-43).
--
--  WHAT. No client role writes `engine_connections`, `workflow_installs`,
--  `workflow_runs`, `managed_servers` or `profiles` any more; members keep
--  reading their organization's rows (row-level security unchanged). Every
--  legitimate write already happens on the server after the capability check —
--  `(dashboard)/engines/actions.ts` (now with the service role) and
--  `(dashboard)/account/actions.ts` — or in SECURITY DEFINER functions
--  (`handle_new_user`, `provision_org`). The clip-era tables, which no code on
--  `main` reads, are closed to client roles entirely; their rows stay, and the
--  service role keeps every privilege (OWNER_TASKS د-٨ is the separate, backed-
--  up decision to drop them).
--
--  SAFE TO RUN TWICE. `drop policy if exists`, `revoke`, and tables that do not
--  exist are skipped. Run it after 0016 and 0017.
--
--  Undo (do not, unless writes move back to the browser): re-create the 0016
--  write policies and grant insert/update/delete on those tables to
--  `authenticated`; the clip-era grants come back with the clip product, on
--  `archive/reels-factory`.
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ── broker tables: members read; every write is a server action ────────────
drop policy if exists engine_connections_insert on public.engine_connections;
drop policy if exists engine_connections_update on public.engine_connections;
drop policy if exists engine_connections_delete on public.engine_connections;
drop policy if exists workflow_installs_insert on public.workflow_installs;
drop policy if exists workflow_installs_update on public.workflow_installs;
drop policy if exists workflow_installs_delete on public.workflow_installs;
drop policy if exists workflow_runs_insert on public.workflow_runs;
drop policy if exists workflow_runs_update on public.workflow_runs;
drop policy if exists workflow_runs_delete on public.workflow_runs;
drop policy if exists managed_servers_insert on public.managed_servers;
drop policy if exists managed_servers_update on public.managed_servers;
drop policy if exists managed_servers_delete on public.managed_servers;

revoke insert, update, delete, truncate on public.engine_connections from anon, authenticated;
revoke insert, update, delete, truncate on public.workflow_installs  from anon, authenticated;
revoke insert, update, delete, truncate on public.workflow_runs      from anon, authenticated;
revoke insert, update, delete, truncate on public.managed_servers    from anon, authenticated;

-- ── profiles: the roster reads them; the server writes them ─────────────────
revoke insert, update, delete, truncate on public.profiles from anon, authenticated;

-- ── the clip factory's tables: no client role, read or write ────────────────
do $$
declare
  t text;
  legacy text[] := array[
    'ideas', 'idea_platforms', 'tools', 'cost_scenarios', 'sources', 'source_videos',
    'clips', 'platform_accounts', 'posts', 'metrics', 'reports', 'jobs',
    'agent_chats', 'agent_actions', 'content_profile', 'settings', 'goals', 'plans',
    'usage_lines', 'n8n_connections'
  ];
begin
  foreach t in array legacy loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke all on public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY (Supabase → SQL Editor):
--
--    -- the broker tables and profiles: SELECT only, for both API roles
--    select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type)
--      from information_schema.role_table_grants
--     where table_schema = 'public' and grantee in ('anon', 'authenticated')
--       and table_name in ('engine_connections', 'workflow_installs', 'workflow_runs', 'managed_servers', 'profiles')
--     group by 1, 2 order by 1, 2;
--    -- expect: every row reads REFERENCES, SELECT, TRIGGER — no INSERT, UPDATE, DELETE
--
--    -- no write policy left on the broker tables
--    select tablename, policyname, cmd from pg_policies
--     where schemaname = 'public'
--       and tablename in ('engine_connections', 'workflow_installs', 'workflow_runs', 'managed_servers')
--     order by 1, 2;
--    -- expect: four rows, each `*_read` (SELECT)
--
--    -- the clip-era tables are closed to the API roles
--    select count(*) as open_grants from information_schema.role_table_grants
--     where table_schema = 'public' and grantee in ('anon', 'authenticated')
--       and table_name in ('ideas', 'idea_platforms', 'clips', 'platform_accounts', 'n8n_connections', 'settings');
--    -- expect: 0
-- ════════════════════════════════════════════════════════════════════════════
