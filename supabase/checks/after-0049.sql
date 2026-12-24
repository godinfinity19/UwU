-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0049 (a person's grant to export their own videos from Google, and each
--  export made under it; ADR-215). It changes nothing, so the agent's read-only connection runs it too. It answers one
--  row: every column must read `true`. A `false` names what is not as the exports expect; before 0049 every column
--  reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with kept (grants, exports) as (
  select to_regclass('public.portability_grants'), to_regclass('public.portability_exports')
)
select
  (select count(*) = 2 from pg_class c where c.oid in (select unnest(array[grants, exports]) from kept) and c.relrowsecurity)
    as "0049 grants and exports, closed to clients",
  exists (select 1 from pg_constraint k
    where k.conrelid = (select grants from kept) and k.conname = 'portability_grants_once' and k.contype = 'u')
    and exists (select 1 from pg_index i
      where i.indrelid = (select exports from kept) and i.indisunique
        and i.indexrelid = to_regclass('public.portability_exports_one_running') and i.indpred is not null)
    as "one grant a channel, one export at a time under it",
  exists (select 1 from pg_constraint k
    where k.conrelid = (select exports from kept) and k.conname = 'portability_exports_grant' and k.contype = 'f'
      and k.confrelid = (select grants from kept) and k.confdeltype = 'c' and cardinality(k.conkey) = 2)
    as "an export stands under its own organization's grant",
  (select count(*) = 7 from pg_constraint k
    where k.conrelid = (select exports from kept) and k.contype = 'c' and k.convalidated
      and k.conname in ('portability_exports_state_check', 'portability_exports_tries_range', 'portability_exports_job_len',
        'portability_exports_job_whole', 'portability_exports_runs_as_a_job', 'portability_exports_addresses_whole',
        'portability_exports_addresses_when_complete'))
    as "an export's record can only say what is so",
  (select count(*) = 3 from pg_constraint k
    where k.contype = 'f' and k.confdeltype = 'c'
      and ((k.conrelid in (select unnest(array[grants, exports]) from kept) and k.confrelid = to_regclass('public.organizations'))
        or (k.conrelid = (select grants from kept) and k.confrelid = to_regclass('auth.users'))))
    as "a grant goes with its person and its organization",
  coalesce((select
      has_table_privilege('service_role', grants, 'SELECT') and has_table_privilege('service_role', grants, 'INSERT')
      and has_table_privilege('service_role', grants, 'UPDATE') and has_table_privilege('service_role', grants, 'DELETE')
      and has_table_privilege('service_role', exports, 'SELECT') and has_table_privilege('service_role', exports, 'INSERT')
      and has_table_privilege('service_role', exports, 'UPDATE') and has_table_privilege('service_role', exports, 'DELETE')
    from kept), false)
    as "the server reads and writes both",
  (select count(*) = 4 and not bool_or(
      has_table_privilege(client, tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_any_column_privilege(client, tbl, 'SELECT,INSERT,UPDATE,REFERENCES'))
    from kept, unnest(array[grants, exports]) tbl, unnest(array['anon', 'authenticated']) client where tbl is not null)
    as "no client reads or writes either",
  (select count(*) = 3 from pg_index i
    where i.indexrelid in (to_regclass('public.idx_portability_grants_person'),
      to_regclass('public.idx_portability_exports_latest'), to_regclass('public.idx_portability_exports_org')))
    as "the reads have their indexes";
