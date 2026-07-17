-- ============================================================================
-- Dashboard Pipeline support for clips: previewable storage + a 'rejected' state.
-- Clips are produced on the media server; to preview them in the browser we copy
-- them into Supabase Storage and keep the object keys here (signed URLs at read).
-- ============================================================================

alter table public.clips
  add column if not exists storage_path       text, -- Supabase Storage object key (the 9:16 mp4)
  add column if not exists thumb_storage_path text; -- Storage object key for the thumbnail

-- Extend the lifecycle with an explicit owner rejection (kept for audit/undo).
alter table public.clips drop constraint if exists clips_status_check;
alter table public.clips
  add constraint clips_status_check
  check (status in ('draft', 'approved', 'scheduled', 'published', 'failed', 'rejected'));

-- Private bucket for clip media (served to the dashboard via short-lived signed URLs).
insert into storage.buckets (id, name, public)
values ('clips', 'clips', false)
on conflict (id) do nothing;
