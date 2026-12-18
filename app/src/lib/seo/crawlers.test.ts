import { describe, expect, it } from 'vitest'

import { CLIP_FETCH_PATH, SITE_PAGES } from '@/lib/site-paths'

import { SITE_ORIGIN, SITE_PATHS, isUnindexed, robotsFor, siteUrl, sitemapEntries } from './crawlers'

/** `robots.txt` on a host that is not the site: Meta's fetcher may reach a clip's address there, nothing else may reach anything. */
const CLOSED = `User-Agent: facebookexternalhit\nAllow: ${CLIP_FETCH_PATH}/\nDisallow: /\n\nUser-Agent: *\nDisallow: /\n\n`

/** The file Next writes from `robotsFor` — the same serializer the route uses. */
async function robotsText(host: string): Promise<string> {
  const { resolveRobots } = await import('next/dist/build/webpack/loaders/metadata/resolve-route-data')
  return resolveRobots(robotsFor(host))
}

/** Hosts the app can answer on that are not the site: the development Worker, a look-alike, a local run. */
const NOT_THE_SITE = [
  'uwumat9-app-dev.example.workers.dev',
  'uwumat9.com.example.net',
  'notuwumat9.com',
  'uwumat9.co',
  'dashboard.uwumat9.com:443',
  'localhost:3000',
  '127.0.0.1:8787',
] as const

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
    expect(text).toBe(CLOSED)
  })

  it('closes every host that is not the site: a development deployment, a look-alike, a local run', async () => {
    for (const host of NOT_THE_SITE) {
      expect(await robotsText(host), host).toBe(CLOSED)
    }
  })

  /**
   * Meta's pages (read 2026-12-17): the API refuses a hosted file whose site keeps `facebookexternalhit/1.1` out in its
   * robots.txt. Its group names the clip addresses alone, and the longest path wins (RFC 9309), so Meta's fetcher may
   * reach a clip it was handed and nothing else, and every other crawler still nothing.
   */
  it('lets Meta’s fetcher reach the addresses it fetches a clip from on a host that is not the site, and nothing else', async () => {
    const text = await robotsText('dashboard.uwumat9.com')
    expect(text).toContain(`User-Agent: facebookexternalhit\nAllow: ${CLIP_FETCH_PATH}/\nDisallow: /\n`)
    expect(text).toContain('User-Agent: *\nDisallow: /\n')
    expect(text.match(/^Allow:/gm)).toHaveLength(1)
  })

  it('maps the site under www too, whatever the case of the host', async () => {
    for (const host of ['www.uwumat9.com', 'UwUMat9.com']) {
      expect(await robotsText(host), host).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`)
    }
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

  it('lets the site be indexed under www too, whatever the case of the host', () => {
    expect(isUnindexed('www.uwumat9.com', '/')).toBe(false)
    expect(isUnindexed('UwUMat9.com', '/pricing')).toBe(false)
  })

  it('does not take the site for another host because of a port or a trailing dot', () => {
    for (const host of ['uwumat9.com:443', 'uwumat9.com:', 'uwumat9.com.', 'UWUMAT9.COM.:443', ' uwumat9.com ']) {
      expect(isUnindexed(host, '/'), host).toBe(false)
    }
  })

  it('keeps a request with no host out: it is not the site', () => {
    expect(isUnindexed('', '/')).toBe(true)
  })

  it('keeps every host that is not the site out, page by page: a copy of the site must never compete with it', () => {
    for (const host of NOT_THE_SITE) {
      for (const path of [...SITE_PATHS, '/login', '/overview']) {
        expect(isUnindexed(host, path), `${host}${path}`).toBe(true)
      }
    }
  })
})
