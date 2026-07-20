-- 0008 — Snapchat as a first-class platform.
--
-- Three tables carry an inline (auto-named) CHECK on `platform`
-- (`<table>_platform_check`). Extend each value set with 'snapchat' so Snapchat
-- posts, accounts, and idea rows are accepted. Drop-then-add is idempotent
-- (IF EXISTS on the drop) so re-running the migration is safe.

alter table public.idea_platforms drop constraint if exists idea_platforms_platform_check;
alter table public.idea_platforms
  add constraint idea_platforms_platform_check
  check (platform in ('youtube', 'tiktok', 'facebook', 'snapchat'));

alter table public.platform_accounts drop constraint if exists platform_accounts_platform_check;
alter table public.platform_accounts
  add constraint platform_accounts_platform_check
  check (platform in ('youtube', 'tiktok', 'facebook', 'snapchat'));

alter table public.posts drop constraint if exists posts_platform_check;
alter table public.posts
  add constraint posts_platform_check
  check (platform in ('youtube', 'tiktok', 'facebook', 'snapchat'));
