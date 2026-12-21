-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0040 (who holds a server moves only along the diagram, W-256).
--  It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as Rust Ops expects; before 0040 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with allocations (tbl) as (
  select to_regclass('public.ops_allocations')
), forward (fn) as (
  select to_regprocedure('public.ops_authority_moves_forward()')
)
select
  (to_regprocedure('public.ops_advance(uuid, bigint)') is null
    and to_regprocedure('public.ops_move(uuid, bigint, text, text)') is not null)
    as "0040 no door grows a generation outside the diagram",
  (coalesce((select p.prosrc ~ 'ops_authority_edges' from pg_proc p where p.oid = (select fn from forward)), false)
    and exists (select 1 from pg_trigger t
      where t.tgrelid = (select tbl from allocations) and t.tgname = 'trg_ops_authority_moves_forward' and t.tgenabled = 'O'
        and (t.tgtype::int & 19) = 19 and t.tgfoid = (select fn from forward)))
    as "every move of who holds a server follows the diagram";
