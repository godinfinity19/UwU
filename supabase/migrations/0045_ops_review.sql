-- ============================================================================
-- 0045: a person's word ends the review of a drain that left something unknown (ADR-201, W-265).
--
-- A server drained with an effect nobody knows waits at `needs_review_draining` (0042). What is unknown there is at a
-- platform, a post it may or may not have taken, so a person looks at the account. Until now they then let go of the
-- post's lease and moved the server on by hand, two commands typed in the SQL Editor with ids nobody can read. Here:
--   · `ops_review` is that word, in one call: it lets go of the posts looked at, by their tickets, and reports
--     `reviewed` at the revision the person read, with who said so. The product's server alone calls it;
--   · Rust Ops drains the server again on that report, and on nothing else: `ops_move` answers `unreported` without
--     it, and the row's trigger holds a hand to the same. The drain then asks the engine again and counts again, so a
--     post the person did not name, or an engine still silent, sends the server back to a person.
-- The three other reviews are of Rust Ops' own steps, which the product knows nothing of: none stands on its word.
--
-- Expand only: one column, a word more in two checks, one body replaced, one function.
-- Undo, once no row is `reviewed`:
--   drop function public.ops_review(uuid, uuid, bigint, uuid, uuid[]);
--   `ops_authority_unreported` back to 0042's body, and `ops_reports_fact_check` and `ops_reports_shape` to 0042's;
--   alter table public.ops_reports drop column reviewed_by;
-- ============================================================================

begin;

do $$
begin
  if to_regclass('public.ops_starts') is null then
    raise exception '0045 runs after 0043: the starts a person lets go of are not kept yet'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── the word, and who said it ────────────────────────────────────────────────────

-- The person's id at Supabase Auth, kept as it was said: no key to `auth.users`, whose delete would rewrite a record.
alter table public.ops_reports add column if not exists reviewed_by uuid;

comment on column public.ops_reports.reviewed_by is
  'Of a review: the platform administrator who looked at what a drain left unknown. Null for the product''s own facts.';

alter table public.ops_reports drop constraint if exists ops_reports_fact_check;
alter table public.ops_reports add constraint ops_reports_fact_check
  check (fact in ('intake_frozen', 'drained', 'reviewed'));

-- A member a check compares with nothing is NULL, which a CHECK passes (CL-113): each is named outright.
alter table public.ops_reports drop constraint if exists ops_reports_shape;
alter table public.ops_reports add constraint ops_reports_shape check (
  (fact = 'intake_frozen' and unknown_effects is null and export is null and reviewed_by is null)
  or (fact = 'drained' and unknown_effects is not null and unknown_effects >= 0
      and export is not null and export in ('verified', 'waived', 'missing') and reviewed_by is null)
  or (fact = 'reviewed' and unknown_effects is null and export is null and reviewed_by is not null)
);

comment on table public.ops_reports is
  'What the product reports of its part of a server''s handover, one report per revision of the server''s authority: '
  'its intake frozen, its drain with the effects left unknown and the export, or a person''s word that those were '
  'looked at. Written only through ops_report and ops_review.';

-- ── the move that stands on it ───────────────────────────────────────────────────

-- 0042's answer, with the review of a drain: why the journal holds a server back from moving from `p_from` to `p_to`
-- at `p_revision`, or null when it does not. One answer for the door and the row's trigger.
create or replace function public.ops_authority_unreported(p_server uuid, p_revision bigint, p_from text, p_to text)
returns text
language sql
stable
set search_path = ''
as $$
  select 'unreported'::text
   where case
           when p_from = 'handover_requested' and p_to = 'draining' then not exists (
             select 1 from public.ops_reports r
              where r.server_id = p_server and r.revision = p_revision and r.fact = 'intake_frozen')
           when p_from = 'draining' and p_to = 'sealed' then not exists (
             select 1 from public.ops_reports r
              where r.server_id = p_server and r.revision = p_revision and r.fact = 'drained'
                and r.unknown_effects = 0 and r.export in ('verified', 'waived'))
           when p_from = 'draining' and p_to = 'needs_review_draining' then not exists (
             select 1 from public.ops_reports r
              where r.server_id = p_server and r.revision = p_revision and r.fact = 'drained'
                and r.unknown_effects > 0)
           when p_from = 'needs_review_draining' and p_to = 'draining' then not exists (
             select 1 from public.ops_reports r
              where r.server_id = p_server and r.revision = p_revision and r.fact = 'reviewed')
           else false
         end;
$$;

-- ── the person's door ────────────────────────────────────────────────────────────

-- End the review of a drain at the revision the person read, letting go of the posts they looked at. It answers
-- `written`, `stale` (the server moved since, and nothing was let go) or `unadopted`; a stage that waits for no such
-- word, a word with nobody's name or a list out of bounds is a mistaken caller's, refused. Said twice it is one word,
-- the first person's. Only posts are let go of: what a run or a change did is on the server, whose engine the next
-- drain asks.
create or replace function public.ops_review(p_server uuid, p_org uuid, p_seen bigint, p_by uuid, p_starts uuid[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage     text;
  v_revision  bigint;
begin
  if p_by is null or p_starts is null or cardinality(p_starts) > 500 then
    raise exception 'a review names who looked and at most 500 posts looked at'
      using errcode = 'invalid_parameter_value';
  end if;
  -- The allocation row first, as every door of the journal: a move in flight is waited for, then read as stale.
  select a.stage, a.revision into v_stage, v_revision
    from public.ops_allocations a
   where a.server_id = p_server and a.org_id = p_org
     for no key update;
  if not found then
    return 'unadopted';
  end if;
  if p_seen is distinct from v_revision then
    return 'stale';
  end if;
  if v_stage <> 'needs_review_draining' then
    raise exception 'server %: no drain waits for a person at %', p_server, v_stage
      using errcode = 'invalid_parameter_value';
  end if;
  delete from public.ops_starts s
   where s.server_id = p_server and s.org_id = p_org and s.kind = 'publication' and s.id = any(p_starts);
  insert into public.ops_reports (server_id, org_id, revision, fact, reviewed_by)
  values (p_server, p_org, v_revision, 'reviewed', p_by)
  on conflict (server_id, revision) do nothing;
  return 'written';
end
$$;

-- `create or replace` keeps the grants of 0042; they are said again so this file reads whole.
revoke execute on function
  public.ops_authority_unreported(uuid, bigint, text, text),
  public.ops_review(uuid, uuid, bigint, uuid, uuid[])
from public, anon, authenticated, service_role, uwu_ops;

grant execute on function public.ops_review(uuid, uuid, bigint, uuid, uuid[]) to service_role;

commit;
