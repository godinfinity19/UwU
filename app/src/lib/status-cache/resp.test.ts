import { describe, expect, it } from 'vitest'

import { RespError, replyReader } from './resp'

const reader = () => replyReader({ maxBulkBytes: 100 })
const push = (r: ReturnType<typeof reader>, text: string) => r.push(Buffer.from(text))

describe('replyReader', () => {
  it('reads the three replies it is asked for: simple, error, bulk (a missing one too)', () => {
    expect(push(reader(), '+OK\r\n')).toEqual([{ type: 'simple', text: 'OK' }])
    expect(push(reader(), '-ERR no\r\n')).toEqual([{ type: 'error', text: 'ERR no' }])
    expect(push(reader(), '$-1\r\n')).toEqual([{ type: 'bulk', value: null }])
    expect(push(reader(), '$5\r\na\r\nbc\r\n')).toEqual([{ type: 'bulk', value: Buffer.from('a\r\nbc') }])
  })

  it('reads several replies from one piece, in order', () => {
    const replies = push(reader(), '+OK\r\n$2\r\nhi\r\n$-1\r\n')
    expect(replies.map((reply) => reply.type)).toEqual(['simple', 'bulk', 'bulk'])
  })

  it('reads a reply cut anywhere, one byte at a time', () => {
    const r = reader()
    const replies = [...'$3\r\nabc\r\n+OK\r\n'].flatMap((c) => push(r, c))
    expect(replies).toEqual([
      { type: 'bulk', value: Buffer.from('abc') },
      { type: 'simple', text: 'OK' },
    ])
  })

  it.each([
    ['a kind it never asks for', '*2\r\n'],
    ['a number reply', ':1\r\n'],
    ['a length that is no number', '$abc\r\n'],
    ['a length with a sign', '$+3\r\nabc\r\n'],
    ['a negative length other than none', '$-2\r\n'],
    ['an empty length', '$\r\n'],
    ['a bulk longer than the limit, before its bytes arrive', '$101\r\n'],
    ['an absurd length', '$99999999999999999999\r\n'],
    ['a bulk longer than it said', '$2\r\nabc\r\n'],
    ['a line that never ends', `+${'x'.repeat(600)}`],
  ])('refuses %s', (_what, wire) => {
    expect(() => push(reader(), wire)).toThrow(RespError)
  })

  it('holds no more than one reply it allows, and stays broken once it refused', () => {
    const r = reader()
    expect(() => push(r, '*1\r\n')).toThrow(RespError)
    expect(() => push(r, '+OK\r\n')).toThrow(RespError)
  })
})
