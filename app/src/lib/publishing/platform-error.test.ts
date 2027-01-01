import { describe, expect, it } from 'vitest';

import { platformLogLine, saidNo, type PlatformError } from './platform-error';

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

/** Meta names the address it was handed when it could not fetch it, and that address carries the ticket that opens it. */
const named = 'The media could not be fetched from this URI: https://dashboard.example.com/api/clip-fetch/clip-3.mp4?t=v1.claims.signature, please check it';

describe('a refusal that names the address a platform was handed', () => {
  it.each<PlatformError>([
    { kind: 'unreachable', detail: named },
    { kind: 'expired', detail: named },
    { kind: 'permission', detail: named },
    { kind: 'limit', detail: named },
    { kind: 'limit', detail: named, retryAt: Date.UTC(2027, 0, 1) },
    { kind: 'refused', reason: 'banned', detail: named },
    { kind: 'rejected', status: 400, code: 9004, detail: named },
    { kind: 'malformed', detail: named },
  ])('is logged with the address and without its ticket, for $kind', (error) => {
    const line = platformLogLine(error);
    expect(line).toContain('https://dashboard.example.com/api/clip-fetch/clip-3.mp4');
    expect(line).not.toContain('v1.claims');
  });
});
