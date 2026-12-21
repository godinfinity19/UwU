import { describe, expect, it } from 'vitest';

import { callerAddress } from './caller-address';

describe('the caller’s address', () => {
  it('reads it as Cloudflare writes it, else the last hop Cloudflare appended, else as local', () => {
    expect(callerAddress(new Headers({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '10.0.0.1, 198.51.100.9' }))).toBe('203.0.113.7');
    expect(callerAddress(new Headers({ 'x-forwarded-for': '10.0.0.1, 198.51.100.9' }))).toBe('198.51.100.9');
    expect(callerAddress(new Headers({ 'x-forwarded-for': ' ' }))).toBe('local');
    expect(callerAddress(new Headers())).toBe('local');
  });
});
