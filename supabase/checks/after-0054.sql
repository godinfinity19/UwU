-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0054 (a release its host never began is known, and why, W-321). It
--  changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read `true`.
--  A `false` names what is not as the product expects.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with releases (rel) as (
  select c.oid from pg_class c where c.oid = to_regclass('public.ops_releases')
), said (rel, name, att, kept, by_itself) as (
  select a.attrelid, a.attname, a.attnum, a.attnotnull, pg_get_expr(d.adbin, d.adrelid)
    from releases r
    join pg_attribute a on a.attrelid = r.rel and a.attname in ('refusal', 'over_work', 'way_back', 'unheard_since')
      and not a.attisdropped
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
), rules (name, says) as (
  select c.conname, pg_get_constraintdef(c.oid) from pg_constraint c
   where c.conrelid = (select rel from releases) and c.contype = 'c' and c.convalidated
), doors (name, holder, fn, src, as_owner) as (
  select p.proname, d.holder, p.oid, p.prosrc, p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false)
    from (values ('public.ops_release_report(text, bigint, text)', 'service_role'),
                 ('public.ops_release_refuse(text, bigint, text)', 'service_role'),
                 ('public.ops_release_put_off(uuid, bigint)', 'service_role'),
                 ('public.ops_release_unheard(uuid, bigint, boolean)', 'service_role'),
                 ('public.ops_release_keep_over_work(uuid, bigint, bigint, text, text, text)', 'uwu_ops'),
                 ('public.ops_release_reserve(uuid, bigint)', 'uwu_ops')) d (signature, holder)
    join pg_proc p on p.oid = to_regprocedure(d.signature)
), ends (name, src) as (
  select name, src from doors where name in ('ops_release_report', 'ops_release_refuse', 'ops_release_put_off')
), roles as (
  select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')
)
select
  coalesce((select count(*) = 16 and bool_and(
          has_column_privilege(r.oid, s.rel, s.att, 'SELECT') = (r.rolname = 'service_role')
          and not has_any_column_privilege(r.oid, s.rel, 'INSERT,UPDATE'))
      from roles r cross join said s), false)
    as "0054 its words, written by nobody and read by the server",
  exists (select 1 from rules where name = 'ops_releases_ended_check' and says ~ '''refused''')
    and exists (select 1 from rules where name = 'ops_releases_refused_why' and says ~ 'COALESCE'
      and says ~ '''unsigned''' and says ~ '''unexplained_journal''' and says ~ '''no_images''' and says ~ 'refusal IS NULL')
    as "a release may end refused, and never without why",
  exists (select 1 from rules where name = 'ops_releases_ended_check' and says ~ '''customer_busy''')
    and exists (select 1 from said where name = 'over_work' and kept and by_itself = 'false')
    as "a release may be put off for work, and none is run over unasked",
  exists (select 1 from doors where name = 'ops_release_unheard' and src ~ 'for no key update'
      and src ~ 'when p_unheard then coalesce\(r\.unheard_since, clock_timestamp\(\)\) end'
      and src ~ 'r\.generation = v_generation' and src ~ 'r\.ended is null' and src ~ 'r\.kept_at is not null')
    as "an engine's silence is kept from its first moment to its end",
  coalesce((select count(*) = 3 and bool_and(src ~ 'for no key update'
          and (name = 'ops_release_put_off' or src ~ 'g\.ended_at is null')) from ends), false)
    as "a host being turned away is waited for, then not heard",
  coalesce((select count(*) = 3 and bool_and(src ~ 'r\.kept_at is not null' and case name
          when 'ops_release_put_off' then src ~ 'r\.generation = v_generation'
          else src ~ 'g\.generation into v_server, v_since' and src ~ 'r\.generation >= v_since' end) from ends), false)
    as "a host is heard of what it was given, whatever moved since",
  coalesce((select count(*) = 3 and bool_and(src ~ 'if v_ended is null then') from ends), false)
    as "the first word on how a release ended stands",
  exists (select 1 from doors where name = 'ops_release_reserve'
      and src ~ 'i\.kind = ''reinstall'' and i\.outcome = ''accepted''' and src ~ 'max\(n\.way_back\)'
      and src ~ 'n\.refusal = ''no_way_back''' and src ~ 'v_generation, v_healthy\)')
    as "a release goes back only to what its host still holds",
  coalesce((select count(*) = 24 and bool_and(d.as_owner and has_function_privilege(r.oid, d.fn, 'execute') = (r.rolname = d.holder))
      from roles r cross join doors d), false)
    as "each door runs as its owner, for its own role alone";
