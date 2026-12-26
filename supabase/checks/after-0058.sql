-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE after 0058 (a sign-up is never refused for the workspace made with it). It changes nothing, so the
--  agent's read-only connection runs it too. It answers one row: every column must read `true`.
--  Proven on a real Postgres: app/src/test/sql/signup-workspace.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with trigger_fn as (
  select p.oid, p.prosrc, p.prosecdef, p.proconfig
    from pg_proc p where p.oid = to_regprocedure('public.handle_new_user()')
)
select
  coalesce((select prosrc ~ 'on conflict \(slug\) do nothing' from trigger_fn), false)
    as "0058 a slug taken meanwhile is passed over",
  coalesce((select prosrc ~ 'btrim\(left\(base_slug, 30\), ''-''\)' from trigger_fn), false)
    as "0058 the slug is trimmed after it is cut",
  coalesce((select prosrc ~ 'btrim\(left\(given\.name, 80\)\)' from trigger_fn), false)
    as "0058 the workspace name fits the table",
  coalesce((select prosecdef and coalesce('search_path=public' = any (proconfig), false) from trigger_fn), false)
    as "0058 the trigger function runs as its owner",
  coalesce((select not has_function_privilege('anon', oid, 'execute')
      and not has_function_privilege('authenticated', oid, 'execute') from trigger_fn), false)
    as "0058 no client runs the trigger function",
  -- a trigger's type as Postgres keeps it: 5 is after each row inserted
  exists (
    select 1 from pg_trigger t
     where t.tgrelid = to_regclass('auth.users') and t.tgfoid = to_regprocedure('public.handle_new_user()')
       and t.tgtype = 5 and t.tgenabled in ('O', 'A'))
    as "0058 it still runs for every new person";
