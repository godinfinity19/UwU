-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE after 0059 (one live install of a template on a connection). It changes nothing, so the agent's
--  read-only connection runs it too. It answers one row: every column must read `true`.
--  Proven on a real Postgres: app/src/test/sql/install-once.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
select
  coalesce((
    select i.indisunique and i.indisvalid
       and pg_get_indexdef(i.indexrelid) ~ '\(org_id, connection_id, template_id\)'
       and coalesce(pg_get_expr(i.indpred, i.indrelid) ~ 'status <> ''removed''', false)
      from pg_index i where i.indexrelid = to_regclass('public.workflow_installs_once')), false)
    as "0059 one live install of a template on a connection",
  not exists (
    select 1 from public.workflow_installs
     where status <> 'removed'
     group by org_id, connection_id, template_id
    having count(*) > 1)
    as "0059 no connection holds two";
