import type { MetadataRoute } from 'next'

import { CLIP_FETCH_PATH, SITE_PAGES } from '@/lib/site-paths'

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

/**
 * Where the product's dashboard lives on the web, for the files that describe
 * the product to a crawler (`llms.txt`). A page's own buttons ask the
 * deployment instead (`accountLinks()`, `lib/urls.ts`).
 */
export const DASHBOARD_ORIGIN = 'https://dashboard.uwumat9.com'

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

const SITE_HOST = new URL(SITE_ORIGIN).host

/** A Host header as a bare name: lower case, without a port or the trailing dot of a fully qualified name. */
function hostName(host: string): string {
  return host.trim().toLowerCase().replace(/:\d*$/, '').replace(/\.$/, '')
}

/**
 * Whether a request's host is the site's own, with or without `www.`. Every
 * other host the app answers on — the dashboard, the development Worker, a
 * preview, a local run — shows the same pages and must stay out of an index,
 * so a new deployment is closed until this constant names it. A port or a
 * trailing dot does not make the site another host: closing the site by
 * mistake would take it out of search without a word (the Deploy workflow's
 * smoke asks the live site to be sure).
 */
function isSiteHost(host: string): boolean {
  const name = hostName(host)
  return name === SITE_HOST || name === `www.${SITE_HOST}`
}

/**
 * Meta's fetcher, as Meta's pages name the agent a hosted file must let in: the API refuses a file whose site keeps
 * `facebookexternalhit/1.1` out in its robots.txt (Facebook Reels publishing, read 2026-12-17).
 */
const META_FETCHER = 'facebookexternalhit'

/**
 * `robots.txt` for the host that was asked: the site maps its pages; every other host says there is nothing to crawl,
 * but for the addresses Meta's fetcher is handed to fetch a clip from (ADR-172). Its own group names that path alone,
 * and the longest matching path wins (RFC 9309 §2.2.2), so it may reach a clip's address and nothing else.
 */
export function robotsFor(host: string): MetadataRoute.Robots {
  if (!isSiteHost(host)) {
    return {
      rules: [
        { userAgent: META_FETCHER, allow: `${CLIP_FETCH_PATH}/`, disallow: '/' },
        { userAgent: '*', disallow: '/' },
      ],
    }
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
 * Responses no index should keep: everything on a host that is not the site's
 * own (the dashboard, the development Worker), and an invitation on any host.
 * Sent as a header by the middleware rather than a `<meta>`, so it covers
 * redirects, the 404 and files as well as pages.
 *
 * Not `Disallow` alone: a crawler that may not fetch a page cannot see that it
 * is not to be indexed, and Cloudflare's prepended `Allow: /` for every agent
 * outranks the dashboard's `Disallow: /` (the least restrictive of two equal
 * rules wins, RFC 9309 §2.2.2).
 */
export function isUnindexed(host: string, pathname: string): boolean {
  return !isSiteHost(host) || pathname.startsWith('/invite/')
}

/** The header value for `isUnindexed` responses. */
export const UNINDEXED = 'noindex, nofollow'
