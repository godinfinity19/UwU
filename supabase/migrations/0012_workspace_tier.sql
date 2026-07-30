-- 0012 — the workspace's subscription tier.
--
-- ⚠️ READ THIS BEFORE BUILDING ON IT.
--
-- Until now this product had NO notion of a tier anywhere: no table, no column,
-- no billing provider, no feature gate. The closest thing was
-- `content_profile.current_plan`, which is free text describing the owner's
-- *publishing workflow* — the live value is «نشر يدوي متقطّع — الهدف أتمتة النشر
-- بالكامل», which is a sentence about how they post, not a package they bought.
-- Reading a tier badge off that column would have been a label with nothing
-- behind it.
--
-- So the tier becomes real state here, and this is the honest scope of it:
--
--   · It is DISPLAY state. Nothing is gated by it yet — no limit changes, no
--     feature is switched off, no payment is taken. The badge shows what this
--     column says and that is the whole contract.
--   · `free` is the default, so an existing workspace shows the free tier until
--     someone deliberately changes it. Defaulting to a paid tier would tell every
--     owner they are on a plan they never bought.
--   · When billing does arrive, this column is where it writes. The enum is the
--     seam; the badge already reads it.

alter table public.settings
  add column if not exists tier text not null default 'free';

-- Dropped and recreated so re-running the migration cannot fail on an existing
-- constraint, and so adding a tier later is a one-line edit here.
alter table public.settings drop constraint if exists settings_tier_check;
alter table public.settings
  add constraint settings_tier_check check (tier in ('free', 'creator', 'business'));

comment on column public.settings.tier is
  'Workspace subscription tier: free | creator | business. DISPLAY ONLY as of 0012 — nothing is gated by it. When billing lands, it writes here.';
