-- 0027 — Vimeo joins the publishing tables (ADR-136)
--
-- The owner's word of 2026-11-25 ("build Vimeo"):
--   · publishing_accounts.platform  takes 'vimeo'. Vimeo's token has no end and no refresh token (it lasts while it is
--                                   used), so a Vimeo row keeps `token_expires_at`, `refresh_ciphertext` and
--                                   `refresh_expires_at` null. A video's id is digits, within the id shape 0024 set,
--                                   and its description, up to 5,000 characters, within 0024's caption length; nothing
--                                   else is added.
-- No grant changes: the table stays the server's only (0020).

begin;

alter table public.publishing_accounts drop constraint if exists publishing_accounts_platform_check;
alter table public.publishing_accounts add constraint publishing_accounts_platform_check
  check (platform in ('facebook', 'instagram', 'youtube', 'tiktok', 'snapchat', 'x', 'pinterest', 'vimeo'));

commit;
