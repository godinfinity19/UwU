-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0047 (which host may speak as a managed server's agent, ADR-206,
--  W-221). It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must
--  read `true`. A `false` names what is not as the product expects; before 0047 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with agents (tbl) as (
  select to_regclass('public.ops_agents')
), called (fn, by_whom) as (
  values
    (to_regprocedure('public.ops_agent_open(uuid, bigint, integer)'), 'service_role'),
    (to_regprocedure('public.ops_agent_end(uuid)'), 'uwu_ops'),
    (to_regprocedure('public.ops_agent_enroll(uuid, text, text)'), 'service_role'),
    (to_regprocedure('public.ops_agent_standing(text)'), 'service_role'),
    (to_regprocedure('public.ops_agents_unclaimed()'), 'service_role'),
    (to_regprocedure('public.ops_agents_end_with_authority()'), 'nobody')
), doors (n, owned, alone) as (
  select count(*),
    bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false)),
    bool_and((select count(*) = 4 and bool_and(has_function_privilege(r.oid, p.oid, 'execute') = (r.rolname = c.by_whom))
      from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')))
  from called c join pg_proc p on p.oid = c.fn
)
select
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select tbl from agents)), false)
    as "0047 the hosts let in, with row-level security",
  coalesce((select t.tgenabled in ('O', 'A') and pg_get_triggerdef(t.oid) ~ 'AFTER UPDATE OF stage'
                   and pg_get_triggerdef(t.oid) ~ 'customer_setup' and p.prosrc ~ 'ops_agent_end\(new\.server_id\)'
              from pg_trigger t join pg_proc p on p.oid = t.tgfoid
             where t.tgrelid = to_regclass('public.ops_allocations') and t.tgname = 'trg_ops_agents_end'), false)
    as "a host ends as its server goes to its customer",
  coalesce((select p.prosrc ~ 'a\.server_id = p_server for no key update;' and p.prosrc ~ '''spent'''
              from pg_proc p where p.oid = to_regprocedure('public.ops_agent_enroll(uuid, text, text)')), false)
    as "a token lets one host in, under the server's own lock",
  (select count(*) = 4 from pg_index i join pg_class c on c.oid = i.indexrelid
    where i.indrelid = (select tbl from agents) and i.indisunique and i.indisvalid
      and c.relname in ('ops_agents_token_once', 'ops_agents_key_once', 'ops_agents_one_host', 'ops_agents_one_token'))
    as "one host a server, and a key let in once",
  (select n = 6 and owned from doors)
    as "every door runs as its owner",
  (select n = 6 and alone from doors)
    as "the server opens and lets in, Rust Ops ends",
  coalesce((select
      has_table_privilege('service_role', tbl, 'SELECT')
      and not has_table_privilege('service_role', tbl, 'INSERT,UPDATE,DELETE,TRUNCATE')
      and not has_any_column_privilege('service_role', tbl, 'INSERT,UPDATE')
    from agents where tbl is not null), false)
    as "the server reads the hosts and writes none",
  coalesce((select bool_and(
      not has_table_privilege(r.rolname, a.tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege(r.rolname, a.tbl, 'SELECT,INSERT,UPDATE,REFERENCES')) and count(*) = 3
    from agents a cross join pg_roles r
    where a.tbl is not null and r.rolname in ('anon', 'authenticated', 'uwu_ops')), false)
    as "neither a client nor Rust Ops touches the hosts";
