import { describe, expect, it } from 'vitest'

import { ORIGIN_HEADER, PASSAGE_HEADER } from '../src/lib/origin/headers'
import type { Passage } from '../src/lib/origin/passage'

import { answerHeaders, onwardHeaders } from './onward'

const PASSAGE: Passage = {
  host: 'dashboard.example.com',
  scheme: 'https',
  address: '203.0.113.9',
  country: 'EG',
  unwraps: true,
}

/** A raw list as Node reads one off the wire, as pairs that can be compared. */
const pairs = (raw: readonly string[]): string[] =>
  raw.flatMap((name, i) => (i % 2 === 0 ? [`${name.toLowerCase()}: ${raw[i + 1]}`] : []))

describe('the headers the app reads on our server', () => {
  it('name the host, the scheme, the visitor and their country as the passage says them', () => {
    const headers = pairs(
      onwardHeaders(['Host', 'uwu-app:8080', 'Cookie', 'a=1', 'Next-Action', 'x'], PASSAGE),
    )
    expect(headers).toEqual([
      'cookie: a=1',
      'next-action: x',
      'host: dashboard.example.com',
      'x-forwarded-host: dashboard.example.com',
      'x-forwarded-proto: https',
      'x-forwarded-for: 203.0.113.9',
      'cf-connecting-ip: 203.0.113.9',
      'cf-ipcountry: EG',
    ])
  })

  it('hold nothing a caller claims about those, nor anything of this scheme', () => {
    const claims = [
      'CF-Connecting-IP',
      '10.0.0.1',
      'X-Forwarded-For',
      '10.0.0.1, 10.0.0.2',
      'X-Forwarded-Host',
      'evil.example',
      'Forwarded',
      'for=1',
      'X-Real-IP',
      '1.1.1.1',
      'cf-ipcountry',
      'XX',
      PASSAGE_HEADER,
      'v1.a.b.c',
      ORIGIN_HEADER,
      'app',
    ]
    const quiet: Passage = { ...PASSAGE, address: '', country: '' }
    expect(pairs(onwardHeaders(claims, quiet))).toEqual([
      'host: dashboard.example.com',
      'x-forwarded-host: dashboard.example.com',
      'x-forwarded-proto: https',
    ])
  })

  it('keep a header that came twice as two, and every value as it was sent', () => {
    const raw = ['Accept', 'a', 'accept', 'b', 'X-Odd', 'caf\u00e9 ;,"']
    expect(pairs(onwardHeaders(raw, PASSAGE)).slice(0, 3)).toEqual([
      'accept: a',
      'accept: b',
      'x-odd: caf\u00e9 ;,"',
    ])
  })

  it('say how a body without a length is cut, so the app reads as much as was sent and no more', () => {
    const headers = pairs(
      onwardHeaders(
        ['Transfer-Encoding', 'chunked', 'Connection', 'keep-alive', 'Expect', '100-continue'],
        PASSAGE,
      ),
    )
    expect(headers[0]).toBe('transfer-encoding: chunked')
    expect(headers).not.toContain('connection: keep-alive')
    expect(headers).not.toContain('expect: 100-continue')
    const sized = pairs(onwardHeaders(['Content-Length', '12'], PASSAGE))
    expect(sized[0]).toBe('content-length: 12')
    expect(sized.join()).not.toContain('chunked')
  })
})

describe('the headers an answer leaves our server with', () => {
  it('are the app’s, every cookie apart, without those of the connection it came on', () => {
    const raw = [
      'Content-Type',
      'text/html',
      'Set-Cookie',
      'a=1',
      'Set-Cookie',
      'b=2',
      'Connection',
      'close',
      'Transfer-Encoding',
      'chunked',
      ORIGIN_HEADER,
      'refused',
    ]
    expect(answerHeaders(raw)).toEqual([
      ['Content-Type', 'text/html'],
      ['Set-Cookie', 'a=1'],
      ['Set-Cookie', 'b=2'],
    ])
  })
})
