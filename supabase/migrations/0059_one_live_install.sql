-- ============================================================================
-- 0059: one live install of a template on one connection for one organization.
--
-- "Set up" looks for the connection's install and makes one when it finds none. Two presses could both find none, and
-- both made one: nothing in the table said otherwise. A unique index now does, over every row that is not `removed`.
-- The press whose insert is refused reads the row that is there (`clips-actions.ts`).
--
-- A database that already holds two live installs of one template on one connection is not changed: the migration
-- stops with nothing applied and names each such pair, with its organization, connection, template and install ids.
-- It does not choose between them: runs and automations hang from each. Keep the oldest, the first id it names, and
-- for each other one first move what hangs from it, then mark it `removed`; a removed install is read by nobody, and
-- deleting it instead would delete its automations with it. An install holds one automation per format: where the
-- kept one already has that format, the other's is switched off where it is.
--   begin;
--   update public.workflow_runs set install_id = '<kept>' where install_id = '<twin>';
--   update public.automation_jobs set install_id = '<kept>' where install_id = '<twin>';
--   update public.automations set enabled = false where install_id = '<twin>' and format in (select format from public.automations where install_id = '<kept>');
--   update public.automations set install_id = '<kept>' where install_id = '<twin>' and format not in (select format from public.automations where install_id = '<kept>');
--   update public.workflow_installs set status = 'removed' where id = '<twin>';
--   commit;
-- Then run it again.
--
-- No row changes. A build from before it works with it: its second insert is refused and it says the save failed. The
-- table is held against writes while the index is made; a lock that is not free within five seconds ends it with
-- nothing applied: it may simply run again. `supabase/checks/after-0059.sql` reads it back.
-- Undo:
--   begin;
--   set local lock_timeout = '5s';
--   drop index public.workflow_installs_once;
--   commit;
-- ============================================================================

begin;

set local lock_timeout = '5s';

-- held from here, so the rows looked at are the rows the index is made of
lock table public.workflow_installs in share mode;

do $$
declare
  twins text;
begin
  select string_agg(format('organization %s, connection %s, template %s: installs %s', org_id, connection_id, template_id, ids), '; ')
    into twins
    from (
      select org_id, connection_id, template_id, string_agg(id::text, ', ' order by installed_at, id) as ids
        from public.workflow_installs
       where status <> 'removed'
       group by org_id, connection_id, template_id
      having count(*) > 1
    ) as held;
  if twins is not null then
    raise exception '0059 applied nothing: more than one live install (%). Mark all but one `removed` in each, then run it again.', twins;
  end if;
end $$;

create unique index if not exists workflow_installs_once
  on public.workflow_installs (org_id, connection_id, template_id)
  where status <> 'removed';

commit;
