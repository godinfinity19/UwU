import { describe, expect, it } from 'vitest';

import { saidNo, type PlatformError } from './platform-error';

/**
 * Whether a refusal was the platform's own answer (ADR-199): a server is not handed over while a clip read off it may
 * be at a platform nobody heard from, so only a plain "no" lets its lease go.
 */

const detail = 'the platform’s own words';

describe('whether the platform itself said no', () => {
  it.each<PlatformError>([
    { kind: 'expired', detail },
    { kind: 'permission', detail },
    { kind: 'limit', detail },
    { kind: 'refused', reason: 'banned', detail },
    { kind: 'rejected', status: 400, code: 100, detail },
  ])('yes, for $kind', (error) => {
    expect(saidNo(error)).toBe(true);
  });

  it.each<PlatformError>([
    { kind: 'unreachable', detail },
    { kind: 'malformed', detail },
    { kind: 'rejected', status: 503, code: null, detail },
  ])('nobody can say, for $kind: it may have taken the clip', (error) => {
    expect(saidNo(error)).toBe(false);
  });
});
