import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AboutPage from './page'

/**
 * The about page's "Start free" link is the deployment's sign-up page
 * (`accountLinks`, ADR-101): straight to the dashboard in production, as it
 * was before the development environment existed, and on the host that was
 * asked where one host serves both.
 */

afterEach(() => {
  vi.unstubAllEnvs()
})

/** The two versions of the prose the page hands to its reader. */
function prose(): string[] {
  const page = AboutPage() as ReactElement<{ children: ReactElement<{ en: string; ar: string }> }>
  const { en, ar } = page.props.children.props
  return [en, ar]
}

describe("the about page's sign-up link", () => {
  it('goes straight to the dashboard in production, in both languages', () => {
    vi.stubEnv('APP_URL', 'https://uwumat9.com')
    vi.stubEnv('DASHBOARD_URL', 'https://dashboard.uwumat9.com')
    for (const html of prose()) {
      expect(html).toContain('href="https://dashboard.uwumat9.com/signup"')
      expect(html).not.toContain('{signup}')
    }
  })

  it('is written into the markup as an attribute value, whatever the configured address holds', () => {
    vi.stubEnv('DASHBOARD_URL', 'https://example.test/"><script>x</script>$&')
    for (const html of prose()) {
      // `$&` stays itself (no replacement pattern), its `&` written as an entity
      expect(html).toContain('href="https://example.test/&quot;&gt;&lt;script&gt;x&lt;/script&gt;$&amp;/signup"')
      expect(html).not.toContain('<script>')
    }
  })

  it('stays on the host that was asked where one host serves both', () => {
    vi.stubEnv('APP_URL', '')
    vi.stubEnv('DASHBOARD_URL', '')
    for (const html of prose()) {
      expect(html).toContain('href="/signup"')
      expect(html).not.toContain('{signup}')
    }
  })
})
