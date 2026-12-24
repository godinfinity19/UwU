-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0036 (what the product wants of each server Rust Ops manages, ADR-191).
--  It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as Rust Ops' runner expects; before 0036 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with desires (tbl) as (
  select to_regclass('public.ops_desires')
), door (fn) as (
  select to_regprocedure('public.ops_desire(uuid, uuid, bigint, text)')
), ops (role) as (
  select (select oid from pg_roles where rolname = 'uwu_ops')
)
select
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select tbl from desires)), false)
    as "0036 desired states table",
  coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = (select fn from door)), false)
    as "the door runs as its owner",
  coalesce((select
      not has_function_privilege('anon', fn, 'execute')
      and not has_function_privilege('authenticated', fn, 'execute')
      and not has_function_privilege('service_role', fn, 'execute')
      and case when (select role from ops) is not null then not has_function_privilege('uwu_ops', fn, 'execute') else false end
    from door where fn is not null), false)
    as "only the owner calls the door, by hand",
  coalesce((select
      has_table_privilege('service_role', tbl, 'SELECT')
      and not has_table_privilege('service_role', tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('service_role', tbl, 'INSERT,UPDATE')
    from desires where tbl is not null), false)
    as "the server reads the desired states and writes none",
  coalesce((select
      case when (select role from ops) is not null then
        has_table_privilege('uwu_ops', tbl, 'SELECT')
        and not has_table_privilege('uwu_ops', tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
        and not has_any_column_privilege('uwu_ops', tbl, 'INSERT,UPDATE')
        and exists (select 1 from pg_policy pol where pol.polrelid = tbl and pol.polcmd = 'r' and pol.polpermissive
          and pol.polroles = array[(select role from ops)] and pg_get_expr(pol.polqual, pol.polrelid) = 'true')
      else false end
    from desires where tbl is not null), false)
    as "Rust Ops reads every desired state and writes none",
  coalesce((select
      not has_table_privilege('anon', tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('anon', tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
      and not has_table_privilege('authenticated', tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('authenticated', tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
    from desires where tbl is not null), false)
    as "no client touches the desired states",
  (select count(*) = 1 from pg_constraint k
    where k.conrelid = (select tbl from desires) and k.contype = 'f' and k.confdeltype = 'r'
      and k.confrelid = to_regclass('public.ops_allocations')
      and k.conkey::text = (select array_agg(a.attnum order by a.attnum)::text from pg_attribute a
            where a.attrelid = k.conrelid and a.attname in ('server_id', 'org_id')))
    as "a desired state is kept with its server's allocation";
