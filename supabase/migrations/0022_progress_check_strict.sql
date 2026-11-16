-- ════════════════════════════════════════════════════════════════════════════
--  0022 — the progress check refuses a report with a member missing
--
--  0019's check compares `jsonb_typeof(progress -> 'seq')` with 'number' and
--  `jsonb_typeof(progress -> 'stages')` with 'array'. For a report that has no
--  such member the comparison is NULL, and a CHECK lets a NULL through as if it
--  were true: `{"stages":[]}` and `{"seq":1}` were both stored (found on the SQL
--  harness on 2026-11-16, while 0021's own check was written). The app has never
--  written one: the ingest refuses a malformed report before it is stored
--  (app/src/lib/progress/schema.ts). This makes the table's last line of
--  defence say what it meant.
--
--  A row that would fail the stricter check stops this migration, so it is
--  counted first (supabase/checks/before-0022.sql must answer 0).
--
--  Undo: run 0019 again (it drops and re-adds the check as it was).
-- ════════════════════════════════════════════════════════════════════════════

begin;

alter table public.workflow_runs
  drop constraint if exists workflow_runs_progress_shape;

alter table public.workflow_runs
  add constraint workflow_runs_progress_shape check (
    progress is null
    or (
      jsonb_typeof(progress) = 'object'
      and coalesce(jsonb_typeof(progress -> 'seq') = 'number', false)
      and coalesce(jsonb_typeof(progress -> 'stages') = 'array', false)
      and pg_column_size(progress) <= 16384
    )
  );

commit;
