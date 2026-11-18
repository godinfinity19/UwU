-- 0025 — Snapchat, X and Pinterest join the publishing tables (ADR-119)
--
-- The owner's order of 2026-11-18: after YouTube and TikTok, Snapchat, X and Pinterest.
--   · publishing_accounts.platform  takes 'snapchat', 'x' and 'pinterest'. Each signs in through its own OAuth, so its
--                                   tokens use 0024's columns (`refresh_ciphertext`, `refresh_expires_at`); nothing
--                                   else is added.
-- No grant changes: the table stays the server's only (0020).

begin;

alter table public.publishing_accounts drop constraint if exists publishing_accounts_platform_check;
alter table public.publishing_accounts add constraint publishing_accounts_platform_check
  check (platform in ('facebook', 'instagram', 'youtube', 'tiktok', 'snapchat', 'x', 'pinterest'));

commit;
