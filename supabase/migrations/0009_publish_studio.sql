-- 0009 — Publishing Studio: Instagram as a platform + per-platform post metadata + scheduling index.

-- Instagram becomes a first-class publishable platform (publish path added in the
-- studio work). Extend the three platform CHECK constraints.
alter table public.idea_platforms drop constraint if exists idea_platforms_platform_check;
alter table public.idea_platforms
  add constraint idea_platforms_platform_check
  check (platform in ('youtube', 'tiktok', 'facebook', 'snapchat', 'instagram'));

alter table public.platform_accounts drop constraint if exists platform_accounts_platform_check;
alter table public.platform_accounts
  add constraint platform_accounts_platform_check
  check (platform in ('youtube', 'tiktok', 'facebook', 'snapchat', 'instagram'));

alter table public.posts drop constraint if exists posts_platform_check;
alter table public.posts
  add constraint posts_platform_check
  check (platform in ('youtube', 'tiktok', 'facebook', 'snapchat', 'instagram'));

-- Per-platform publish metadata: the owner edits the title + hashtags per platform
-- in the publish modal; `clips.caption`/`clips.hashtags` stay the shared default.
alter table public.posts add column if not exists title text;
alter table public.posts add column if not exists hashtags jsonb not null default '[]'::jsonb;

-- The dashboard-side scheduler polls due posts by (status, scheduled_at).
create index if not exists posts_status_scheduled_at_idx
  on public.posts (status, scheduled_at);
