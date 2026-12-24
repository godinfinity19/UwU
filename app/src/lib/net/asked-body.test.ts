import { describe, expect, it } from 'vitest'

import { readAsked } from './asked-body'

/** What a page's own request asks, as an object each server function reads for itself (ADR-169). */

const sent = (body: string): Request => new Request('https://dashboard.shop.example.com/api/x', { method: 'POST', body })

describe('what a page asked', () => {
  it('is the object it sent, members unread', async () => {
    expect(await readAsked(sent('{"file":{"name":"a.mp4"},"cursor":null}'), 64)).toEqual({ file: { name: 'a.mp4' }, cursor: null })
  })

  it.each([
    ['nothing', ''],
    ['words', '"find"'],
    ['a list', '[]'],
    ['null', 'null'],
    ['a body cut off', '{"file":'],
    ['more than it may send', `{"file":"${'a'.repeat(64)}"}`],
  ])('is nothing when it sent %s', async (_what, body) => {
    expect(await readAsked(sent(body), 64)).toBeNull()
  })
})
