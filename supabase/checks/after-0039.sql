-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0039 (who holds each server Rust Ops manages, ADR-182, W-220).
--  It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as Rust Ops expects; before 0039 every column reads `false`. The advance
--  outside the diagram takes a revision while it is there; 0040 drops it (W-256).
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with allocations (tbl) as (
  select to_regclass('public.ops_allocations')
), moves (tbl) as (
  select to_regclass('public.ops_authority_moves')
), door (fn) as (
  select to_regprocedure('public.ops_move(uuid, bigint, text, text)')
), diagram (fn) as (
  select to_regprocedure('public.ops_authority_edges()')
), ops (role) as (
  select (select oid from pg_roles where rolname = 'uwu_ops')
)
select
  (select count(*) = 2 from pg_attribute a
    where a.attrelid = (select tbl from allocations) and not a.attisdropped and a.attnotnull
      and ((a.attname = 'stage' and a.atttypid = 'text'::regtype) or (a.attname = 'revision' and a.atttypid = 'bigint'::regtype)))
    as "0039 a stage and a revision on every allocation",
  coalesce((select (select count(*) from regexp_matches(pg_get_constraintdef(k.oid), '''[a-z_]+''', 'g')) = 14
      from pg_constraint k
     where k.conrelid = (select tbl from allocations) and k.conname = 'ops_allocations_stage' and k.contype = 'c'), false)
    as "a stage is one of the diagram's fourteen",
  exists (select 1 from pg_trigger t
    where t.tgrelid = (select tbl from allocations) and t.tgname = 'trg_ops_authority_moves_forward' and t.tgenabled = 'O'
      and (t.tgtype::int & 19) = 19 and t.tgfoid = to_regprocedure('public.ops_authority_moves_forward()'))
    as "the authority only moves forward",
  coalesce((select p.prosrc ~ 'revision' from pg_proc p where p.oid = to_regprocedure('public.ops_advance(uuid, bigint)')),
    to_regprocedure('public.ops_move(uuid, bigint, text, text)') is not null)
    as "an advance outside the diagram takes a revision, or is gone",
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select tbl from moves)), false)
    as "0039 every move kept, with row-level security",
  coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = (select fn from door)), false)
    as "the door runs as its owner",
  coalesce((select
      not has_function_privilege('anon', fn, 'execute')
      and not has_function_privilege('authenticated', fn, 'execute')
      and not has_function_privilege('service_role', fn, 'execute')
      and case when (select role from ops) is not null then has_function_privilege('uwu_ops', fn, 'execute') else false end
    from door where fn is not null), false)
    as "only Rust Ops calls the door",
  coalesce((select
      has_table_privilege('service_role', tbl, 'SELECT')
      and not has_table_privilege('service_role', tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('service_role', tbl, 'INSERT,UPDATE')
    from moves where tbl is not null), false)
    as "the server reads the moves and writes none",
  coalesce((select
      case when (select role from ops) is not null then
        has_table_privilege('uwu_ops', tbl, 'SELECT')
        and not has_table_privilege('uwu_ops', tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
        and not has_any_column_privilege('uwu_ops', tbl, 'INSERT,UPDATE')
        and exists (select 1 from pg_policy pol where pol.polrelid = tbl and pol.polcmd = 'r' and pol.polpermissive
          and pol.polroles = array[(select role from ops)] and pg_get_expr(pol.polqual, pol.polrelid) = 'true')
      else false end
    from moves where tbl is not null), false)
    as "Rust Ops reads every move and writes none",
  coalesce((select
      not has_table_privilege('anon', m.tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('anon', m.tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
      and not has_table_privilege('authenticated', m.tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('authenticated', m.tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
      and not has_function_privilege('anon', d.fn, 'execute')
      and not has_function_privilege('authenticated', d.fn, 'execute')
    from moves m, diagram d where m.tbl is not null and d.fn is not null), false)
    as "no client touches the moves or the diagram",
  (select count(*) = 1 from pg_constraint k
    where k.conrelid = (select tbl from moves) and k.contype = 'f' and k.confdeltype = 'r'
      and k.confrelid = (select tbl from allocations)
      and k.conkey::text = (select array_agg(a.attnum order by a.attnum)::text from pg_attribute a
            where a.attrelid = k.conrelid and a.attname in ('server_id', 'org_id')))
    as "a move is kept with its server's allocation";
