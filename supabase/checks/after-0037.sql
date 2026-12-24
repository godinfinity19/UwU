-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after 0037 (a new organization made once for each request, ADR-194). It
--  changes nothing, so the agent's read-only connection runs it too. It answers one row: every column must read
--  `true`. A `false` names what is not as the create dialog expects; before 0037 every column reads `false`.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
with door (fn) as (
  select to_regprocedure('public.provision_org(text, text, uuid, uuid)')
), once (idx) as (
  select to_regclass('public.organizations_request_once')
)
select
  exists (select 1 from pg_attribute a
    where a.attrelid = to_regclass('public.organizations') and a.attname = 'request_key'
      and a.atttypid = 'uuid'::regtype and not a.attisdropped)
    as "0037 an organization keeps its request key",
  coalesce((select i.indisunique
      and (select array_agg(a.attname::text order by k.ord)
             from unnest(i.indkey::int2[]) with ordinality k(attnum, ord)
             join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) = array['created_by', 'request_key']
      and pg_get_expr(i.indpred, i.indrelid) = '(request_key IS NOT NULL)'
    from pg_index i where i.indexrelid = (select idx from once)), false)
    as "one organization for each person's request key",
  coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig) from pg_proc p where p.oid = (select fn from door)), false)
    as "the keyed door runs as its owner",
  coalesce((select
      not has_function_privilege('anon', fn, 'execute')
      and not has_function_privilege('authenticated', fn, 'execute')
      and has_function_privilege('service_role', fn, 'execute')
    from door where fn is not null), false)
    as "only the server calls the keyed door";
