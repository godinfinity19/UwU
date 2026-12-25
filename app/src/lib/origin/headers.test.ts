import { describe, expect, it } from 'vitest'

import { ORIGIN_HEADER, PASSAGE_HEADER, travelsBack, travelsOn } from './headers'

describe('the headers a request keeps on its way to our server', () => {
  it('are the visitor’s own', () => {
    for (const name of [
      'accept',
      'cookie',
      'Content-Type',
      'range',
      'next-action',
      'rsc',
      'authorization',
      'sec-fetch-site',
      'origin',
      'user-agent',
    ]) {
      expect(travelsOn(name)).toBe(true)
    }
  })

  it('never one that says who asked or from where: only the signed passage does', () => {
    const claims = [
      'cf-connecting-ip',
      'CF-IPCountry',
      'cf-visitor',
      'cf-ray',
      'X-Forwarded-For',
      'x-forwarded-host',
      'x-forwarded-proto',
      'x-forwarded-port',
      'Forwarded',
      'x-real-ip',
      'true-client-ip',
      'host',
    ]
    for (const name of claims) expect(travelsOn(name)).toBe(false)
  })

  it('never one of this scheme’s, whoever sent it', () => {
    for (const name of [PASSAGE_HEADER, ORIGIN_HEADER, 'X-Uwu-Passage'])
      expect(travelsOn(name)).toBe(false)
  })

  it('never one about the connection it came on', () => {
    for (const name of [
      'connection',
      'Keep-Alive',
      'te',
      'trailer',
      'transfer-encoding',
      'upgrade',
      'proxy-authorization',
      'proxy-connection',
      'expect',
    ]) {
      expect(travelsOn(name)).toBe(false)
    }
  })
})

describe('the headers an answer keeps on its way back', () => {
  it('are the app’s own', () => {
    for (const name of [
      'content-type',
      'Set-Cookie',
      'location',
      'content-security-policy',
      'content-length',
      'content-range',
      'retry-after',
      'x-robots-tag',
      'vary',
      'x-action-redirect',
    ]) {
      expect(travelsBack(name)).toBe(true)
    }
  })

  it('never the mark of this scheme, what a proxy added on the way, or what is about the connection', () => {
    const added = [
      ORIGIN_HEADER,
      'cf-ray',
      'CF-Cache-Status',
      'cf-mitigated',
      'server',
      'alt-svc',
      'nel',
      'report-to',
      'connection',
      'keep-alive',
      'transfer-encoding',
    ]
    for (const name of added) expect(travelsBack(name)).toBe(false)
  })
})
