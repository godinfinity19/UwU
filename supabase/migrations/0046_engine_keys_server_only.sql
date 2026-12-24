-- ============================================================================
-- 0046: an engine's sealed key answers the server alone (ADR-204, SEC-59).
--
-- Run this only once the deploy that reads connections through the server is live (its commit is in OWNER_TASKS,
-- `/api/health` says which one runs). An older build reads this table as the signed-in person: run early, the engines
-- vanish from every page and no workflow starts until the Undo is run. Going back to an older build needs the Undo
-- first, too.
--
-- 0016 let every member of an organization read `engine_connections`, and 0018 took only the writes away. So anyone
-- signed in, a viewer included, could ask PostgREST for the engine's sealed key, its sealed webhook secret and its
-- address. The key is AES-256-GCM and opens only with the server's own key, which is why ADR-068 left it; but it is a
-- copy of a customer's secret handed to people who may never use it, and it would open the day the server's key leaks.
-- The product's server reads the table itself now, for the organization it has just proven the person belongs to, so no
-- client needs the grant. The publishing accounts (0020) and the vault (0005) were born this way.
--
-- One grant and one policy go; no row and no column changes. It stands on none of 0033 to 0045.
-- Undo:
--   grant select on public.engine_connections to authenticated;
--   create policy engine_connections_read on public.engine_connections for select using (public.is_org_member(org_id));
-- ============================================================================

begin;

drop policy if exists engine_connections_read on public.engine_connections;

revoke all on table public.engine_connections from anon, authenticated;

-- Said again, so the file reads whole: the server keeps what 0016 gave it.
grant select, insert, update, delete on public.engine_connections to service_role;

commit;
