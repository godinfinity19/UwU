-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE after 0061 (a server is ordered, ended or wiped only as it is wanted, within written limits, by the one
--  program that holds the provider's key). It changes nothing, so the agent's read-only connection runs it too. It
--  answers one row: every column must read `true`. A `false` names what is not as the product expects.
--  Proven on a real Postgres: app/src/test/sql/owner-checks/.
-- ════════════════════════════════════════════════════════════════════════════
with called (name, fn, holder) as (
  values
    ('desire', to_regprocedure('public.ops_desire(uuid,uuid,bigint,text,text,text,text,integer,text,boolean)'), 'nobody'),
    ('follows', to_regprocedure('public.ops_desires_end_follows()'), 'nobody'),
    ('found', to_regprocedure('public.ops_dispatch_found(bigint,text,text,date,uuid,text)'), 'nobody'),
    ('settle', to_regprocedure('public.ops_settle(bigint,bigint,text,text)'), 'uwu_ops'),
    ('waits', to_regprocedure('public.ops_desire_waits(uuid,bigint,text)'), 'uwu_ops'),
    ('undone', to_regprocedure('public.ops_desires_undone(integer)'), 'service_role'),
    ('seen', to_regprocedure('public.ops_host_seen(uuid)'), 'uwu_ops uwu_provider'),
    ('once', to_regprocedure('public.ops_dispatch_once(uuid,bigint,text,integer)'), 'uwu_provider'),
    ('answer', to_regprocedure('public.ops_dispatch_answer(bigint,text,text,date)'), 'uwu_provider'),
    ('back', to_regprocedure('public.ops_dispatch_back(bigint)'), 'uwu_provider'),
    ('of', to_regprocedure('public.ops_dispatches_of(uuid)'), 'uwu_provider'),
    ('address', to_regprocedure('public.ops_server_address(uuid,inet)'), 'uwu_provider'),
    ('open', to_regprocedure('public.ops_agent_open(uuid,bigint,integer)'), 'uwu_provider')
), doors (name, fn, holder, src, as_owner) as (
  select c.name, c.fn, c.holder, p.prosrc, p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false)
    from called c join pg_proc p on p.oid = c.fn
), counted (fn, src) as (
  select p.oid, p.prosrc from pg_proc p where p.oid = to_regprocedure('public.ops_within_limits(text,uuid,integer)')
), roles as (
  select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops', 'uwu_provider')
), limits as (
  select c.oid, c.relrowsecurity from pg_class c where c.oid = to_regclass('public.ops_limits')
), rules (tab, name) as (
  select k.conrelid, k.conname::text from pg_constraint k where k.contype = 'c' and k.convalidated
     and k.conrelid in (to_regclass('public.ops_desires'), to_regclass('public.ops_dispatches'))
)
select
  coalesce((select count(*) = 5 and bool_and(l.relrowsecurity
          and has_table_privilege(r.oid, l.oid, 'SELECT') = (r.rolname = 'service_role')
          and not has_table_privilege(r.oid, l.oid, 'INSERT,UPDATE,DELETE,TRUNCATE'))
      from roles r cross join limits l), false)
    as "0061 its limits, written by nobody and read by the server",
  (select count(*) = 3 from rules where tab = to_regclass('public.ops_desires')
      and name in ('ops_desires_terms', 'ops_desires_handed_end', 'ops_desires_waits'))
    as "a server is wanted on whole terms, or bought on none",
  exists (select 1 from pg_trigger t where t.tgrelid = to_regclass('public.ops_allocations')
      and t.tgname = 'ops_desires_end_follows' and t.tgenabled in ('O', 'A') and t.tgfoid = (select fn from doors where name = 'follows'))
    as "an end that is wanted stays wanted as its server moves on",
  (select count(*) = 5 from rules where tab = to_regclass('public.ops_dispatches') and name in
      ('ops_dispatches_kind', 'ops_dispatches_terms', 'ops_dispatches_answer', 'ops_dispatches_ends_on', 'ops_dispatches_found'))
    and exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.ops_dispatches') and a.attname = 'kind' and a.attnotnull)
    as "a receipt keeps its order, its answer and its last day",
  exists (select 1 from pg_index x where x.indexrelid = to_regclass('public.ops_dispatches_one_owner') and x.indisunique and x.indisvalid)
    as "a server at a provider is ordered for one organization",
  exists (select 1 from doors where name = 'once' and src ~ '<> ''read committed''' and src ~ 'for no key update'
      and src ~ 'pg_advisory_xact_lock' and src ~ 'ops_within_limits\(p_kind' and src ~ 'else ''ceiling''')
    and exists (select 1 from counted where src ~ 'today, kept\), false\)' and src ~ 'kept\.servers < l\.servers'
      and src ~ 'kept\.cents \+ p_monthly_cents <= l\.monthly_cents' and src ~ 'today\.every < l\.orders_a_day'
      and src ~ 'today\.theirs < l\.orders_a_day_each' and src ~ 'today\.every < l\.ends_a_day and today\.theirs < l\.ends_a_day_each'
      and src ~ 'where d\.answer is distinct from ''refused''\) as every' and src ~ 'today\.every < l\.wipes_a_day')
    as "orders are counted one at a time, and none without limits",
  exists (select 1 from doors where name = 'once' and src ~ 'v_wish\.desired is distinct from ''running'' or v_wish\.product is null'
      and src ~ 'v_wish\.desired is distinct from ''ended''' and src ~ 'not v_wish\.though_handed' and src ~ 'interval ''24 hours'''
      and src ~ 'v_order\.provider_ref is null' and src ~ 'v_address is not null')
    as "nothing is sent that is not wanted, held or never ordered",
  exists (select 1 from doors where name = 'settle' and src ~ 'v_sent\.answer is distinct from p_outcome'
      and src ~ 'p_provider_ref is distinct from v_sent\.provider_ref')
    as "Rust Ops writes of a command only what its receipt says",
  exists (select 1 from doors where name = 'back' and src ~ 'd\.answer is null')
    and exists (select 1 from doors where name = 'settle' and src ~ 'p_outcome = ''turned_down'' then\s+if v_left then\s+raise exception')
    and exists (select 1 from pg_trigger t where t.tgrelid = to_regclass('public.ops_intents')
      and t.tgname = 'trg_ops_server_undrawn' and t.tgtype = 9 and t.tgenabled in ('O', 'A')
      and t.tgfoid = to_regprocedure('public.ops_server_drawn()'))
    and exists (select 1 from pg_proc p where p.oid = to_regprocedure('public.ops_server_drawn()') and p.prosrc ~ 'old\.server_id')
    as "a command that never left gives its attempt back",
  exists (select 1 from doors where name = 'waits' and src ~ 'd\.generation = p_seen and d\.waits_for is distinct from p_for'
      and src ~ 'told_at = null')
    and exists (select 1 from doors where name = 'undone' and src ~ 'd\.told_at is null' and src ~ 'd\.waits_for is not null'
      and src ~ 'then not o\.ordered else o\.may_be_ordered and not o\.ended' and src ~ 'set told_at = clock_timestamp')
    as "a wish that waits or is not done is told to a person once",
  coalesce((select count(*) = 65 and bool_and(d.as_owner
          and has_function_privilege(r.oid, d.fn, 'execute') = (r.rolname = any (string_to_array(d.holder, ' '))))
      from roles r cross join doors d), false)
    and coalesce((select count(*) = 5 and bool_and(not has_function_privilege(r.oid, c.fn, 'execute')) from roles r cross join counted c), false)
    as "each door runs as its owner, for its own callers alone";
