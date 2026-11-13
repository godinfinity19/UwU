-- ════════════════════════════════════════════════════════════════════════════
--  0019 — a run's progress (ADR-098)
--
--  A workflow we install reports the stages of its run inside the signed run
--  event (docs/api.md). The control plane keeps the newest report on the run:
--  the stages, when the report arrived, and the highest share it has shown.
--
--  Nothing new is granted: `workflow_runs` is read by the members of its
--  organisation and written by the service role only (0018), and a new column
--  inherits both.
--
--  The check is the last line of defence, not the validator: the ingest
--  refuses a malformed report before it is stored (app/src/lib/progress/schema.ts).
--
--  Undo: alter table public.workflow_runs drop column progress;
-- ════════════════════════════════════════════════════════════════════════════

begin;

alter table public.workflow_runs
  add column if not exists progress jsonb;

alter table public.workflow_runs
  drop constraint if exists workflow_runs_progress_shape;

alter table public.workflow_runs
  add constraint workflow_runs_progress_shape check (
    progress is null
    or (
      jsonb_typeof(progress) = 'object'
      and jsonb_typeof(progress -> 'seq') = 'number'
      and jsonb_typeof(progress -> 'stages') = 'array'
      and pg_column_size(progress) <= 16384
    )
  );

comment on column public.workflow_runs.progress is
  'The newest progress report of the run: its stages, when it arrived and the highest share reached. Null for a run that reports none.';

commit;
