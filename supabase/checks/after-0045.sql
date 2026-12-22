-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0045 (a person's word ends the review of a drain, ADR-201, W-265).
--  It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as the product expects; before 0045 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with review (fn) as (
  select to_regprocedure('public.ops_review(uuid, uuid, bigint, uuid, uuid[])')
), door (body, runs_as_owner) as (
  select p.prosrc, p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false)
  from pg_proc p where p.oid = (select fn from review)
)
select
  coalesce((select body ~ 'v_stage <> ''needs_review_draining''' and body ~ 'kind = ''publication''' from door), false)
    as "0045 a person ends a drain's review, letting go of posts only",
  coalesce((select prosrc ~ 'needs_review_draining'' and p_to = ''draining''' and prosrc ~ 'r.fact = ''reviewed'''
              from pg_proc where oid = to_regprocedure('public.ops_authority_unreported(uuid, bigint, text, text)')), false)
    as "a reviewed server drains again on that word alone",
  coalesce((select pg_get_constraintdef(oid) ~ 'reviewed_by IS NOT NULL' from pg_constraint
             where conrelid = to_regclass('public.ops_reports') and conname = 'ops_reports_shape'), false)
    as "a review keeps who said it",
  coalesce((select has_function_privilege('service_role', fn, 'execute')
                   and not has_function_privilege('anon', fn, 'execute')
                   and not has_function_privilege('authenticated', fn, 'execute')
              from review), false)
    as "the server alone says it",
  coalesce((select runs_as_owner from door), false)
    as "the review runs as its owner";
