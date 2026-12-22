-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0048 (a server that comes back is reinstalled by one command, reserved
--  once in its generation, ADR-209). It changes nothing, so the agent's read-only connection runs it too. It answers one
--  row: every column must read `true`. A `false` names what is not as Rust Ops and the product expect.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with reserve (fn) as (
  select to_regprocedure('public.ops_reserve(uuid, bigint, text, integer, text, integer)')
), dispatch (fn) as (
  select to_regprocedure('public.ops_dispatch_once(uuid, bigint, text, integer)')
), uniques (name) as (
  select c.relname::text from pg_index i join pg_class c on c.oid = i.indexrelid
   where i.indrelid = to_regclass('public.ops_intents') and i.indisunique and i.indisvalid
)
select
  coalesce((select pg_get_constraintdef(c.oid) ~ 'reinstall' from pg_constraint c
      where c.conrelid = to_regclass('public.ops_intents') and c.conname = 'ops_intents_kind_check'), false)
    as "0048 a reinstall is a command the journal takes",
  coalesce((select count(*) = 2 and bool_and(p.prosrc ~ 'p_kind = ''reinstall'' and v_stage <> ''restore_approved''')
      from pg_proc p where p.oid in (select fn from reserve union all select fn from dispatch)), false)
    as "only for a server whose return was approved",
  (select count(*) filter (where name in ('ops_intents_ordered_once', 'ops_intents_reinstalled_once')) = 2
      and count(*) filter (where name = 'ops_intents_accepted_once') = 0 from uniques)
    as "taken once in a generation, an order and an end once for good",
  (coalesce((select p.prosrc ~ '''unsent''' and p.prosrc ~ '''sent''' and p.prosrc ~ 'its_reinstall'
      from pg_proc p where p.oid = to_regprocedure('public.ops_authority_held(uuid, text)')), false)
    and exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = to_regclass('public.ops_allocations') and t.tgname = 'trg_ops_authority_moves_forward'
        and t.tgenabled in ('O', 'A') and p.prosrc ~ 'ops_authority_held'))
    as "the moves on either side of a reinstall wait for it",
  coalesce((select count(*) = 2 and bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false))
      from pg_proc p where p.oid in (select fn from reserve union all select fn from dispatch)), false)
    as "both doors run as their owner",
  coalesce((select count(*) = 4 and bool_and(
        has_function_privilege(r.oid, d.fn, 'execute') = (r.rolname = 'uwu_ops')
        and has_function_privilege(r.oid, s.fn, 'execute') = (r.rolname = 'service_role'))
      from reserve d cross join dispatch s cross join pg_roles r
     where r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')), false)
    as "Rust Ops reserves, the server dispatches",
  exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid
      where i.indrelid = to_regclass('public.ops_allocations') and i.indisvalid and c.relname = 'idx_ops_allocations_stage')
    as "servers are read by their stage through an index";
