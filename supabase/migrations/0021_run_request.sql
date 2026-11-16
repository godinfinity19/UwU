-- ════════════════════════════════════════════════════════════════════════════
--  0021 — what a run was asked to do (ADR-114 #10)
--
--  A run started from a workflow's own page keeps its request: which video (its
--  public id, and its title and channel as the platform's public listing gives
--  them), the choices made in the setup window, and the publishing accounts the
--  clips are meant for. The pages name a video by its title and tick those
--  accounts when a clip is published. Nothing of the video's content is kept.
--
--  Nothing new is granted: `workflow_runs` is read by the members of its
--  organisation and written by the service role only (0018), and a new column
--  inherits both.
--
--  The check is the last line of defence, not the validator: the action that
--  starts a run builds the request from checked values
--  (app/src/lib/templates/content-repost/request.ts). Each test is wrapped in
--  coalesce: a member that is missing makes the comparison NULL, and a CHECK
--  lets a NULL through as if it were true.
--
--  Undo: alter table public.workflow_runs drop column request;
-- ════════════════════════════════════════════════════════════════════════════

begin;

alter table public.workflow_runs
  add column if not exists request jsonb;

alter table public.workflow_runs
  drop constraint if exists workflow_runs_request_shape;

alter table public.workflow_runs
  add constraint workflow_runs_request_shape check (
    request is null
    or (
      jsonb_typeof(request) = 'object'
      and coalesce(jsonb_typeof(request -> 'v') = 'number', false)
      and pg_column_size(request) <= 4096
    )
  );

comment on column public.workflow_runs.request is
  'What the run was asked to do: its source video by public id, title and channel, the choices made, and the publishing accounts meant for its clips. Null for a run that was not started from a workflow''s page.';

commit;
