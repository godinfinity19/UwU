import { describe, expect, it } from 'vitest';

import { PLATFORM_ORDER, type SocialPlatformId } from '@/lib/publishing/platforms';

import { brandOf } from './brand';
import { markOf, PLATFORM_MARKS } from './marks';

/** The platforms whose owner's file is not in the project yet, so they wear their initial (ISSUES `W-38`). */
const WEARS_ITS_INITIAL: readonly SocialPlatformId[] = ['linkedin', 'threads'];

/** An inline mark stays near the engines' kilobyte; a platform's own drawing with fine detail (Reddit's Snoo) is allowed a little more. */
const MARK_BYTES = 1536;

describe("the platforms' own marks", () => {
  it.each(PLATFORM_ORDER)('draws %s one way only: its themed file, its mark, or its initial until its file comes', (id) => {
    const ways = [brandOf(id) !== null, markOf(id) !== null, WEARS_ITS_INITIAL.includes(id)].filter(Boolean);
    expect(ways, `${id} is drawn exactly one way`).toHaveLength(1);
  });

  it("keeps every mark its owner's: path data only, hex colours, a named source, near a kilobyte", () => {
    for (const [id, mark] of Object.entries(PLATFORM_MARKS)) {
      expect(mark.viewBox, `${id}'s box`).toMatch(/^0 0 \d+ \d+$/);
      expect(mark.path, `${id}'s path is path data, nothing else`).toMatch(/^M[0-9MmLlHhVvCcSsQqTtAaZz.,\s-]+$/);
      expect(mark.path.length, `${id}'s path size`).toBeLessThanOrEqual(MARK_BYTES);
      expect(mark.color, `${id}'s colour is a hex`).toMatch(/^#[0-9A-F]{6}$/);
      expect(mark.ground, `${id}'s ground is a hex`).toMatch(/^#[0-9A-F]{6}$/);
      expect(mark.color, `${id}'s mark stands out from its ground`).not.toBe(mark.ground);
      expect(mark.source, `${id} says where its drawing and colour come from`).toMatch(/^https:\/\//);
    }
  });
});
