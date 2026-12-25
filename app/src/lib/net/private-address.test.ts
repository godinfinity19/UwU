import { describe, expect, it } from 'vitest'

import {
  INSIDE_ADDRESS_CODE,
  ipv6Groups,
  isIP,
  isPrivateAddress,
  ledInside,
} from './private-address'

describe('ipv6Groups', () => {
  it('reads every valid spelling to the same eight groups', () => {
    const loopbackMapped = [0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]
    expect(ipv6Groups('::ffff:127.0.0.1')).toEqual(loopbackMapped)
    expect(ipv6Groups('[::ffff:7f00:1]')).toEqual(loopbackMapped)
    expect(ipv6Groups('0:0:0:0:0:ffff:7f00:0001')).toEqual(loopbackMapped)
    expect(ipv6Groups('::')).toEqual([0, 0, 0, 0, 0, 0, 0, 0])
    expect(ipv6Groups('fe80::')).toEqual([0xfe80, 0, 0, 0, 0, 0, 0, 0])
  })

  it('refuses what is not an IPv6 address', () => {
    for (const bad of [
      '1::2::3',
      '12345::',
      ':1:2:3:4:5:6:7',
      '1:2:3:4:5:6:7',
      '1:2:3:4:5:6:7:8:9',
      '::ffff:300.1.1.1',
      'g::1',
      '1:2:3:4:5:6:7::8',
    ]) {
      expect(ipv6Groups(bad), bad).toBeNull()
    }
  })
})

describe('isPrivateAddress', () => {
  it('knows the inside of a network however it is written, and takes what it cannot read for one', () => {
    const inside = [
      '127.0.0.1',
      '10.1.2.3',
      '172.18.0.4',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:172.18.0.4',
      '64:ff9b::a00:1',
      'gateway',
      '',
    ]
    for (const address of inside) expect(isPrivateAddress(address), address).toBe(true)
  })

  it('lets a public address through', () => {
    for (const address of [
      '1.1.1.1',
      '157.240.1.35',
      '172.32.0.1',
      '2606:4700:4700::1111',
      '::ffff:1.1.1.1',
    ]) {
      expect(isPrivateAddress(address), address).toBe(false)
    }
  })
})

describe('isIP', () => {
  it('tells an address from a name', () => {
    expect([isIP('10.0.0.1'), isIP('[::1]'), isIP('10.0.0.256'), isIP('n8n.example.com')]).toEqual([
      4, 6, 0, 0,
    ])
  })
})

describe('ledInside', () => {
  const failedWith = (code: string) =>
    new TypeError('fetch failed', { cause: Object.assign(new Error('why'), { code }) })

  it('knows a connection refused for where it led from one that failed for any other reason', () => {
    expect(ledInside(failedWith(INSIDE_ADDRESS_CODE))).toBe(true)
    for (const other of [
      failedWith('ECONNREFUSED'),
      new TypeError('fetch failed'),
      INSIDE_ADDRESS_CODE,
    ]) {
      expect(ledInside(other)).toBe(false)
    }
  })
})
