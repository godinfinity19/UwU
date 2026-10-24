import type { MetadataRoute } from 'next'

import { SITE_PAGES, isDashboardHostName } from '@/lib/site-paths'

/**
 * What search engines and AI crawlers are told — `robots.txt`, the sitemap, and
 * which responses carry `X-Robots-Tag: noindex`.
 *
 * Who may TRAIN on the site is not decided here. Cloudflare's managed
 * `robots.txt` (the owner's AI-crawler settings on the zone) is prepended to
 * this file at the edge and already carries the `Content-Signal` line and the
 * training crawlers' `Disallow` (`docs/OWNER_TASKS.md` ب-١ / ب-٢). A second
 * policy written here would be a second answer to the owner's question, so this
 * file only maps the site.
 */

/**
 * The site's identity on the web. Canonical links, the sitemap and the
 * structured data resolve against this origin wherever the page was rendered
 * (a preview, localhost): a canonical link names where a page lives, not where
 * it was seen.
 */
export const SITE_ORIGIN = 'https://uwumat9.com'

/** A page of the public site. */
export type SitePath = '/' | (typeof SITE_PAGES)[number]

/** Every page of the public site, the landing first. */
export const SITE_PATHS: readonly SitePath[] = ['/', ...SITE_PAGES]

/** The absolute address of a public page. */
export function siteUrl(path: SitePath): string {
  return path === '/' ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path}`
}

/**
 * Prefixes on the apex that are not pages: endpoints (`/api/`), the sign-in
 * return (`/auth/`) and invitation links — a token in the path is a capability
 * and has no business in an index.
 */
const NOT_PAGES = ['/api/', '/auth/', '/invite/'] as const

/** `robots.txt` for the host that was asked: the apex maps its pages; the dashboard is an app behind a sign-in. */
export function robotsFor(host: string): MetadataRoute.Robots {
  if (isDashboardHostName(host)) {
    return { rules: { userAgent: '*', disallow: '/' } }
  }
  return {
    rules: { userAgent: '*', allow: '/', disallow: [...NOT_PAGES] },
    sitemap: `${SITE_ORIGIN}/sitemap.xml`,
  }
}

/** The sitemap: the landing and every page under `app/(site)/` — the list the middleware already keeps on the apex. */
export function sitemapEntries(): MetadataRoute.Sitemap {
  return SITE_PATHS.map((path) => ({ url: siteUrl(path) }))
}

/**
 * Responses no index should keep: everything on the dashboard host, and an
 * invitation on any host. Sent as a header by the middleware rather than a
 * `<meta>`, so it covers redirects, the 404 and files as well as pages.
 *
 * Not `Disallow` alone: a crawler that may not fetch a page cannot see that it
 * is not to be indexed, and Cloudflare's prepended `Allow: /` for every agent
 * outranks the dashboard's `Disallow: /` (the least restrictive of two equal
 * rules wins, RFC 9309 §2.2.2).
 */
export function isUnindexed(host: string, pathname: string): boolean {
  return isDashboardHostName(host) || pathname.startsWith('/invite/')
}

/** The header value for `isUnindexed` responses. */
export const UNINDEXED = 'noindex, nofollow'
