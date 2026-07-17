-- 0007: make pipeline dedup atomic + self-healing.
-- The workflow's dedup was check-then-insert (racy) and marked sources done
-- BEFORE clips existed (a crashed run locked the video out forever).
-- 1) A unique key makes the claim atomic (upsert merge-duplicates).
-- 2) The workflow now inserts status='processing' and PATCHes to 'done' only
--    after >=1 draft clip row is saved.

create unique index if not exists source_videos_org_platform_video_uidx
  on public.source_videos (org_id, platform_video_id);
