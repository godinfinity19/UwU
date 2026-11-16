-- ════════════════════════════════════════════════════════════════════════════
--  Run this BEFORE 0022. It changes nothing. It counts the runs whose progress
--  the stricter check would refuse: the answer must be 0, or 0022 stops with a
--  check violation and changes nothing.
--  Proven on a real Postgres: app/src/test/sql/tenancy.test.ts.
-- ════════════════════════════════════════════════════════════════════════════
select count(*)::int as "runs 0022 would refuse"
from public.workflow_runs
where progress is not null
  and not (
    jsonb_typeof(progress) = 'object'
    and coalesce(jsonb_typeof(progress -> 'seq') = 'number', false)
    and coalesce(jsonb_typeof(progress -> 'stages') = 'array', false)
    and pg_column_size(progress) <= 16384
  );
