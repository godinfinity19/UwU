-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0053 (what a managed server is to run, and what its host says of it,
--  W-221). It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must
--  read `true`. A `false` names what is not as Rust Ops and the product expect.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with releases (rel) as (
  select to_regclass('public.ops_releases')
), doors (name, fn, theirs) as (
  values
    ('reserve', to_regprocedure('public.ops_release_reserve(uuid, bigint)'), 'uwu_ops'),
    ('keep', to_regprocedure('public.ops_release_keep(uuid, bigint, bigint, text, text, text)'), 'uwu_ops'),
    ('newest', to_regprocedure('public.ops_release_newest(text)'), 'service_role'),
    ('report', to_regprocedure('public.ops_release_report(text, bigint, text)'), 'service_role')
), body (name, src) as (
  select d.name, p.prosrc from doors d join pg_proc p on p.oid = d.fn
), rules as (
  select c.conname, c.contype, c.confdeltype, c.confrelid from pg_constraint c
   where c.conrelid = (select rel from releases) and c.convalidated
), roles as (
  select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'uwu_ops')
)
select
  coalesce((select c.relrowsecurity from pg_class c where c.oid = (select rel from releases)), false)
    and coalesce((select count(*) = 4 and bool_and(
          has_table_privilege(r.oid, (select rel from releases), 'SELECT') = (r.rolname = 'service_role')
          and not has_table_privilege(r.oid, (select rel from releases), 'INSERT,UPDATE,DELETE,TRUNCATE')
          and not has_any_column_privilege(r.oid, (select rel from releases), 'INSERT,UPDATE'))
      from roles r), false)
    as "0053 releases, written by nobody and read by the server",
  exists (select 1 from rules where conname = 'ops_releases_number_once' and contype = 'p')
    and coalesce((select src ~ 'for no key update' and src ~ 'max\(r\.sequence\)' from body where name = 'reserve'), false)
    as "a server's number is given once, under its lock",
  (select count(*) = 2 from rules where conname in ('ops_releases_says_its_row', 'ops_releases_kept_whole') and contype = 'c')
    as "what is kept is whole, and names its own row",
  exists (select 1 from rules where contype = 'f' and confdeltype = 'r' and confrelid = to_regclass('public.ops_allocations'))
    as "a server with releases stays in the books",
  coalesce((select src ~ 'p_generation is distinct from v_generation' from body where name = 'keep'), false)
    and coalesce((select src ~ 'k\.generation = a\.generation' from body where name = 'newest'), false)
    -- 0054 hears a host of every release kept since it was let in, and of none from before
    and coalesce((select src ~ 'r\.generation = v_generation'
        or (src ~ 'g\.generation into v_server, v_since' and src ~ 'r\.generation >= v_since') from body where name = 'report'), false)
    as "only the present generation's are kept, offered or reported",
  coalesce((select src ~ 'g\.ended_at is null' from body where name = 'newest'), false)
    and coalesce((select src ~ 'g\.ended_at is null' from body where name = 'report'), false)
    as "a host that was turned away is offered and heard nothing",
  coalesce((select p.prosrc ~ 'newest\.ended is distinct from ''healthy''' from pg_proc p
      where p.oid = to_regprocedure('public.ops_authority_held(uuid, text)')), false)
    and exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = to_regclass('public.ops_allocations') and t.tgname = 'trg_ops_authority_moves_forward'
        and t.tgenabled in ('O', 'A') and p.prosrc ~ 'when ''unapplied''')
    as "a server that comes back waits for its newest release",
  (select count(*) = 4 and bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false))
     from doors d join pg_proc p on p.oid = d.fn)
    as "each release door runs as its owner",
  coalesce((select count(*) = 16 and bool_and(has_function_privilege(r.oid, d.fn, 'execute') = (r.rolname = d.theirs))
      from doors d cross join roles r where d.fn is not null), false)
    as "Rust Ops issues, and the server offers and hears";
