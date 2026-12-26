-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE after 0060 (when a managed server's host last asked, and the two things only its silence tells). It
--  changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as the product expects.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with moments (rel, att) as (
  select a.attrelid, a.attnum
    from (values ('public.ops_agents', 'asked_at'), ('public.ops_agents', 'told_at'), ('public.ops_releases', 'told_at')) m (tab, name)
    join pg_attribute a on a.attrelid = to_regclass(m.tab) and a.attname = m.name and not a.attisdropped
), called (name, fn, holder) as (
  values
    ('asked', to_regprocedure('public.ops_agent_asked(text)'), 'nobody'),
    ('standing', to_regprocedure('public.ops_agent_standing(text)'), 'service_role'),
    ('newest', to_regprocedure('public.ops_release_newest(text)'), 'service_role'),
    ('silent', to_regprocedure('public.ops_agents_silent(integer)'), 'service_role'),
    ('unended', to_regprocedure('public.ops_releases_unended(integer)'), 'service_role')
), doors (name, fn, holder, src, writes, as_owner) as (
  select c.name, c.fn, c.holder, p.prosrc, p.provolatile = 'v', p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false)
    from called c join pg_proc p on p.oid = c.fn
), roles as (
  select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')
)
select
  coalesce((select count(*) = 12 and bool_and(
          has_column_privilege(r.oid, m.rel, m.att, 'SELECT') = (r.rolname = 'service_role')
          and not has_column_privilege(r.oid, m.rel, m.att, 'INSERT,UPDATE'))
      from roles r cross join moments m), false)
    as "0060 its moments, written by nobody and read by the server",
  coalesce((select count(*) = 2 and bool_and(writes and src ~ 'public\.ops_agent_asked\(p_key\);' and src ~ 'g\.ended_at is null')
      from doors where name in ('standing', 'newest')), false)
    as "both doors a host asks at keep when, and answer who is in",
  exists (select 1 from doors where name = 'asked' and src ~ 'transaction_read_only' and src ~ 'skip locked'
      and src ~ 'i\.ended_at is null' and src ~ 'interval ''10 minutes''')
    as "keeping when never costs a host its answer",
  exists (select 1 from doors where name = 'silent' and src ~ 'set told_at' and src ~ 'g\.told_at < g\.asked_at'
      and src ~ 'g\.ended_at is null' and src ~ 'skip locked')
    as "a host that stopped asking is told of once",
  exists (select 1 from doors where name = 'unended' and src ~ 'set told_at' and src ~ 'r\.told_at is null'
      and src ~ 'r\.ended is null' and src ~ 'g\.asked_at > r\.kept_at' and src ~ 'skip locked')
    as "a release that never ended is told of once",
  coalesce((select count(*) = 20 and bool_and(d.as_owner and has_function_privilege(r.oid, d.fn, 'execute') = (r.rolname = d.holder))
      from roles r cross join doors d), false)
    as "each runs as its owner, for the server alone";
