-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0032 (where the automation watch stopped reading, W-216). It changes
--  nothing, so the agent's read-only connection runs it too. It answers one row: every column must read `true`. A
--  `false` names what is not as the product expects; before 0032 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with watch (tbl) as (
  select to_regclass('public.automation_watch')
)
select
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select tbl from watch)), false)
    as "0032 the watch keeps its place, guarded",
  exists (select 1 from pg_constraint k
    where k.conrelid = (select tbl from watch) and k.contype = 'c' and pg_get_constraintdef(k.oid) = 'CHECK ((id = 1))')
    and exists (select 1 from pg_constraint k where k.conrelid = (select tbl from watch) and k.contype = 'p')
    as "one place, never two",
  coalesce((select
      has_table_privilege('service_role', tbl, 'SELECT')
      and has_table_privilege('service_role', tbl, 'INSERT')
      and has_table_privilege('service_role', tbl, 'UPDATE')
    from watch), false)
    as "the server reads and moves it",
  coalesce((select
      not has_table_privilege('anon', tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('anon', tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
      and not has_table_privilege('authenticated', tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('authenticated', tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
    from watch), false)
    as "no client touches it";
