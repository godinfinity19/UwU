-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0033 (Rust Ops' journal, ADR-180, W-223). It changes nothing, so the
--  agent's read-only connection runs it too. It answers one row: every column must read `true`. A `false` names what
--  is not as Rust Ops expects; before 0033 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with journal (tbl) as (
  select to_regclass(name) from (values ('public.ops_allocations'), ('public.ops_intents')) as t (name)
), doors (fn) as (
  select to_regprocedure(signature) from (values
    ('public.ops_adopt(uuid)'),
    ('public.ops_advance(uuid, bigint)'),
    ('public.ops_reserve(uuid, bigint, text, integer, text, integer)'),
    ('public.ops_settle(bigint, bigint, text, text)'),
    ('public.ops_reclaim(bigint, text, integer)')
  ) as d (signature)
), ops (present) as (
  select exists (select 1 from pg_roles where rolname = 'uwu_ops')
)
select
  (select count(*) = 2 from journal j join pg_class c on c.oid = j.tbl where c.relrowsecurity)
    as "0033 journal tables",
  (select count(*) = 5 from doors d join pg_proc p on p.oid = d.fn
    where p.prosecdef and 'search_path=""' = any (p.proconfig))
    as "0033 doors run as their owner",
  coalesce((select not r.rolcanlogin and not r.rolbypassrls from pg_roles r where r.rolname = 'uwu_ops'), false)
    as "Rust Ops’ role, without a sign-in",
  (select count(*) = 5 and bool_and(coalesce(
      not has_function_privilege('anon', d.fn, 'execute')
      and not has_function_privilege('authenticated', d.fn, 'execute')
      and not has_function_privilege('service_role', d.fn, 'execute')
      and case when (select present from ops) then has_function_privilege('uwu_ops', d.fn, 'execute') else false end,
    false)) from doors d where d.fn is not null)
    as "only Rust Ops calls the doors",
  (select count(*) = 2 and bool_and(coalesce(
      has_table_privilege('service_role', j.tbl, 'SELECT')
      and not has_table_privilege('service_role', j.tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('service_role', j.tbl, 'INSERT,UPDATE'),
    false)) from journal j where j.tbl is not null)
    as "the server reads the journal and writes nothing",
  (select count(*) = 2 and bool_and(coalesce(
      not has_table_privilege('anon', j.tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('anon', j.tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
      and not has_table_privilege('authenticated', j.tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('authenticated', j.tbl, 'SELECT,INSERT,UPDATE,REFERENCES'),
    false)) from journal j where j.tbl is not null)
    as "no client touches the journal",
  (select count(*) = 2 and bool_and(coalesce(
      case when (select present from ops) then
        has_table_privilege('uwu_ops', j.tbl, 'SELECT')
        and not has_table_privilege('uwu_ops', j.tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
        and not has_any_column_privilege('uwu_ops', j.tbl, 'INSERT,UPDATE')
        and exists (select 1 from pg_policy pol where pol.polrelid = j.tbl and pol.polcmd = 'r' and pol.polpermissive
          and pol.polroles = array[(select oid from pg_roles where rolname = 'uwu_ops')]
          and pg_get_expr(pol.polqual, pol.polrelid) = 'true')
      else false end,
    false)) from journal j where j.tbl is not null)
    as "Rust Ops reads every row and writes none directly";
