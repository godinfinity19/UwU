-- The first paid server: one wish, written once, on the owner's press.
--
-- Nothing in the product writes a wish yet, so the tables' owner writes this one by hand. The wish alone buys nothing:
-- Rust Ops reads it, and the gateway orders it only inside both limits. Every line below is one transaction, and any
-- check that fails leaves the database as it was.
--
--   psql -X -v ON_ERROR_STOP=1 -v org=<organization> -v product=<V153 or V154> -v cents=<a month with VAT, in cents> \
--        -v payment=<the card the owner pressed> -f 1-first-order.sql
--
-- V153 is Cloud VPS 4 and V154 is Cloud VPS 6. The product and its cents are the ones in the gateway's limits.json, equal
-- to the cent: a wish at any other price is turned down there and waits. README.md, "The first server", says what comes
-- before this and after it.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';

-- Two hands at once: the second waits here, and then sees the first one's wish.
lock table public.ops_desires in share row exclusive mode;

-- What the checks below compare with, held for this transaction alone.
create temporary table press on commit drop as
  select :'org'::uuid as org_id, :'product'::text as product, :'cents'::integer as cents, :'payment'::text as payment;

do $$
declare
  v_press record;
  v_limits record;
begin
  select * into strict v_press from pg_temp.press;

  -- The limits are the trial's own: one server, and a month of it fits inside them.
  select * into v_limits from public.ops_limits;
  if not found then
    raise exception 'no limits are written: nothing may be ordered';
  end if;
  if v_limits.servers <> 1 or v_limits.wipes_a_day <> 0 or v_press.cents > v_limits.monthly_cents then
    raise exception 'these are not the limits of the trial: % server(s), % cents, % wipe(s) a day',
      v_limits.servers, v_limits.monthly_cents, v_limits.wipes_a_day;
  end if;

  if v_press.product not in ('V153', 'V154') then
    raise exception 'not one of the two products the first server may be: %', v_press.product;
  end if;
  if not exists (select 1 from public.organizations o where o.id = v_press.org_id) then
    raise exception 'no such organization';
  end if;

  -- A second wish would wait behind the limit and be bought by itself on the day there is room.
  if exists (select 1 from public.ops_desires d where d.desired = 'running') then
    raise exception 'a server is wished for already: look at that one first';
  end if;
  if exists (select 1 from public.ops_dispatches d where d.kind = 'create' and d.answer is distinct from 'refused') then
    raise exception 'a server was ordered before: this is for the first one alone';
  end if;
end
$$;

-- The server's own row, then its place in the journal, then the wish with its terms, all under one id.
with made as (
  insert into public.managed_servers (org_id, provider, region, plan)
  select org_id, 'contabo', 'EU', product from pg_temp.press
  returning id
)
select id as server from made \gset

select public.ops_adopt(:'server') as generation \gset

select public.ops_desire(
  :'server', p.org_id, :generation, 'running',
  p_provider => 'contabo', p_product => p.product, p_region => 'EU', p_monthly_cents => p.cents, p_payment => p.payment
) as word from pg_temp.press p \gset

select :'word' = 'written' as is_written \gset
\if :is_written
  commit;
  \echo The wish is written. The server will stand at the provider as uwu-prod-:server
\else
  do $$ begin raise exception 'the wish was not written, and nothing was changed'; end $$;
\endif
