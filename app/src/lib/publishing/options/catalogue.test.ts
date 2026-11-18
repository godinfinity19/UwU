import { describe, expect, it } from 'vitest';

import { PLATFORM_ORDER, PLATFORM_REGISTRY } from '@/lib/publishing/platforms';

import { PUBLISH_FIELDS, offers } from './catalogue';

describe('the fields each platform is published with', () => {
  it.each(PLATFORM_ORDER)('lists %s once each, with nothing built where the platform is not', (id) => {
    const fields = PUBLISH_FIELDS[id];
    expect(new Set(fields.map((field) => field.id)).size).toBe(fields.length);
    if (PLATFORM_REGISTRY[id].state === 'soon') expect(fields.filter((field) => field.state === 'built')).toEqual([]);
    else expect(fields.some((field) => field.state === 'built')).toBe(true);
  });

  it('offers what the owner named for Facebook, and says which of it no API can set', () => {
    for (const field of ['title', 'caption', 'hashtags', 'cover', 'audience', 'schedule', 'abtest'] as const) expect(offers('facebook', field)).toBe(true);
    const absent = PUBLISH_FIELDS.facebook.filter((field) => field.state === 'not-in-api').map((field) => field.id);
    expect(absent).toEqual(['tags', 'earnings']);
  });

  it('schedules Instagram from the control plane, and offers its trial Reel and its frame cover', () => {
    for (const field of ['schedule', 'trial', 'cover', 'collaborators', 'shareToFeed'] as const) expect(offers('instagram', field)).toBe(true);
  });
});
