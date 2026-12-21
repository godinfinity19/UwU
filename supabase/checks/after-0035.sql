-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0035 (the hosting door's receipts, ADR-190). It changes nothing, so the
--  agent's read-only connection runs it too. It answers one row: every column must read `true`. A `false` names what
--  is not as the door expects; before 0035 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with receipts (tbl) as (
  select to_regclass('public.ops_dispatches')
), door (fn) as (
  select to_regprocedure('public.ops_dispatch_once(uuid, bigint, text, integer)')
), ops (present) as (
  select exists (select 1 from pg_roles where rolname = 'uwu_ops')
)
select
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select tbl from receipts)), false)
    as "0035 receipts table",
  coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = (select fn from door)), false)
    as "the door runs as its owner",
  coalesce((select
      has_function_privilege('service_role', fn, 'execute')
      and not has_function_privilege('anon', fn, 'execute')
      and not has_function_privilege('authenticated', fn, 'execute')
      and case when (select present from ops) then not has_function_privilege('uwu_ops', fn, 'execute') else false end
    from door where fn is not null), false)
    as "only the server calls the door",
  coalesce((select
      has_table_privilege('service_role', tbl, 'SELECT')
      and not has_table_privilege('service_role', tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('service_role', tbl, 'INSERT,UPDATE')
    from receipts where tbl is not null), false)
    as "the server reads the receipts, adds them only by the door",
  coalesce((select
      not has_table_privilege('anon', tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('anon', tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
      and not has_table_privilege('authenticated', tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('authenticated', tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
      and case when (select present from ops) then
        not has_table_privilege('uwu_ops', tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      else false end
    from receipts where tbl is not null), false)
    as "no client and no Rust Ops key touches the receipts",
  (select count(*) = 2 from pg_constraint k
    where k.conrelid = (select tbl from receipts) and k.contype = 'f' and k.confdeltype = 'r'
      and k.confrelid in (to_regclass('public.ops_intents'), to_regclass('public.organizations')))
    as "a receipt is kept with its intent and its organization",
  (select count(*) = 2 from pg_index i
    where i.indrelid = (select tbl from receipts)
      and ((i.indisprimary and i.indkey::text = (select a.attnum::text from pg_attribute a
              where a.attrelid = i.indrelid and a.attname = 'intent_id'))
        or i.indexrelid = to_regclass('public.idx_ops_dispatches_org')))
    as "one receipt per intent, found by its organization too";
