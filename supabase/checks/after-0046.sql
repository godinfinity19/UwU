-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0046 (an engine's sealed key answers the server alone, ADR-204, SEC-59).
--  It changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as the product expects; before 0046 the first two read `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with readable (tbl, col) as (
  select c.relname, a.attname
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') and a.attnum > 0 and not a.attisdropped
     and (has_column_privilege('anon', c.oid, a.attnum, 'select') or has_column_privilege('authenticated', c.oid, a.attnum, 'select'))
)
select
  not exists (select 1 from readable where tbl = 'engine_connections')
    and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'engine_connections')
    as "0046 no client reads an engine's connection",
  not exists (select 1 from readable where col like '%\_ciphertext')
    as "no client reads a sealed column of any table",
  has_table_privilege('service_role', 'public.engine_connections', 'select')
    and has_table_privilege('service_role', 'public.engine_connections', 'insert')
    and has_table_privilege('service_role', 'public.engine_connections', 'update')
    and has_table_privilege('service_role', 'public.engine_connections', 'delete')
    as "the server reads and writes the connections",
  coalesce((select c.relrowsecurity from pg_class c where c.oid = 'public.engine_connections'::regclass), false)
    as "row level security is still on";
