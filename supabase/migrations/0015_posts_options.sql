-- 0015 — platform-specific publish choices travel with the scheduling intent (PRD-1).
--
-- A scheduled TikTok post has to be published with exactly the audience,
-- interaction and disclosure choices the creator made in the publish sheet —
-- TikTok's App Review checks that the controls it requires are actually
-- applied, not merely displayed. Until now the sheet collected them and the
-- server dropped them: an immediate publish never received them, and a
-- scheduled one had nowhere to keep them.
--
-- jsonb rather than six columns: the shape is TikTok's (`post_info`), it is
-- parsed with a zod schema on the way out (`lib/publishing/tiktok-options.ts`),
-- and the next platform with its own choices adds a key, not a migration.

alter table public.posts
  add column if not exists options jsonb not null default '{}'::jsonb;

comment on column public.posts.options is
  'Platform-specific publish choices kept with the intent. { tiktok?: post_info }. Parsed, never trusted.';
