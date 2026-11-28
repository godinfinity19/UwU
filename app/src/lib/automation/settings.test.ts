import { describe, expect, it } from 'vitest';

import { defaultStoriesSettings, readStoriesSettings, slotsFor, SLOT_LEAD_MS } from './settings';

/**
 * Full StoryX's settings at their seam (ADR-139 #1, ADR-141): what an automation of stories keeps, read again by its
 * schema wherever it is used, and the times its stories go out at on one timeline across videos: the first at the
 * time the customer set or a gap after the latest one set before, never sooner than the server takes, and each next
 * a gap later.
 */

const ACCOUNT = '33333333-3333-4333-8333-333333333333';
const MINUTE = 60_000;
const NOW = Date.parse('2026-11-28T12:00:00.000Z');

describe('readStoriesSettings', () => {
  it('reads what the settings window keeps', () => {
    const kept = { ...defaultStoriesSettings(), destinations: [ACCOUNT], publish: { mode: 'timeline', firstAt: '2026-11-29T09:00:00.000Z', gapMinutes: 60 } };
    expect(readStoriesSettings(kept)).toEqual(kept);
  });

  it('starts from the story window’s own defaults, drafts until a timeline is set, and the hooks on', () => {
    expect(defaultStoriesSettings()).toEqual({
      v: 1,
      style: 'highlights',
      count: 8,
      quality: 'max',
      hooks: true,
      destinations: [],
      stories: { facebook: { aiLabel: false }, instagram: { aiLabel: false } },
      publish: { mode: 'drafts' },
    });
  });

  it('refuses what it does not take, so the minute never works from a guess', () => {
    const base = { ...defaultStoriesSettings(), destinations: [ACCOUNT] };
    for (const stored of [
      null,
      { ...base, v: 2 },
      { ...base, count: 10 },
      { ...base, style: 'reels' },
      { ...base, destinations: ['not-an-id'] },
      { ...base, publish: { mode: 'timeline', firstAt: 'tomorrow', gapMinutes: 60 } },
      { ...base, publish: { mode: 'timeline', firstAt: '2026-11-29T09:00:00.000Z', gapMinutes: 14 } },
      { ...base, extra: true },
    ]) {
      expect(readStoriesSettings(stored), JSON.stringify(stored)).toBeNull();
    }
  });
});

describe('slotsFor', () => {
  const timeline = (firstAt: string, gapMinutes = 60) => ({ mode: 'timeline' as const, firstAt, gapMinutes });

  it('answers no times for drafts: everything is made and nothing is set to go out', () => {
    expect(slotsFor(3, { mode: 'drafts' }, null, NOW)).toEqual([]);
  });

  it('puts the first story at the first time set when nothing went out before, and each next a gap later', () => {
    const slots = slotsFor(3, timeline('2026-11-29T09:00:00.000Z', 90), null, NOW);
    expect(slots.map((at) => new Date(at).toISOString())).toEqual(['2026-11-29T09:00:00.000Z', '2026-11-29T10:30:00.000Z', '2026-11-29T12:00:00.000Z']);
  });

  it('puts the next video’s first story a gap after the latest one set before: one timeline across videos', () => {
    const slots = slotsFor(2, timeline('2026-11-29T09:00:00.000Z'), '2026-11-30T15:00:00.000Z', NOW);
    expect(slots.map((at) => new Date(at).toISOString())).toEqual(['2026-11-30T16:00:00.000Z', '2026-11-30T17:00:00.000Z']);
  });

  it('never sets a time sooner than the server takes: a first time already past starts from now and the lead', () => {
    const slots = slotsFor(2, timeline('2026-11-01T09:00:00.000Z'), '2026-11-02T09:00:00.000Z', NOW);
    expect(slots[0]).toBe(NOW + SLOT_LEAD_MS);
    expect(slots[1]).toBe(NOW + SLOT_LEAD_MS + 60 * MINUTE);
  });

  it('answers no times for no stories', () => {
    expect(slotsFor(0, timeline('2026-11-29T09:00:00.000Z'), null, NOW)).toEqual([]);
  });
});
