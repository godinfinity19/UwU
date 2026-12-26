import { describe, expect, it } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import type { AccountFacts } from '@/lib/publishing/account-facts';

import { factOf, inRequests, readable, readsFrom, type AccountRead } from './account-reads';
import type { DraftAccount } from '@/lib/publishing/draft';

/**
 * What the window makes of its one read (ADR-155): which accounts it asks about, how one answer becomes each
 * account's own read, and how a panel takes its platform's part of it.
 */

const account = (id: string, platform: DraftAccount['platform'], blocked: DraftAccount['blocked'] = null): DraftAccount => ({ id, platform, name: id, blocked });

const BOARDS = [{ id: '549755885175', name: 'New in' }];
const PIN_FACTS: AccountFacts = { platform: 'pinterest', boards: BOARDS };
const VIMEO_FACTS: AccountFacts = { platform: 'vimeo', views: ['anybody', 'nobody'] };

describe('readable', () => {
  it('asks about the accounts of a platform that has something to read, in the window’s own order', () => {
    const accounts = [account('page', 'facebook'), account('pins', 'pinterest'), account('snaps', 'snapchat'), account('creator', 'tiktok'), account('channel', 'youtube'), account('studio', 'vimeo')];
    expect(readable(accounts)).toEqual(['pins', 'creator', 'channel', 'studio']);
  });

  it('asks about no account the window already cannot offer', () => {
    expect(readable([account('pins', 'pinterest', 'pub.err.expired'), account('creator', 'tiktok')])).toEqual(['creator']);
  });
});

describe('readsFrom', () => {
  it('gives each account its own answer: what was read, or why it was not', () => {
    const reads = readsFrom(['pins', 'studio'], ok({ pins: ok(PIN_FACTS), studio: fail('pub.err.limit') }));
    expect(reads.get('pins')).toEqual({ status: 'ready', value: PIN_FACTS });
    expect(reads.get('studio')).toEqual({ status: 'failed', key: 'pub.err.limit' });
  });

  it('gives every account asked about the reason a request was refused as a whole', () => {
    const reads = readsFrom(['pins', 'studio'], fail('err.forbidden'));
    expect([...reads.values()]).toEqual([
      { status: 'failed', key: 'err.forbidden' },
      { status: 'failed', key: 'err.forbidden' },
    ]);
  });

  it('reads a request that never got an answer as a platform that could not be reached', () => {
    expect(readsFrom(['pins'], null).get('pins')).toEqual({ status: 'failed', key: 'pub.err.unreachable' });
  });

  it('does not leave an account the answer skipped waiting for ever', () => {
    expect(readsFrom(['pins'], ok({})).get('pins')).toEqual({ status: 'failed', key: 'err.unexpected' });
  });
});

describe('factOf', () => {
  const ready: AccountRead<AccountFacts> = { status: 'ready', value: PIN_FACTS };

  it('hands a panel its platform’s part of what was read', () => {
    expect(factOf(ready, 'pinterest', (facts) => facts.boards)).toEqual({ status: 'ready', value: BOARDS });
  });

  it('passes on a read still under way, and one that failed with why', () => {
    expect(factOf({ status: 'reading' }, 'pinterest', (facts) => facts.boards)).toEqual({ status: 'reading' });
    expect(factOf({ status: 'failed', key: 'pub.err.expired' }, 'pinterest', (facts) => facts.boards)).toEqual({ status: 'failed', key: 'pub.err.expired' });
  });

  it('says nothing of an account of another platform: nothing of that kind is read of it', () => {
    expect(factOf({ status: 'ready', value: VIMEO_FACTS }, 'pinterest', (facts) => facts.boards)).toEqual({ status: 'reading' });
  });
});

describe('inRequests', () => {
  it('asks about more accounts than one request takes in several requests, each account once and in order', () => {
    const ids = Array.from({ length: 23 }, (_, index) => `account-${index}`);
    const requests = inRequests(ids);
    expect(requests.map((request) => request.length)).toEqual([10, 10, 3]);
    expect(requests.flat()).toEqual(ids);
  });

  it('makes no request for no account', () => {
    expect(inRequests([])).toEqual([]);
  });
});
