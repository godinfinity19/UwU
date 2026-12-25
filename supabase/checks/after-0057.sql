-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE after 0057 (a managed server's row says where it stands, drawn from the journal). It changes
--  nothing, so the agent's read-only connection runs it too. It answers one row: every column must read `true`. The
--  last one asks every server in the journal, so it may be run again whenever a warning said a row was not drawn.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with doors (name, fn) as (
  values
    ('picture', to_regprocedure('public.ops_server_picture(uuid)')),
    ('draw', to_regprocedure('public.ops_server_draw(uuid)')),
    ('drawn', to_regprocedure('public.ops_server_drawn()'))
), roles as (
  select r.oid from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')
), words (tab, fires) as (
  -- a trigger's type as Postgres keeps it: 21 is after each row inserted or updated, 17 after each row updated
  values ('public.ops_allocations', 17), ('public.ops_intents', 21), ('public.ops_desires', 21), ('public.ops_releases', 17)
)
select
  coalesce((select count(*) = 12 and bool_and(not has_function_privilege(r.oid, d.fn, 'execute'))
      from doors d cross join roles r where d.fn is not null), false)
    as "0057 no role of the API or of Rust Ops draws a row",
  (select bool_and(exists (
      select 1 from pg_trigger t
       where t.tgrelid = to_regclass(w.tab) and t.tgfoid = to_regprocedure('public.ops_server_drawn()')
         and t.tgtype = w.fires and t.tgenabled in ('O', 'A'))) from words w)
    as "each word of the journal draws its server",
  coalesce((select p.prosrc ~ 'exception when others' and coalesce('lock_timeout=2s' = any (p.proconfig), false)
      from pg_proc p where p.oid = to_regprocedure('public.ops_server_drawn()')), false)
    as "a row that cannot be drawn never stops the journal",
  coalesce((select count(*) = 2 and bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false))
      from doors d join pg_proc p on p.oid = d.fn where d.name <> 'picture'), false)
    as "the drawing runs as its owner",
  -- asked through a query of its own, so this file still reads, and reads false, before 0057 has run
  coalesce((xpath('/row/behind/text()', query_to_xml(
      case when to_regprocedure('public.ops_server_picture(uuid)') is null then 'select -1 as behind' else
        'select count(*) as behind from public.ops_allocations a
           join public.managed_servers s on s.id = a.server_id
           cross join lateral public.ops_server_picture(a.server_id) p
          where (s.status, s.last_error) is distinct from (p.status, p.last_error)' end,
      false, true, '')))[1]::text = '0', false)
    as "every server's row says what its journal says";
