-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0054 (a release its host will not apply is known, and why, W-321). It
--  changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read `true`.
--  A `false` names what is not as the product expects.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with releases (rel, why) as (
  select c.oid, a.attnum from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'refusal' and not a.attisdropped
   where c.oid = to_regclass('public.ops_releases')
), rules (name, says) as (
  select c.conname, pg_get_constraintdef(c.oid) from pg_constraint c
   where c.conrelid = (select rel from releases) and c.contype = 'c' and c.convalidated
), door (fn, src, as_owner) as (
  select p.oid, p.prosrc, p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false) from pg_proc p
   where p.oid = to_regprocedure('public.ops_release_refuse(text, bigint, text)')
), roles as (
  select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')
)
select
  coalesce((select count(*) = 4 and bool_and(
          has_column_privilege(r.oid, t.rel, t.why, 'SELECT') = (r.rolname = 'service_role')
          and not has_any_column_privilege(r.oid, t.rel, 'INSERT,UPDATE'))
      from roles r cross join releases t), false)
    as "0054 why, written by nobody and read by the server",
  exists (select 1 from rules where name = 'ops_releases_ended_check' and says ~ '''refused''')
    and exists (select 1 from rules where name = 'ops_releases_refused_why'
      and says ~ 'COALESCE' and says ~ '''unsigned''' and says ~ '''unexplained_journal''' and says ~ 'refusal IS NULL')
    as "a release may end refused, and never without why",
  coalesce((select src ~ 'for no key update' and src ~ 'g\.ended_at is null' from door), false)
    as "a host being turned away is waited for, then not heard",
  coalesce((select src ~ 'r\.generation = v_generation' and src ~ 'r\.kept_at is not null' from door), false)
    as "only what was kept for the present generation is refused",
  coalesce((select src ~ 'if v_ended is null then' from door), false)
    as "the first word on how a release ended stands",
  coalesce((select as_owner from door), false)
    and coalesce((select count(*) = 4 and bool_and(has_function_privilege(r.oid, d.fn, 'execute') = (r.rolname = 'service_role'))
      from roles r cross join door d), false)
    as "its door runs as its owner, for the server alone";
