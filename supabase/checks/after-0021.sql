-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0021, and before the Deploy that
--  writes it (ADR-102). It changes nothing. It answers one row: every column
--  must read `true`. A `false` names what is not as the code expects.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
select
  exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'workflow_runs' and column_name = 'request' and data_type = 'jsonb')
    as "0021 request column",
  exists (select 1 from pg_constraint
    where conrelid = to_regclass('public.workflow_runs') and conname = 'workflow_runs_request_shape')
    as "0021 request shape check",
  coalesce(not has_any_column_privilege('anon', to_regclass('public.workflow_runs'), 'INSERT,UPDATE')
    and not has_table_privilege('anon', to_regclass('public.workflow_runs'), 'DELETE,TRUNCATE')
    and not has_any_column_privilege('authenticated', to_regclass('public.workflow_runs'), 'INSERT,UPDATE')
    and not has_table_privilege('authenticated', to_regclass('public.workflow_runs'), 'DELETE,TRUNCATE'), false)
    as "no client writes the runs",
  coalesce(has_table_privilege('service_role', to_regclass('public.workflow_runs'), 'SELECT')
    and has_table_privilege('service_role', to_regclass('public.workflow_runs'), 'INSERT')
    and has_table_privilege('service_role', to_regclass('public.workflow_runs'), 'UPDATE'), false)
    as "the server writes the runs";
