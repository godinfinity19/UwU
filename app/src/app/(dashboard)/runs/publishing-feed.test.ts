import { describe, expect, it } from 'vitest';

import type { Publication } from '@/lib/publishing/publications';

import { feedRows, trackOf, type FeedAccount } from './publishing-feed';

const NOW = Date.parse('2026-11-18T12:00:00.000Z');
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();
const ahead = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();

const PAGE: FeedAccount = { id: 'a1', platform: 'facebook', name: 'Corner Shop' };

const publication = (id: string, overrides: Partial<Publication> = {}): Publication => ({
  id,
  accountId: PAGE.id,
  runId: 'r1',
  clipNumber: 1,
  status: 'published',
  permalink: null,
  error: null,
  scheduledFor: null,
  updatedAt: ago(5),
  ...overrides,
});

describe('what the Processing page shows of publishing', () => {
  it('puts what is on its way first, then what waits for its time, then what ended', () => {
    const rows = feedRows(
      [
        publication('ended', { status: 'published', updatedAt: ago(2) }),
        publication('waiting', { status: 'scheduled', scheduledFor: ahead(90), updatedAt: ago(1) }),
        publication('moving', { status: 'processing', updatedAt: ago(30) }),
      ],
      [PAGE],
      NOW,
    );
    expect(rows.map((row) => row.publication.id)).toEqual(['moving', 'waiting', 'ended']);
  });

  it('orders what waits by the time it goes out, the soonest first', () => {
    const rows = feedRows(
      [publication('later', { status: 'scheduled', scheduledFor: ahead(600) }), publication('sooner', { status: 'scheduled', scheduledFor: ahead(20) })],
      [PAGE],
      NOW,
    );
    expect(rows.map((row) => row.publication.id)).toEqual(['sooner', 'later']);
  });

  it('keeps what ended for a day, and what did not go until it is seen to for a day too', () => {
    const rows = feedRows(
      [
        publication('today', { status: 'published', updatedAt: ago(60) }),
        publication('refused', { status: 'failed', updatedAt: ago(23 * 60) }),
        publication('yesterday', { status: 'published', updatedAt: ago(25 * 60) }),
        publication('called off long ago', { status: 'cancelled', updatedAt: ago(3 * 24 * 60) }),
      ],
      [PAGE],
      NOW,
    );
    expect(rows.map((row) => row.publication.id)).toEqual(['today', 'refused']);
  });

  it('keeps a clip on its way however long its platform has held it', () => {
    const rows = feedRows([publication('slow', { status: 'processing', updatedAt: ago(4 * 24 * 60) })], [PAGE], NOW);
    expect(rows).toHaveLength(1);
  });

  it('names the account a clip went to, and shows a clip whose account is gone without one', () => {
    const rows = feedRows([publication('known'), publication('orphan', { accountId: 'gone' })], [PAGE], NOW);
    expect(rows.map((row) => row.account?.name ?? null)).toEqual(['Corner Shop', null]);
  });

  it('stops at its limit, what is on its way kept before what ended', () => {
    const rows = feedRows([publication('ended-1'), publication('ended-2'), publication('moving', { status: 'uploading' })], [PAGE], NOW, 2);
    expect(rows.map((row) => row.publication.id)).toEqual(['moving', 'ended-1']);
  });
});

describe('how far a publication is, as three steps', () => {
  it('is being sent, then with its platform, then up', () => {
    expect(trackOf('uploading')).toEqual(['going', 'ahead', 'ahead']);
    expect(trackOf('processing')).toEqual(['done', 'going', 'ahead']);
    expect(trackOf('testing')).toEqual(['done', 'going', 'ahead']);
    expect(trackOf('published')).toEqual(['done', 'done', 'done']);
    expect(trackOf('draft')).toEqual(['done', 'done', 'done']);
  });

  it('has not started while it waits for its time, or once it was called off', () => {
    expect(trackOf('scheduled')).toEqual(['ahead', 'ahead', 'ahead']);
    expect(trackOf('cancelled')).toEqual(['ahead', 'ahead', 'ahead']);
  });

  it('claims no step for one that was refused: the row does not say where it stopped', () => {
    expect(trackOf('failed')).toBeNull();
  });
});
