-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0051 (the moves that are a person's are made through a person's door,
--  ADR-221). It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column
--  must read `true`. A `false` names what is not as Rust Ops and the product expect. The last column stays `true` until
--  the migration that opens the owner's door runs, whose own check replaces it.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with doors (name, fn, theirs) as (
  values
    ('ops_ask', to_regprocedure('public.ops_ask(uuid, bigint, text)'), null),
    ('ops_move', to_regprocedure('public.ops_move(uuid, bigint, text, text)'), 'uwu_ops'),
    ('ops_move_by', to_regprocedure('public.ops_move_by(uuid, bigint, text, text, uuid)'), null),
    ('ops_resume', to_regprocedure('public.ops_resume(uuid, uuid, bigint, uuid)'), 'service_role'),
    ('ops_reinstall_found', to_regprocedure('public.ops_reinstall_found(uuid, uuid, bigint, uuid, boolean)'), 'service_role'),
    ('ops_agent_enroll', to_regprocedure('public.ops_agent_enroll(uuid, text, text)'), 'service_role'),
    ('ops_agents_unclaimed', to_regprocedure('public.ops_agents_unclaimed()'), 'service_role')
), body (name, src) as (
  select d.name, p.prosrc from doors d join pg_proc p on p.oid = d.fn
), said (name, holds) as (
  values
    ('ops_move', 'ops_move_by\(p_server, p_seen, p_event, p_to, null\)'),
    ('ops_move_by', 'ops_is_a_persons\(v_stage, p_event\) <> \(p_by is not null\)'),
    ('ops_move_by', 'ops_authority_held\(p_server, p_to\)'),
    ('ops_ask', 'm\.role = ''owner'''),
    ('ops_ask', 'not public\.ops_signed_in_lately\(\)'),
    ('ops_agent_enroll', 'and not v_awaited then ''expired'''),
    ('ops_agents_unclaimed', 'a\.stage in \(''managed'', ''ready_paused''\)')
)
select
  (select count(*) = 2 from pg_attribute a where not a.attisdropped
      and (a.attrelid, a.attname) in ((to_regclass('public.ops_authority_moves'), 'asked_by'), (to_regclass('public.ops_intents'), 'found_by')))
    as "0051 whose word it was is kept",
  (select bool_and(coalesce(b.src ~ s.holds, false)) from said s left join body b on b.name = s.name
    where s.name in ('ops_move', 'ops_move_by'))
    as "Rust Ops makes none of a person's moves",
  (select bool_and(coalesce(b.src ~ s.holds, false)) from said s left join body b on b.name = s.name where s.name = 'ops_ask')
    as "an owner asks, signed in lately",
  (select bool_and(coalesce(b.src ~ s.holds, false)) from said s left join body b on b.name = s.name
    where s.name in ('ops_agent_enroll', 'ops_agents_unclaimed'))
    as "a rebuilt server's late host can still be let in",
  (select count(*) = 7 and bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false))
     from doors d join pg_proc p on p.oid = d.fn)
    as "each door runs as its owner",
  (select count(*) = 28 and bool_and(coalesce(has_function_privilege(r.oid, d.fn, 'execute'), false) = coalesce(r.rolname = d.theirs, false))
     from doors d join pg_roles r on r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')
    where d.fn is not null)
    as "each door is its caller's alone, the owner's still shut";
