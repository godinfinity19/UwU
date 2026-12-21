-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0043 (no work starts on a server its handover has begun, ADR-199,
--  W-220). It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must
--  read `true`. A `false` names what is not as the product expects; before 0043 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with starts (tbl) as (
  select to_regclass('public.ops_starts')
), opening (fn) as (
  select to_regprocedure('public.ops_start_open(uuid, uuid, uuid, text)')
), closing (fn) as (
  select to_regprocedure('public.ops_start_close(uuid, uuid, text)')
), report (fn) as (
  select to_regprocedure('public.ops_report(uuid, uuid, bigint, text, integer, text)')
), ops (role) as (
  select (select oid from pg_roles where rolname = 'uwu_ops')
), doors (n, owned, called) as (
  select count(*),
    bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false)),
    bool_and(has_function_privilege('service_role', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute')
      and not has_function_privilege('authenticated', p.oid, 'execute')
      and case when (select role from ops) is not null then not has_function_privilege('uwu_ops', p.oid, 'execute') else false end)
  from pg_proc p where p.oid in ((select fn from opening), (select fn from closing))
)
select
  coalesce((select p.prosrc ~ 'ops_starts' and p.prosrc ~ 'expires_at > now\(\)' from pg_proc p where p.oid = (select fn from report)), false)
    as "0043 a freeze waits for the starts on their way",
  coalesce((select p.prosrc ~ 'for share;' and p.prosrc ~ 'managed' from pg_proc p where p.oid = (select fn from opening)), false)
    as "a start is allowed under the server's own lock",
  (select n = 2 and owned from doors)
    as "both doors run as their owner",
  (select n = 2 and called from doors)
    as "only the server calls the two doors",
  coalesce((select
      not has_function_privilege('anon', fn, 'execute')
      and not has_function_privilege('authenticated', fn, 'execute')
      and not has_function_privilege('service_role', fn, 'execute')
      and case when (select role from ops) is not null then not has_function_privilege('uwu_ops', fn, 'execute') else false end
    from report where (select tbl from starts) is not null), false)
    as "only the owner reports, until the product's steps come",
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select tbl from starts)), false)
    as "0043 the starts on their way, with row-level security",
  coalesce((select
      has_table_privilege('service_role', tbl, 'SELECT')
      and not has_table_privilege('service_role', tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('service_role', tbl, 'INSERT,UPDATE')
    from starts where tbl is not null), false)
    as "the server reads the starts and writes none",
  coalesce((select bool_and(
      not has_table_privilege(r.rolname, s.tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege(r.rolname, s.tbl, 'SELECT,INSERT,UPDATE,REFERENCES')) and count(*) = 3
    from starts s cross join pg_roles r
    where s.tbl is not null and r.rolname in ('anon', 'authenticated', 'uwu_ops')), false)
    as "neither a client nor Rust Ops touches the starts",
  (select count(*) = 1 from pg_constraint k
    where k.conrelid = (select tbl from starts) and k.contype = 'f' and k.confdeltype = 'r'
      and k.confrelid = to_regclass('public.ops_allocations')
      and k.conkey::text = (select array_agg(a.attnum order by a.attnum)::text from pg_attribute a
            where a.attrelid = k.conrelid and a.attname in ('server_id', 'org_id')))
    as "a start holds its server's allocation";
