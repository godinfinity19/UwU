import { beforeEach, describe, expect, it, vi } from 'vitest';

const { told } = vi.hoisted(() => ({ told: [] as unknown[][] }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => told.push(args) }));

const { metaFailure } = await import('./meta-flow');

/** Meta's refusal at a step of its sign-in: our words for the page, Meta's own for the log and the tracker (ADR-108, ADR-203). */

beforeEach(() => {
  told.length = 0;
});

describe('metaFailure', () => {
  it('hands the page our words, and tells Meta’s own, with the status and the code', () => {
    const failure = metaFailure({ kind: 'rejected', status: 400, code: 100, detail: 'Unsupported get request' }, 'checking the chosen Page');
    expect(failure).toMatchObject({ ok: false, key: 'pub.err.rejected' });
    expect(told).toEqual([['account.sign-in', '[publishing] meta sign-in, checking the chosen Page: rejected (HTTP 400, code 100): Unsupported get request', 'error', { platform: 'meta', kind: 'rejected' }]]);
  });

  it('tells of a call that did not reach Meta with every address in it cut at its query, where a token travels', () => {
    const address = 'https://graph.facebook.com/v25.0/me/accounts?access_token=kept-out-of-the-log';
    metaFailure({ kind: 'unreachable', detail: `connection lost: ${address}` }, 'checking the chosen Page');
    expect(told).toEqual([['account.sign-in', '[publishing] meta sign-in, checking the chosen Page: unreachable: connection lost: https://graph.facebook.com/v25.0/me/accounts', 'warning', { platform: 'meta', kind: 'unreachable' }]]);
  });
});
