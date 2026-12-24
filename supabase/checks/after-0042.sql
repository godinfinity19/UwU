-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0042 (a server is handed over on the facts the product reports,
--  ADR-198, W-257). It changes nothing, so the agent's read-only connection runs it too. It answers one row: every
--  column must read `true`. A `false` names what is not as Rust Ops expects; before 0042 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with reports (tbl) as (
  select to_regclass('public.ops_reports')
), allocations (tbl) as (
  select to_regclass('public.ops_allocations')
), door (fn) as (
  select to_regprocedure('public.ops_report(uuid, uuid, bigint, text, integer, text)')
), unreported (fn) as (
  select to_regprocedure('public.ops_authority_unreported(uuid, bigint, text, text)')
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
  (coalesce((select body ~ 'ops_authority_unreported' from moves), false)
    and coalesce((select p.prosrc ~ 'ops_reports' from pg_proc p where p.oid = (select fn from unreported)), false))
    as "0042 the door reads the product's report before a move",
  (coalesce((select p.prosrc ~ 'ops_authority_unreported' from pg_proc p where p.oid = (select fn from forward)), false)
    and exists (select 1 from pg_trigger t
      where t.tgrelid = (select tbl from allocations) and t.tgname = 'trg_ops_authority_moves_forward'
        and t.tgenabled = 'O' and (t.tgtype::int & 19) = 19 and t.tgfoid = (select fn from forward)))
    as "every hand on a server meets the same report",
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select tbl from reports)), false)
    as "0042 every report kept, with row-level security",
  exists (select 1 from pg_constraint k
    where k.conrelid = (select tbl from reports) and k.conname = 'ops_reports_shape' and k.contype = 'c'
      and k.convalidated
      and pg_get_constraintdef(k.oid) ~ 'unknown_effects IS NOT NULL'
      and pg_get_constraintdef(k.oid) ~ 'export IS NOT NULL')
    as "a report carries a drain's count and export, and no NULL",
  coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = (select fn from door)), false)
    as "the product's door runs as its owner",
  coalesce((select
      not has_function_privilege('anon', fn, 'execute')
      and not has_function_privilege('authenticated', fn, 'execute')
      and case when (select role from ops) is not null then not has_function_privilege('uwu_ops', fn, 'execute') else false end
    from door where fn is not null), false)
    as "no client and no Rust Ops calls the product's door",
  coalesce((select
      has_table_privilege('service_role', tbl, 'SELECT')
      and not has_table_privilege('service_role', tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('service_role', tbl, 'INSERT,UPDATE')
    from reports where tbl is not null), false)
    as "the server reads the reports and writes none",
  coalesce((select
      case when (select role from ops) is not null then
        has_table_privilege('uwu_ops', tbl, 'SELECT')
        and not has_table_privilege('uwu_ops', tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
        and not has_any_column_privilege('uwu_ops', tbl, 'INSERT,UPDATE')
        and exists (select 1 from pg_policy pol where pol.polrelid = tbl and pol.polcmd = 'r' and pol.polpermissive
          and pol.polroles = array[(select role from ops)] and pg_get_expr(pol.polqual, pol.polrelid) = 'true')
      else false end
    from reports where tbl is not null), false)
    as "Rust Ops reads every report and writes none",
  coalesce((select
      not has_table_privilege('anon', r.tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('anon', r.tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
      and not has_table_privilege('authenticated', r.tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege('authenticated', r.tbl, 'SELECT,INSERT,UPDATE,REFERENCES')
    from reports r where r.tbl is not null), false)
    as "no client touches the reports",
  coalesce((select
      not has_function_privilege('anon', fn, 'execute')
      and not has_function_privilege('authenticated', fn, 'execute')
      and not has_function_privilege('service_role', fn, 'execute')
      and case when (select role from ops) is not null then not has_function_privilege('uwu_ops', fn, 'execute') else false end
    from unreported where fn is not null), false)
    as "only the door and the trigger read what a move stands on",
  (select count(*) = 1 from pg_constraint k
    where k.conrelid = (select tbl from reports) and k.contype = 'f' and k.confdeltype = 'r'
      and k.confrelid = (select tbl from allocations)
      and k.conkey::text = (select array_agg(a.attnum order by a.attnum)::text from pg_attribute a
            where a.attrelid = k.conrelid and a.attname in ('server_id', 'org_id')))
    as "a report is kept with its server's allocation";
