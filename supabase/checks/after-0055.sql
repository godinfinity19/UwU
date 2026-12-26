-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0055 (the company's side of Vault: consumers, grants and calls).
--  It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as the product expects.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with tables (rel) as (
  select to_regclass('public.vault_consumers')
  union all select to_regclass('public.vault_grants')
  union all select to_regclass('public.vault_invocations')
), doors (fn) as (
  select to_regprocedure('public.vault_view(uuid, uuid, text)')
  union all select to_regprocedure('public.vault_write(uuid, uuid, bigint, jsonb)')
  union all select to_regprocedure('public.vault_consumer_issue(uuid, uuid, text, text, text, uuid)')
  union all select to_regprocedure('public.vault_consumer_revoke(uuid, uuid)')
  union all select to_regprocedure('public.vault_grant_issue(uuid, uuid, uuid, text, integer, bigint, timestamptz, uuid)')
  union all select to_regprocedure('public.vault_grant_revoke(uuid, uuid)')
  union all select to_regprocedure('public.vault_tell_waiting(text[], integer)')
), rules as (
  select c.conname, c.contype, c.confdeltype, c.confrelid from pg_constraint c
   where c.conrelid in (select rel from tables) and c.convalidated
), roles as (
  select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')
)
select
  coalesce((select count(*) = 3 and bool_and(c.relrowsecurity) from pg_class c where c.oid in (select rel from tables)), false)
    and coalesce((select bool_and(not has_table_privilege(r.oid, t.rel, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
        and not has_any_column_privilege(r.oid, t.rel, 'SELECT,INSERT,UPDATE'))
      from tables t cross join roles r where t.rel is not null and r.rolname <> 'service_role'), false)
    as "0055 vault tables, closed to clients",
  exists (select 1 from rules where conname = 'vault_grants_consumer' and contype = 'f')
    and exists (select 1 from rules where conname = 'vault_invocations_grant' and contype = 'f')
    as "a grant and a call stay within their organization",
  exists (select 1 from rules where conname = 'vault_invocations_address' and contype = 'p')
    as "one record for each request of a consumer",
  coalesce((select count(*) = 3 from rules where contype = 'f' and confdeltype = 'c'
      and confrelid = to_regclass('public.organizations')), false)
    as "all three go with their organization",
  exists (select 1 from pg_trigger g where g.tgrelid = to_regclass('public.vault_invocations')
      and g.tgname = 'vault_invocations_frozen' and g.tgenabled = 'O')
    as "a call that ended stays as it ended",
  coalesce((select p.prosrc ~ 'for no key update' and p.prosrc ~ 'p_seen is distinct from v_revision'
      from pg_proc p where p.oid = to_regprocedure('public.vault_write(uuid, uuid, bigint, jsonb)')), false)
    as "a decision made before another write is refused",
  coalesce((select count(*) = 7 and bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false))
      from pg_proc p where p.oid in (select fn from doors)), false)
    as "every door runs as its owner",
  coalesce((select count(*) = 21 and bool_and(has_function_privilege(r.oid, d.fn, 'execute') = (r.rolname = 'service_role'))
      from doors d cross join roles r where d.fn is not null), false)
    and coalesce((select bool_and(has_table_privilege(r.oid, t.rel, 'SELECT')
        and not has_table_privilege(r.oid, t.rel, 'INSERT,UPDATE,DELETE,TRUNCATE'))
      from tables t cross join roles r where t.rel is not null and r.rolname = 'service_role'), false)
    as "the server reads, and writes through the doors alone";
