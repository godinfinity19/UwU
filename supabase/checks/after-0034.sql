-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0034 (the record of grant events, ADR-189). It changes nothing, so the
--  agent's read-only connection runs it too. It answers one row: every column must read `true`. A `false` names what
--  is not as the record expects; before 0034 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with record (tbl) as (
  select to_regclass('public.grant_events')
)
select
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select tbl from record)), false)
    as "0034 grant events table",
  (select count(*) = 2 from pg_index i
    where i.indrelid = (select tbl from record) and i.indisunique
      and ((i.indexrelid = to_regclass('public.grant_events_key') and i.indpred is null)
        or (i.indexrelid = to_regclass('public.grant_events_one_grant')
          and pg_get_expr(i.indpred, i.indrelid) = '(kind = ''granted''::text)')))
    as "a key recorded once, a grant granted once",
  exists (select 1 from pg_constraint k
    where k.conrelid = (select tbl from record) and k.conname = 'grant_events_known_source' and k.contype = 'c')
    as "grants from the test source only",
  coalesce((select
      has_table_privilege('service_role', tbl, 'SELECT')
      and has_table_privilege('service_role', tbl, 'INSERT')
      and not has_table_privilege('service_role', tbl, 'UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('service_role', tbl, 'UPDATE')
    from record), false)
    as "the server reads and adds, and changes nothing",
  coalesce((select
      not has_table_privilege('anon', tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('anon', tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
      and not has_table_privilege('authenticated', tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('authenticated', tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
    from record), false)
    as "no client touches the events",
  coalesce((select k.confdeltype = 'r' from pg_constraint k
    where k.conrelid = (select tbl from record) and k.contype = 'f'
      and k.confrelid = to_regclass('public.organizations')), false)
    as "an organization with events is kept",
  (select count(*) = 2 from pg_index i
    where i.indrelid = (select tbl from record)
      and i.indexrelid in (to_regclass('public.idx_grant_events_org_order'), to_regclass('public.idx_grant_events_grant')))
    as "the reads have their indexes";
