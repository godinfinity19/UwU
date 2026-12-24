-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0038 (an account erased as the data-deletion page promises, PRD-61).
--  It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as the erasure expects; before 0038 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with doors (fn) as (
  select to_regprocedure('public.erasure_plan(uuid)')
  union all
  select to_regprocedure('public.erase_account(uuid, uuid[])')
), guard (src) as (
  select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.guard_last_owner()')
), plan (src) as (
  select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.erasure_plan(uuid)')
), erasure (src) as (
  select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.erase_account(uuid, uuid[])')
)
select
  coalesce((select position('for no key update' in src) > 0 and position('if not found' in src) > 0 from guard), false)
    as "0038 owners leave one at a time, and go with their organization",
  coalesce((select c.confdeltype = 'n' from pg_constraint c
      where c.conrelid = 'public.profiles'::regclass and c.conname = 'profiles_org_fk'), false)
    and not coalesce((select a.attnotnull from pg_attribute a
      where a.attrelid = 'public.profiles'::regclass and a.attname = 'org_id'), true)
    as "a profile forgets an organization that is erased",
  coalesce((select count(*) = 2 and bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig))
      from doors d join pg_proc p on p.oid = d.fn), false)
    as "the erasure's two doors run as their owner",
  coalesce((select count(*) = 2 and bool_and(
        not has_function_privilege('anon', d.fn, 'execute')
        and not has_function_privilege('authenticated', d.fn, 'execute')
        and has_function_privilege('service_role', d.fn, 'execute'))
      from doors d where d.fn is not null), false)
    as "only the server calls the erasure's doors",
  coalesce((select position('''held''' in plan.src) > 0 from plan), false)
    and coalesce((select position('restrict_violation' in erasure.src) > 0 from erasure), false)
    as "an organization keeping records kept for good is held",
  coalesce((select position('public.profiles' in erasure.src) = 0 from erasure), false)
    as "the account's profile goes with the account",
  coalesce((select p.proargnames @> array['name', 'publishing', 'engines', 'clip_files', 'servers', 'export_grants']
      from pg_proc p where p.oid = to_regprocedure('public.erasure_plan(uuid)')), false)
    as "the plan says what each organization holds";
