-- 0024 — YouTube and TikTok join the publishing tables (ADR-118)
--
-- The owner's order of 2026-11-18: the platforms after Facebook and Instagram, YouTube and TikTok first.
--   · publishing_accounts.platform  takes 'youtube' and 'tiktok';
--   · refresh_ciphertext            the refresh token, sealed as the access token is (AES-256-GCM, server-side):
--                                   Google's access token lives an hour and TikTok's two, so each is renewed
--                                   from it; TikTok hands back a new refresh token with every renewal;
--   · refresh_expires_at            when the refresh token itself ends: TikTok's 180 days, null for Google's,
--                                   which has no fixed end;
--   · publications ids              a TikTok publish id holds `~` and `.` (v_pub_file~v2-1.…);
--   · publications caption          a YouTube description is up to 5000 bytes, longer than Instagram's 2200.
-- Nothing else loosens, and no grant changes: both tables stay the server's only (0020).

begin;

alter table public.publishing_accounts drop constraint if exists publishing_accounts_platform_check;
alter table public.publishing_accounts add constraint publishing_accounts_platform_check
  check (platform in ('facebook', 'instagram', 'youtube', 'tiktok'));

alter table public.publishing_accounts
  add column if not exists refresh_ciphertext text,
  add column if not exists refresh_expires_at timestamptz;

-- a refresh token's end is never kept without the refresh token it ends
alter table public.publishing_accounts drop constraint if exists publishing_accounts_refresh_pair;
alter table public.publishing_accounts add constraint publishing_accounts_refresh_pair
  check (refresh_expires_at is null or refresh_ciphertext is not null);

alter table public.publications drop constraint if exists publications_ids_shape;
alter table public.publications add constraint publications_ids_shape check (
  (external_id is null or external_id ~ '^[A-Za-z0-9_.~-]{1,128}$')
  and (container_id is null or container_id ~ '^[A-Za-z0-9_.~-]{1,128}$')
);

alter table public.publications drop constraint if exists publications_caption_len;
alter table public.publications add constraint publications_caption_len check (char_length(caption) <= 5000);

comment on column public.publishing_accounts.refresh_ciphertext is
  'The refresh token, sealed like the access token (ADR-118): Google and TikTok renew a short access token from it.';
comment on column public.publishing_accounts.refresh_expires_at is
  'When the refresh token ends: TikTok''s 180 days; null for Google''s, which has no fixed end.';

commit;
