-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0053 (what an organization has installed under which grant, W-222).
--  It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as the product expects.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with installs (rel) as (
  select to_regclass('public.product_installs')
), doors (fn) as (
  select to_regprocedure('public.product_install(uuid, uuid, bigint, text, text, text, integer)')
  union all select to_regprocedure('public.product_uninstall(uuid, uuid)')
), rules as (
  select c.conname, c.contype, c.confdeltype, c.confrelid from pg_constraint c
   where c.conrelid = (select rel from installs) and c.convalidated
), roles as (
  select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')
)
select
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select rel from installs)), false)
    and coalesce((select bool_and(not has_table_privilege(r.oid, (select rel from installs), 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
        and not has_any_column_privilege(r.oid, (select rel from installs), 'SELECT,INSERT,UPDATE'))
      from roles r where r.rolname <> 'service_role'), false)
    as "0053 product installs, closed to clients",
  exists (select 1 from rules where conname = 'product_installs_version' and contype = 'u')
    as "each write takes the organization's next version, once",
  exists (select 1 from rules where conname = 'product_installs_holding' and contype = 'c')
    as "an install holds whole units under a tier, or none",
  exists (select 1 from rules where contype = 'f' and confdeltype = 'c' and confrelid = to_regclass('public.organizations'))
    as "the installs go with their organization",
  coalesce((select count(*) = 2 and bool_and(p.prosrc ~ 'for no key update') and bool_or(p.prosrc ~ 'p_seen is distinct from v_version')
      from pg_proc p where p.oid in (select fn from doors)), false)
    as "a decision made before another write is refused",
  coalesce((select count(*) = 2 and bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false))
      from pg_proc p where p.oid in (select fn from doors)), false)
    as "both doors run as their owner",
  coalesce((select count(*) = 6 and bool_and(has_function_privilege(r.oid, d.fn, 'execute') = (r.rolname = 'service_role'))
      from doors d cross join roles r where d.fn is not null), false)
    and coalesce((select has_table_privilege(r.oid, (select rel from installs), 'SELECT')
        and not has_table_privilege(r.oid, (select rel from installs), 'INSERT,UPDATE,DELETE,TRUNCATE')
      from roles r where r.rolname = 'service_role'), false)
    as "the server reads, and writes through the doors alone";
