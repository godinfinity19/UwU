import { describe, expect, it } from 'vitest'

import { safeRedirectPath } from './safe-redirect'

const ALLOWED = ['/connections'] as const

describe('safeRedirectPath', () => {
  it('keeps an allow-listed path with its query and hash', () => {
    expect(safeRedirectPath('/connections/meta/select?step=2#top', ALLOWED)).toBe(
      '/connections/meta/select?step=2#top',
    )
    expect(safeRedirectPath('/connections', ALLOWED)).toBe('/connections')
  })

  it('returns null when there is nothing to follow', () => {
    expect(safeRedirectPath(null, ALLOWED)).toBeNull()
    expect(safeRedirectPath(undefined, ALLOWED)).toBeNull()
    expect(safeRedirectPath('', ALLOWED)).toBeNull()
  })

  it.each([
    ['an absolute URL', 'https://evil.example/connections'],
    ['a protocol-relative URL', '//evil.example/connections'],
    ['a backslash host', '/\\evil.example/connections'],
    ['a tab the parser strips into //', '/\t/evil.example/connections'],
    ['a newline the parser strips into //', '/\n/evil.example/connections'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a data: URL', 'data:text/html,<script>alert(1)</script>'],
    ['a relative path', 'connections'],
  ])('refuses %s', (_label, raw) => {
    expect(safeRedirectPath(raw, ALLOWED)).toBeNull()
  })

  it('matches the allow-list on whole path segments only', () => {
    expect(safeRedirectPath('/connections-evil', ALLOWED)).toBeNull()
    expect(safeRedirectPath('/connections@evil.example', ALLOWED)).toBeNull()
  })

  it('judges the path after the parser normalises it', () => {
    expect(safeRedirectPath('/connections/../settings', ALLOWED)).toBeNull()
    expect(safeRedirectPath('/elsewhere/../connections/x', ALLOWED)).toBe('/connections/x')
  })

  it('never returns something that leaves the origin, even for an allowed path', () => {
    const result = safeRedirectPath('/connections/meta/select', ALLOWED)
    expect(result).not.toBeNull()
    expect(new URL(result ?? '', 'https://dashboard.uwumat9.com').origin).toBe(
      'https://dashboard.uwumat9.com',
    )
  })
})
