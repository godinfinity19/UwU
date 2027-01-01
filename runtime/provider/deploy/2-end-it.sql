-- The end of the server: the wish turns to "ended". Rust Ops then has the gateway cancel the server's contract, or buys
-- nothing when it was not ordered yet.
--
-- The provider ends the contract on the last day that is paid for, and gives nothing back. Nobody can take the
-- cancellation back from here; in the provider's panel it can be, until that day.
--
--   psql -X -v ON_ERROR_STOP=1 -v server=<the id 1-first-order.sql said> -f 2-end-it.sql
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';

select coalesce(
  (select public.ops_desire(d.server_id, d.org_id, a.generation, 'ended')
     from public.ops_desires d join public.ops_allocations a using (server_id)
    where d.server_id = :'server'), 'nothing was wished for under this id') as word \gset

select :'word' = 'written' as is_written \gset
\if :is_written
  commit;
  \echo The end is written. If the server was ordered, a mail says within minutes which day the provider ends it on.
\else
  do $$ begin raise exception 'the end was not written, and nothing was changed'; end $$;
\endif
