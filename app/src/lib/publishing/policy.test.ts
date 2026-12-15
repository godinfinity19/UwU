import { afterEach, describe, expect, it, vi } from 'vitest';

import { graphErrorOf } from '@/lib/meta/graph';
import { pinterestErrorOf } from '@/lib/pinterest/api';
import { snapErrorOf } from '@/lib/snapchat/api';
import { tiktokCodeError, tiktokErrorOf } from '@/lib/tiktok/api';
import { vimeoErrorOf } from '@/lib/vimeo/api';
import { xErrorOf } from '@/lib/x/api';
import { googleErrorOf } from '@/lib/youtube/google';

import { platformLogLine, type PlatformError } from './platform-error';
import {
  LONGEST_WAIT_MS,
  limited,
  nextPacificMidnight,
  PLATFORM_POLICY,
  POLICY_FAMILY,
  spreadOf,
  SPREAD_MS,
  UNTIMED_WAIT_MS,
  waitUntil,
  type PolicyFamily,
} from './policy';

/**
 * The policy record (ADR-140, ADR-158): when a platform's refusal for a limit says it may be asked again, from its
 * headers or from the window its own page states, read the same way by every platform's error reader; and the one
 * wait a held publication takes for it. Each expected time below is worked out by hand from the platform's page.
 */

const NOW = Date.parse('2026-12-10T18:30:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const at = (iso: string): number => Date.parse(iso);
const headers = (entries: Record<string, string>): Headers => new Headers(entries);
const retryAtOf = (error: PlatformError): number | undefined => (error.kind === 'limit' ? error.retryAt : undefined);

afterEach(() => {
  vi.useRealTimers();
});

describe('nextPacificMidnight, when Google’s daily quotas reset', () => {
  it('is the coming midnight in Pacific Time, eight hours behind UTC in winter and seven in summer', () => {
    expect(nextPacificMidnight(at('2026-12-10T18:30:00.000Z'))).toBe(at('2026-12-11T08:00:00.000Z'));
    expect(nextPacificMidnight(at('2026-07-01T12:00:00.000Z'))).toBe(at('2026-07-02T07:00:00.000Z'));
  });

  it('is the midnight after now, never now itself', () => {
    expect(nextPacificMidnight(at('2026-12-11T07:59:59.000Z'))).toBe(at('2026-12-11T08:00:00.000Z'));
    expect(nextPacificMidnight(at('2026-12-11T08:00:00.000Z'))).toBe(at('2026-12-12T08:00:00.000Z'));
  });

  it('counts the clocks’ change between now and then, in March and in November', () => {
    // 2026-03-08: at 2 a.m. Pacific the clocks go forward; at 1 a.m. it is still winter time
    expect(nextPacificMidnight(at('2026-03-08T09:00:00.000Z'))).toBe(at('2026-03-09T07:00:00.000Z'));
    // 2026-11-01: at 2 a.m. the clocks go back; at 1:30 a.m. it is still summer time
    expect(nextPacificMidnight(at('2026-11-01T08:30:00.000Z'))).toBe(at('2026-11-02T08:00:00.000Z'));
  });
});

describe('limited, a refusal for a limit with the time it may be asked again', () => {
  it('reads Retry-After as seconds or as a date, before any window a page states', () => {
    expect(retryAtOf(limited(PLATFORM_POLICY.x, null, 'Too Many Requests', headers({ 'retry-after': '42' }), NOW))).toBe(NOW + 42_000);
    expect(retryAtOf(limited(PLATFORM_POLICY.x, null, 'Too Many Requests', headers({ 'retry-after': 'Thu, 10 Dec 2026 19:15:00 GMT' }), NOW))).toBe(
      at('2026-12-10T19:15:00.000Z'),
    );
    const tiktok = limited(PLATFORM_POLICY.tiktok, 'rate_limit_exceeded', 'slow down', headers({ 'retry-after': '5' }), NOW);
    expect(retryAtOf(tiktok)).toBe(NOW + 5_000);
  });

  it('takes the end of the window the page states when the answer names no time', () => {
    expect(retryAtOf(limited(PLATFORM_POLICY.tiktok, 'rate_limit_exceeded', 'slow down', headers({}), NOW))).toBe(NOW + MINUTE);
    expect(retryAtOf(limited(PLATFORM_POLICY.tiktok, 'spam_risk_too_many_posts', 'daily cap', headers({}), NOW))).toBe(NOW + 24 * HOUR);
    expect(retryAtOf(limited(PLATFORM_POLICY.google, 'quotaExceeded', 'quota', headers({}), NOW))).toBe(at('2026-12-11T08:00:00.000Z'));
  });

  it('names no time when neither the answer nor the page does, and keeps the platform’s words', () => {
    expect(limited(PLATFORM_POLICY.google, 'rateLimitExceeded', 'Rate Limit Exceeded', headers({}), NOW)).toEqual({ kind: 'limit', detail: 'Rate Limit Exceeded' });
    expect(limited(PLATFORM_POLICY.x, null, 'credits', headers({ 'retry-after': 'soon' }), NOW)).toEqual({ kind: 'limit', detail: 'credits' });
  });

  it('reads Meta’s business use case header: the longest wait any entry names, in minutes', () => {
    const usage = JSON.stringify({
      '10153848260347724': [{ type: 'pages', call_count: 100, total_cputime: 23, total_time: 23, estimated_time_to_regain_access: 19 }],
      '66782684': [{ type: 'instagram', call_count: 95, estimated_time_to_regain_access: 0 }],
    });
    expect(retryAtOf(limited(PLATFORM_POLICY.meta, 32, 'Page request limit reached', headers({ 'x-business-use-case-usage': usage }), NOW))).toBe(NOW + 19 * MINUTE);
  });

  it('falls back to Meta’s rolling hour, or Instagram’s 24 hours, when the header names no wait or does not read', () => {
    const notThrottled = JSON.stringify({ '1': [{ estimated_time_to_regain_access: 0 }] });
    expect(retryAtOf(limited(PLATFORM_POLICY.meta, 613, 'too many calls', headers({ 'x-business-use-case-usage': notThrottled }), NOW))).toBe(NOW + HOUR);
    expect(retryAtOf(limited(PLATFORM_POLICY.meta, 4, 'too many calls', headers({ 'x-business-use-case-usage': '{not json' }), NOW))).toBe(NOW + HOUR);
    expect(retryAtOf(limited(PLATFORM_POLICY.meta, 9, 'posting limit', headers({}), NOW))).toBe(NOW + 24 * HOUR);
  });

  it('reads Vimeo’s own reset for the limit its code names: the minute’s, or the uploads’ of the day', () => {
    const minute = headers({ 'x-ratelimit-reset': '2026-12-10T18:30:41+00:00', 'x-actionlimit-reset': '2026-12-11T00:00:00+00:00' });
    expect(retryAtOf(limited(PLATFORM_POLICY.vimeo, 9000, 'rate', minute, NOW))).toBe(at('2026-12-10T18:30:41.000Z'));
    expect(retryAtOf(limited(PLATFORM_POLICY.vimeo, 10052, 'daily uploads', minute, NOW))).toBe(at('2026-12-11T00:00:00.000Z'));
    expect(retryAtOf(limited(PLATFORM_POLICY.vimeo, 10052, 'daily uploads', headers({}), NOW))).toBe(NOW + 24 * HOUR);
  });
});

describe('each platform’s error reader builds its limits from the record', () => {
  const quota = JSON.stringify({ error: { code: 403, message: 'quota', errors: [{ reason: 'quotaExceeded' }] } });

  it('times YouTube’s daily quota to midnight Pacific, and a refusal over the rate by its Retry-After', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    expect(retryAtOf(googleErrorOf(403, quota))).toBe(at('2026-12-11T08:00:00.000Z'));
    const rate = JSON.stringify({ error: { code: 403, message: 'rate', errors: [{ reason: 'rateLimitExceeded' }] } });
    expect(retryAtOf(googleErrorOf(403, rate, headers({ 'retry-after': '30' })))).toBe(NOW + 30_000);
    expect(retryAtOf(googleErrorOf(403, rate))).toBeUndefined();
  });

  it('times TikTok’s rate by its minute, whether the body names the code or the status alone says it', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    expect(retryAtOf(tiktokErrorOf(429, JSON.stringify({ error: { code: 'rate_limit_exceeded', message: 'blocked' } })))).toBe(NOW + MINUTE);
    expect(retryAtOf(tiktokErrorOf(429, 'Too many requests'))).toBe(NOW + MINUTE);
    expect(retryAtOf(tiktokCodeError('spam_risk_too_many_posts', '', 403))).toBe(NOW + 24 * HOUR);
    expect(retryAtOf(tiktokCodeError('reached_active_user_cap', '', 403))).toBeUndefined();
  });

  it('reads the headers of X, Meta, Vimeo, Pinterest and Snap as their pages say', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    expect(retryAtOf(xErrorOf(429, '', headers({ 'retry-after': '120' })))).toBe(NOW + 120_000);
    const pageLimit = JSON.stringify({ error: { message: 'Page request limit reached', code: 32 } });
    const usage = JSON.stringify({ '1': [{ estimated_time_to_regain_access: 7 }] });
    expect(retryAtOf(graphErrorOf(400, pageLimit, headers({ 'x-business-use-case-usage': usage })))).toBe(NOW + 7 * MINUTE);
    // the business use case limits of Instagram (80002) and of a Page token's calls (80001) wait for the rolling hour
    expect(retryAtOf(graphErrorOf(400, JSON.stringify({ error: { message: 'too many calls', code: 80002 } })))).toBe(NOW + HOUR);
    expect(graphErrorOf(400, JSON.stringify({ error: { message: 'too many calls', code: 80001 } }))).toMatchObject({ kind: 'limit' });
    expect(retryAtOf(vimeoErrorOf(429, JSON.stringify({ error: 'slow down', error_code: 9000 }), headers({ 'x-ratelimit-reset': '2026-12-10T18:31:00+00:00' })))).toBe(
      at('2026-12-10T18:31:00.000Z'),
    );
    expect(retryAtOf(pinterestErrorOf(429, '', headers({ 'retry-after': '3' })))).toBe(NOW + 3_000);
    // Pinterest's reset header does not state its unit: it is not read
    expect(retryAtOf(pinterestErrorOf(429, '', headers({ 'x-ratelimit-reset': '1' })))).toBeUndefined();
    expect(retryAtOf(snapErrorOf(429, '', headers({ 'retry-after': '9' })))).toBe(NOW + 9_000);
  });

  it('still reads every other refusal as it did', () => {
    expect(graphErrorOf(400, JSON.stringify({ error: { message: 'Invalid OAuth access token', code: 190 } }))).toMatchObject({ kind: 'expired' });
    expect(googleErrorOf(403, JSON.stringify({ error: { code: 403, message: 'forbidden', errors: [{ reason: 'forbidden' }] } }))).toMatchObject({ kind: 'permission' });
  });

  it('writes the time into the server’s log line', () => {
    expect(platformLogLine({ kind: 'limit', detail: 'quota', retryAt: at('2026-12-11T08:00:00.000Z') })).toBe('limit (until 2026-12-11T08:00:00.000Z): quota');
    expect(platformLogLine({ kind: 'limit', detail: 'quota' })).toBe('limit: quota');
  });
});

describe('waitUntil, a held publication’s one wait', () => {
  const ID = 'b0000000-0000-4000-8000-000000000001';
  const spread = spreadOf(ID);

  it('waits for the time the platform named, spread by its own id', () => {
    expect(waitUntil({ publicationId: ID, waitedBefore: false, retryAt: NOW + 19 * MINUTE, now: NOW })).toBe(NOW + 19 * MINUTE + spread);
  });

  it('waits ten minutes when the platform named no time, and a minute when the time named is already past', () => {
    expect(waitUntil({ publicationId: ID, waitedBefore: false, retryAt: null, now: NOW })).toBe(NOW + UNTIMED_WAIT_MS + spread);
    expect(waitUntil({ publicationId: ID, waitedBefore: false, retryAt: NOW - HOUR, now: NOW })).toBe(NOW + MINUTE + spread);
  });

  it('waits up to a day, the reset of Google’s quota at most, and never longer', () => {
    expect(waitUntil({ publicationId: ID, waitedBefore: false, retryAt: NOW + 24 * HOUR, now: NOW })).toBe(NOW + 24 * HOUR + spread);
    expect(waitUntil({ publicationId: ID, waitedBefore: false, retryAt: NOW + LONGEST_WAIT_MS, now: NOW })).toBeNull();
  });

  it('waits once: a publication that has waited is told', () => {
    expect(waitUntil({ publicationId: ID, waitedBefore: true, retryAt: NOW + MINUTE, now: NOW })).toBeNull();
  });

  it('spreads publications across five minutes in whole seconds, each the same every time', () => {
    const ids = Array.from({ length: 50 }, (_, index) => `b0000000-0000-4000-8000-${String(index).padStart(12, '0')}`);
    const spreads = ids.map(spreadOf);
    for (const value of spreads) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(SPREAD_MS);
      expect(value % 1000).toBe(0);
    }
    expect(new Set(spreads).size).toBeGreaterThan(30);
    expect(ids.map(spreadOf)).toEqual(spreads);
  });
});

describe('the record itself', () => {
  const OWN_HOSTS: Record<PolicyFamily, string | null> = {
    meta: 'developers.facebook.com',
    google: 'developers.google.com',
    tiktok: 'developers.tiktok.com',
    x: null,
    vimeo: 'developer.vimeo.com',
    pinterest: null,
    snapchat: null,
  };

  it('gives every platform a policy', () => {
    for (const family of Object.values(POLICY_FAMILY)) expect(PLATFORM_POLICY[family]).toBeDefined();
  });

  it('cites each limit to its platform’s own page, with the day it was read', () => {
    for (const [family, policy] of Object.entries(PLATFORM_POLICY) as [PolicyFamily, (typeof PLATFORM_POLICY)[PolicyFamily]][]) {
      for (const [reason, cap] of Object.entries(policy.caps)) {
        expect(new URL(cap.source).hostname, `${family} ${reason}`).toBe(OWN_HOSTS[family]);
        expect(cap.read, `${family} ${reason}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(cap.frees !== undefined || 'header' in cap, `${family} ${reason} says when it frees`).toBe(true);
      }
    }
  });
});
