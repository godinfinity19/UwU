import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { COVER_UPLOAD_MAX_BYTES, COVERS_PER_REQUEST_MAX, FACEBOOK } from './limits';

/**
 * The covers of one publish request travel in one server action, and Next refuses a body past
 * `serverActions.bodySizeLimit` (`next.config.mjs`) before our code reads a byte: the window would see a thrown
 * request, not our words. The most one request carries is a cover for the Reel, one for each A/B version, and one for
 * a Pin (ADR-121).
 */

/** The request's own fields and the form's framing around the files. */
const ROOM_FOR_THE_REST = 64 * 1024;

/** The limit as Next reads it: `2mb` is two mebibytes (the `bytes` package). */
function bodySizeLimitBytes(): number {
  const config = readFileSync(fileURLToPath(new URL('../../../../next.config.mjs', import.meta.url)), 'utf8');
  const match = /bodySizeLimit:\s*'(\d+)mb'/.exec(config);
  if (!match?.[1]) throw new Error('next.config.mjs names no serverActions.bodySizeLimit in mb');
  return Number(match[1]) * 1024 * 1024;
}

describe('cover limits', () => {
  it('lets every cover one request can carry fit the server action’s body limit', () => {
    // the Reel's and each A/B version's (Facebook's four), and one more: the window starts a new request past it
    expect(COVERS_PER_REQUEST_MAX).toBeGreaterThanOrEqual(FACEBOOK.abVersionsMax);
    expect(COVERS_PER_REQUEST_MAX * COVER_UPLOAD_MAX_BYTES + ROOM_FOR_THE_REST).toBeLessThanOrEqual(bodySizeLimitBytes());
  });
});
