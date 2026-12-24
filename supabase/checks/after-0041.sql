-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0041 (a server is sealed and handed to its customer only once every
--  command reserved for it has settled, W-257). It changes nothing, so the agent's read-only connection runs it too.
--  It answers one row: every column must read `true`. A `false` names what is not as Rust Ops expects; before 0041
--  every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with held (fn) as (
  select to_regprocedure('public.ops_authority_held(uuid, text)')
), forward (fn) as (
  select to_regprocedure('public.ops_authority_moves_forward()')
), ops (role) as (
  select (select oid from pg_roles where rolname = 'uwu_ops')
), moves (body) as (
  -- the door's own words, or since 0051 those of the function it hands every move to
  select case when m.prosrc ~ 'ops_move_by' then b.prosrc else m.prosrc end
    from pg_proc m
    left join pg_proc b on b.oid = to_regprocedure('public.ops_move_by(uuid, bigint, text, text, uuid)')
   where m.oid = to_regprocedure('public.ops_move(uuid, bigint, text, text)')
)
select
  (coalesce((select body ~ 'ops_authority_held' from moves), false)
    and coalesce((select p.prosrc ~ 'ops_intents' from pg_proc p where p.oid = (select fn from held)), false))
    as "0041 the door counts a server's open commands before a seal",
  (coalesce((select p.prosrc ~ 'ops_authority_held' from pg_proc p where p.oid = (select fn from forward)), false)
    and exists (select 1 from pg_trigger t
      where t.tgrelid = to_regclass('public.ops_allocations') and t.tgname = 'trg_ops_authority_moves_forward'
        and t.tgenabled = 'O' and (t.tgtype::int & 19) = 19 and t.tgfoid = (select fn from forward)))
    as "every hand on a server meets the same count",
  coalesce((select
      not has_function_privilege('anon', fn, 'execute')
      and not has_function_privilege('authenticated', fn, 'execute')
      and not has_function_privilege('service_role', fn, 'execute')
      and case when (select role from ops) is not null then not has_function_privilege('uwu_ops', fn, 'execute') else false end
    from held where fn is not null), false)
    as "only the door and the trigger read the count";
