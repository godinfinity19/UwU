-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0050 (a rebuilt server moves on only once the journal has seen its new
--  host, ADR-220). It changes nothing, so the agent's read-only connection runs it too. It answers one row: every
--  column must read `true`. A `false` names what is not as Rust Ops and the product expect.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with enroll (fn) as (
  select to_regprocedure('public.ops_agent_enroll(uuid, text, text)')
), seen (fn) as (
  select to_regprocedure('public.ops_host_seen(uuid)')
)
select
  (exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.ops_agents') and a.attname = 'heard_at'
      and not a.attisdropped)
    and coalesce((select p.prosrc ~ 'set heard_at = ' from pg_proc p where p.oid = (select fn from enroll)), false))
    as "0050 a host that comes early is remembered",
  coalesce((select p.prosrc ~ '''let_in''' and p.prosrc ~ '''heard''' and p.prosrc ~ 'g.generation = a.generation'
      from pg_proc p where p.oid = (select fn from seen)), false)
    as "what was seen is of the server's present generation",
  (coalesce((select p.prosrc ~ 'ops_host_seen\(p_server\) <> ''heard''' and p.prosrc ~ 'ops_host_seen\(p_server\) <> ''let_in'''
      from pg_proc p where p.oid = to_regprocedure('public.ops_authority_held(uuid, text)')), false)
    and exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = to_regclass('public.ops_allocations') and t.tgname = 'trg_ops_authority_moves_forward'
        and t.tgenabled in ('O', 'A') and p.prosrc ~ 'ops_authority_held'))
    as "a rebuild and a return wait for the new host",
  coalesce((select count(*) = 2 and bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false))
      from pg_proc p where p.oid in (select fn from enroll union all select fn from seen)), false)
    as "both doors run as their owner",
  coalesce((select count(*) = 4 and bool_and(
        has_function_privilege(r.oid, e.fn, 'execute') = (r.rolname = 'service_role')
        and has_function_privilege(r.oid, s.fn, 'execute') = (r.rolname = 'uwu_ops'))
      from enroll e cross join seen s cross join pg_roles r
     where r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')), false)
    as "the server lets a host in, Rust Ops asks what was seen";
