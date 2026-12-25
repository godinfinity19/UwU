import { describe, expect, it } from 'vitest';

import { callerAddress, networkOf } from './caller-address';

describe('the caller’s address', () => {
  it('reads it as Cloudflare writes it, else the last hop Cloudflare appended, else as local', () => {
    expect(callerAddress(new Headers({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '10.0.0.1, 198.51.100.9' }))).toBe('203.0.113.7');
    expect(callerAddress(new Headers({ 'x-forwarded-for': '10.0.0.1, 198.51.100.9' }))).toBe('198.51.100.9');
    expect(callerAddress(new Headers({ 'x-forwarded-for': ' ' }))).toBe('local');
    expect(callerAddress(new Headers())).toBe('local');
  });

  it('counts an IPv6 home or office as one caller, since each is handed as many addresses as it likes', () => {
    const from = (address: string) => callerAddress(new Headers({ 'cf-connecting-ip': address }));
    expect(from('2001:db8:0:7::1')).toBe(from('2001:DB8:0:7:ffff:0:42:9'));
    expect(from('2001:db8:0:8::1')).not.toBe(from('2001:db8:0:7::1'));
  });

  it('keeps an address whose first half is empty whole: an IPv4 one written as IPv6 is not everybody’s', () => {
    expect(networkOf('::ffff:203.0.113.7')).not.toBe(networkOf('::ffff:203.0.113.8'));
    expect(networkOf('::1')).toBe('::1');
  });
});
