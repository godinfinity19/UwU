-- 0023 — what a publication was asked, when it goes out, and the A/B test it runs (ADR-117)
--
-- The publish window sends each platform's own fields (the owner's order of 2026-11-17). A publication keeps:
--   · options        what was asked, per platform (a title, hashtags, an audience, a cover's frame...), never a
--                    token or an image: a cover goes straight to Meta with the request;
--   · scheduled_for  when it is to go out: Meta holds a scheduled Facebook Reel itself, the control plane holds
--                    an Instagram one and publishes it at the time (Instagram's API schedules nothing);
--   · ab_test_id     the Facebook A/B test the Reel runs in, until Meta declares the version that won.
-- Three states join: `scheduled` (waiting for its time), `testing` (an A/B test running), `cancelled` (a
-- schedule called off before its time). The table stays the server's only (0020): no grant changes here.

begin;

alter table public.publications
  add column if not exists options       jsonb not null default '{}'::jsonb,
  add column if not exists scheduled_for timestamptz,
  add column if not exists ab_test_id    text;

alter table public.publications drop constraint if exists publications_status_check;
alter table public.publications add constraint publications_status_check
  check (status in ('scheduled', 'uploading', 'processing', 'testing', 'published', 'draft', 'failed', 'cancelled'));

-- an object, and small: what was asked, never a file. Each test sits in coalesce(..., false): a CHECK passes on
-- NULL, and a test on a missing member is NULL (ISSUES CL-113)
alter table public.publications drop constraint if exists publications_options_shape;
alter table public.publications add constraint publications_options_shape
  check (coalesce(jsonb_typeof(options) = 'object', false) and coalesce(pg_column_size(options) <= 16384, false));

-- a publication waiting for its time says what the time is
alter table public.publications drop constraint if exists publications_scheduled_when;
alter table public.publications add constraint publications_scheduled_when
  check (coalesce(status <> 'scheduled' or scheduled_for is not null, false));

alter table public.publications drop constraint if exists publications_ab_test_shape;
alter table public.publications add constraint publications_ab_test_shape
  check (ab_test_id is null or ab_test_id ~ '^[0-9]{1,30}$');

-- the minute's planner reads what is due and what is still moving, across organisations
create index if not exists idx_publications_due on public.publications (scheduled_for) where status = 'scheduled';
create index if not exists idx_publications_moving on public.publications (updated_at) where status in ('processing', 'testing');

comment on column public.publications.options is
  'What the publish window asked, per platform (ADR-117): never a token or an image.';
comment on column public.publications.scheduled_for is
  'When the publication goes out: Meta holds a scheduled Facebook Reel, the control plane an Instagram one.';
comment on column public.publications.ab_test_id is
  'The Facebook A/B test the Reel runs in, until Meta declares the version that won.';

commit;
