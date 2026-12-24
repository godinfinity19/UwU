-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0044 (the product reports its own part of a handover, ADR-199, W-259).
--  It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as the product expects; before 0044 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with report (fn) as (
  select to_regprocedure('public.ops_report(uuid, uuid, bigint, text, integer, text)')
), door (body, runs_as_owner, counts) as (
  select p.prosrc,
    p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false),
    p.prosrc ~ 'v_unsettled > greatest\(p_unknown, 0\)'
  from pg_proc p where p.oid = (select fn from report)
)
select
  coalesce((select counts from door), false)
    as "0044 a drain counts every start not settled",
  coalesce((select counts and body ~ 'expires_at > now\(\)' from door), false)
    as "a freeze still waits for the starts on their way",
  coalesce((select has_function_privilege('service_role', fn, 'execute') from report), false)
    as "the server reports the product's part",
  coalesce((select counts and runs_as_owner from door), false)
    as "the door still runs as its owner";
