-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after pasting 0016, 0017 and 0018.
--  It changes nothing. It answers one row: every column must read `true`.
--  A `false` names the migration that did not apply (OWNER_TASKS د-٧ · د-١٣).
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
select
  (select count(*) from information_schema.tables
    where table_schema = 'public'
      and table_name in ('engine_connections', 'workflow_installs', 'workflow_runs', 'managed_servers')) = 4
    as "0016 broker tables",
  (select count(*) from pg_policies
    where schemaname = 'public'
      and tablename in ('organizations', 'memberships', 'invitations')
      and cmd <> 'SELECT') = 0
    as "0017 no client writes on organizations",
  (not has_function_privilege('anon', 'public.provision_org(text, text, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.provision_org(text, text, uuid)', 'execute')
    and has_function_privilege('service_role', 'public.provision_org(text, text, uuid)', 'execute'))
    as "0017 only the server creates organizations",
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public'
      and grantee in ('anon', 'authenticated')
      and table_name in ('engine_connections', 'workflow_installs', 'workflow_runs', 'managed_servers', 'profiles')
      and privilege_type in ('INSERT', 'UPDATE', 'DELETE')) = 0
    as "0018 no client writes on the broker",
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public'
      and grantee in ('anon', 'authenticated')
      and table_name in ('ideas', 'idea_platforms', 'clips', 'platform_accounts', 'n8n_connections', 'settings')) = 0
    as "0018 clip-era tables closed";
