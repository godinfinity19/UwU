import { describe, expect, it } from 'vitest'

import { SITE_PAGES } from '@/lib/site-paths'

import { SITE_ORIGIN, SITE_PATHS, isUnindexed, robotsFor, siteUrl, sitemapEntries } from './crawlers'

/** The file Next writes from `robotsFor` — the same serializer the route uses. */
async function robotsText(host: string): Promise<string> {
  const { resolveRobots } = await import('next/dist/build/webpack/loaders/metadata/resolve-route-data')
  return resolveRobots(robotsFor(host))
}

describe('robots.txt', () => {
  it('maps the apex: everything allowed but the endpoints, the sign-in return and invitations, and the sitemap named', async () => {
    const text = await robotsText('uwumat9.com')
    expect(text).toContain('User-Agent: *\nAllow: /\n')
    expect(text).toContain('Disallow: /api/\n')
    expect(text).toContain('Disallow: /auth/\n')
    expect(text).toContain('Disallow: /invite/\n')
    expect(text).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`)
    // No page of the site is behind a Disallow.
    for (const path of SITE_PATHS) {
      expect(text).not.toMatch(new RegExp(`^Disallow: ${path}$`, 'm'))
    }
  })

  it('closes the dashboard host and names no sitemap there', async () => {
    const text = await robotsText('dashboard.uwumat9.com')
    expect(text).toBe('User-Agent: *\nDisallow: /\n\n')
  })

  it('writes no training policy of its own — the zone owns that answer', async () => {
    for (const host of ['uwumat9.com', 'dashboard.uwumat9.com']) {
      const text = await robotsText(host)
      expect(text.toLowerCase()).not.toContain('content-signal')
      expect(text).not.toMatch(/GPTBot|ClaudeBot|Google-Extended|CCBot/)
    }
  })
})

describe('sitemap', () => {
  it('lists the landing and every public page, absolute, on the apex', () => {
    const urls = sitemapEntries().map((entry) => entry.url)
    expect(urls).toEqual([`${SITE_ORIGIN}/`, ...SITE_PAGES.map((path) => `${SITE_ORIGIN}${path}`)])
    expect(new Set(urls).size).toBe(urls.length)
  })

  it('makes an absolute address of a page', () => {
    expect(siteUrl('/')).toBe('https://uwumat9.com/')
    expect(siteUrl('/pricing')).toBe('https://uwumat9.com/pricing')
  })
})

describe('what stays out of an index', () => {
  it('keeps every response on the dashboard host out', () => {
    expect(isUnindexed('dashboard.uwumat9.com', '/login')).toBe(true)
    expect(isUnindexed('dashboard.uwumat9.com', '/overview')).toBe(true)
    expect(isUnindexed('dashboard.uwumat9.com', '/robots.txt')).toBe(true)
  })

  it('keeps an invitation out on any host — its path is a capability', () => {
    expect(isUnindexed('uwumat9.com', '/invite/abc123')).toBe(true)
    expect(isUnindexed('localhost:3000', '/invite/abc123')).toBe(true)
  })

  it('lets every page of the public site be indexed', () => {
    for (const path of SITE_PATHS) {
      expect(isUnindexed('uwumat9.com', path), path).toBe(false)
    }
  })
})
