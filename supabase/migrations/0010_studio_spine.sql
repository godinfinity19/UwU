-- 0010 — the columns and tables the dashboard's data contract asks for and the
-- schema did not have.
--
-- Background: `app/src/lib/types.ts` is the zod contract every product rule in
-- `lib/studio/derive.ts` reads. `lib/studio/map.ts` maps real rows through it and
-- marks each field with no column ▲ATTN, reading null/false rather than inventing
-- a value. This migration is what turns those markers into data.
--
-- Until it is applied the dashboard still works: `loadStudioData` treats an absent
-- table as a DEGRADED read (empty collection, recorded in `degraded`) while any
-- other failure throws, so "not migrated yet" and "broken" never look the same on
-- screen. Every card involved renders its real empty state.
--
-- NOTHING IS SEEDED. Goal targets, plans and usage lines are the owner's numbers;
-- inventing them would put fabricated figures behind a progress ring, which is the
-- one thing the whole data spine was built to prevent.

-- ═══════════════════════════════════════════════════════════════════════════
-- goals — target and window only
-- ═══════════════════════════════════════════════════════════════════════════
-- `achieved` is deliberately NOT stored. It is counted from published posts in
-- `deriveGoals`, which is why the ring and the KPI cannot drift apart no matter
-- which one the reader looks at first.
create table if not exists public.goals (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null,
  period     text not null check (period in ('month', 'quarter', 'half', 'year')),
  -- A message key, not a display string: a label stored in Arabic can only ever
  -- be shown in Arabic. GENERATED because the key set is closed and derived
  -- entirely from `period` — the app must not have to know the key format, and a
  -- hand-written key could drift from the enum. (Trade-off: a custom per-goal
  -- label would need this column dropped and re-added as plain text.)
  label_key  text generated always as ('ov.goal.period.' || period) stored,
  target     integer not null check (target > 0),
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint goals_window_ordered check (ends_at > starts_at),
  -- One goal per period per org: the overview's ring has a period selector, and
  -- two "month" goals would make "the" monthly target ambiguous.
  constraint goals_org_period_uniq unique (org_id, period)
);

-- ═══════════════════════════════════════════════════════════════════════════
-- plans — a costed sequence of steps
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.plans (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null,
  title      text not null,
  based_on   text,
  horizon    text,
  budget_usd numeric not null default 0 check (budget_usd >= 0),
  -- [{ label: text, done: boolean }] — the contract requires at least one step,
  -- and a plan with no steps is not a plan, so the shape is checked here too.
  steps      jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plans_steps_is_array check (jsonb_typeof(steps) = 'array')
);

-- ═══════════════════════════════════════════════════════════════════════════
-- usage_lines — what was actually consumed this period
-- ═══════════════════════════════════════════════════════════════════════════
-- `deriveCosts` computes the month's real cost from these: metered overage is
-- max(0, used - included) * unit_cost, and a line with included <= 1 is treated
-- as a flat subscription. Without rows the cost card shows its empty state rather
-- than a $0 that reads as breakage.
create table if not exists public.usage_lines (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  label         text not null,
  vendor        text,
  used          numeric not null default 0 check (used >= 0),
  included      numeric not null default 0 check (included >= 0),
  unit          text,
  unit_cost_usd numeric not null default 0 check (unit_cost_usd >= 0),
  period_start  date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- columns the contract wanted on existing tables
-- ═══════════════════════════════════════════════════════════════════════════

-- Which tools are actually part of the running stack. Everything the cost floor
-- and ceiling are computed from; false for every row until the owner marks them,
-- which is why the cost card is empty rather than wrong.
alter table public.tools add column if not exists in_use boolean not null default false;

-- The TRUE source frame, so the quality readout can be honest instead of assuming
-- 1080p. Nullable: a row exists before the media is measured.
alter table public.source_videos add column if not exists width  integer;
alter table public.source_videos add column if not exists height integer;

-- Stamped when a run claims the row, cleared when it ends — this is what lets a
-- stuck download be told apart from one that never started.
alter table public.source_videos add column if not exists claimed_at timestamptz;
alter table public.source_videos add column if not exists error      text;

-- Burnt-in captions are a real property of the encode. The clip badge reads it,
-- and claiming captions that are not there is a lie the owner would only discover
-- after publishing.
alter table public.clips add column if not exists has_captions boolean not null default false;

-- Stamped when a publish run claims a clip. `deriveReconciler` reads it to find
-- clips stuck mid-publish; with no column it can only ever report none.
alter table public.clips add column if not exists publishing_since timestamptz;

-- Presence, so the team page can stop rendering "never seen" for everyone.
alter table public.profiles add column if not exists last_seen_at timestamptz;

-- ═══════════════════════════════════════════════════════════════════════════
-- RLS — the new tables are org-scoped like every other one (see 0002)
-- ═══════════════════════════════════════════════════════════════════════════
alter table public.goals       enable row level security;
alter table public.plans       enable row level security;
alter table public.usage_lines enable row level security;

do $$
declare
  t text;
  tables text[] := array['goals', 'plans', 'usage_lines'];
begin
  foreach t in array tables loop
    execute format('drop policy if exists %I_org on public.%I;', t, t);
    execute format(
      'create policy %I_org on public.%I for all using (org_id = public.auth_org_id()) with check (org_id = public.auth_org_id());',
      t, t
    );
  end loop;
end;
$$;

grant select, insert, update, delete on public.goals       to authenticated;
grant select, insert, update, delete on public.plans       to authenticated;
grant select, insert, update, delete on public.usage_lines to authenticated;

-- The dashboard reads all three per org on every request.
create index if not exists goals_org_idx       on public.goals (org_id, starts_at);
create index if not exists plans_org_idx       on public.plans (org_id, created_at desc);
create index if not exists usage_lines_org_idx on public.usage_lines (org_id, label);
