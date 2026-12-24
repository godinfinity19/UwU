-- ============================================================================
-- 0032: where the automation watch stopped reading, so every turned-on automation is served (W-216).
--
-- The Worker's minute reads at most 200 turned-on automations. It read the first 200 in no order, so the 201st could
-- wait forever. Now it reads them in id order after the last one it served, and starts over after the last; this
-- one row keeps that id between minutes, since a Worker's isolates share no memory.
--
-- A table of its own, not a column on `automations`: every write there moves `updated_at`, which is the automation's
-- version for its timeline (`last_slot_at`), and a minute's bookkeeping must not race a person's change.
--
-- Expand only: nothing reads it until the code that does is deployed, and code that finds no row starts from the first.
-- Undo: drop table public.automation_watch;
-- ============================================================================

begin;

create table if not exists public.automation_watch (
  id         smallint primary key default 1,
  last_id    uuid not null,
  moved_at   timestamptz not null default now(),
  constraint automation_watch_one_row check (id = 1)
);

comment on table public.automation_watch is
  'One row: the id of the last turned-on automation the minute served; the next minute reads after it.';

alter table public.automation_watch enable row level security;
revoke all on public.automation_watch from anon, authenticated;
grant select, insert, update, delete on public.automation_watch to service_role;

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY (Supabase → SQL Editor):
--
--    select grantee, string_agg(privilege_type, ', ' order by privilege_type)
--      from information_schema.role_table_grants
--     where table_schema = 'public' and table_name = 'automation_watch' group by 1;
--    -- expect: service_role with DELETE, INSERT, SELECT, UPDATE, and nothing for anon or authenticated
-- ════════════════════════════════════════════════════════════════════════════
