import { describe, expect, it } from 'vitest'

import { strictTarget } from './target'

const targetOf = (address: string): string | null => strictTarget(new URL(address))

describe('the path and query a forwarded request is signed for', () => {
  it('is what the visitor asked, when every proxy on the way writes it the same', () => {
    for (const target of [
      '/',
      '/overview',
      '/runs/r_1?tab=clips&q=a+b',
      "/a/!$&'()*+,;=:@~-._",
      '/caf%C3%A9/%2F%5Brun%5D?x=%7C',
    ]) {
      expect(targetOf(`https://dashboard.example.com${target}`)).toBe(target)
    }
  })

  it('writes as an escape what a proxy would escape, so the seal still fits what arrives', () => {
    expect(targetOf('https://h.example/a|b/[run]?q=a|b^c`{d}[]\\')).toBe(
      '/a%7Cb/%5Brun%5D?q=a%7Cb%5Ec%60%7Bd%7D%5B%5D%5C',
    )
    expect(targetOf('https://h.example/مصر?q=مصر')).toBe('/%D9%85%D8%B5%D8%B1?q=%D9%85%D8%B5%D8%B1')
  })

  it('stays itself when it is made strict twice', () => {
    const once = targetOf('https://h.example/a|b/[run]?q=%7C|"<>') as string
    expect(targetOf(`https://h.example${once}`)).toBe(once)
  })

  it('is nothing for a path a proxy may refuse or read as a host: the Worker answers it itself', () => {
    for (const path of ['/%', '/%zz', '/a%2', '//evil.example/x'])
      expect(targetOf(`https://h.example${path}`)).toBeNull()
  })

  it('takes a lone percent in the query, which no proxy reads', () => {
    expect(targetOf('https://h.example/search?q=100%')).toBe('/search?q=100%')
  })
})
