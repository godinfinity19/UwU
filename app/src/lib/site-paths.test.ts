import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { APEX_ALLOWED, APEX_ENDPOINTS, CRAWLER_FILES, MARKETING_ONLY_PATHS, SITE_PAGES, isDashboardHostName } from './site-paths'

/**
 * The middleware decides hosts from these lists; the pages live in folders. A
 * page added under `app/(site)/` and missing here is redirected away from the
 * only host that serves it — and nothing else would say so.
 */

const APP = resolve(__dirname, '../app')
const SITE = join(APP, '(site)')

const sitePageFolders = (): string[] =>
  readdirSync(SITE, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(SITE, entry.name, 'page.tsx')))
    .map((entry) => `/${entry.name}`)
    .sort()

describe('site paths', () => {
  it('lists exactly the pages under app/(site)/', () => {
    expect([...SITE_PAGES].sort()).toEqual(sitePageFolders())
  })

  it('names no path the dashboard or the sign-in pages already serve — one app, one tree of routes', () => {
    // `(site)/workflows` once sat beside `(dashboard)/workflows`; route groups share one URL space, so the
    // dev server answered both with a 500 and `next build` refuses to finish (ISSUES `ME-33`).
    const taken = ['(dashboard)', '(auth)'].flatMap((group) =>
      readdirSync(join(APP, group), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
        .map((entry) => `/${entry.name}`),
    )
    expect(SITE_PAGES.filter((path) => taken.includes(path))).toEqual([])
  })

  it('keeps the landing and every public page on the apex, and sends the pages back from the dashboard', () => {
    expect(existsSync(join(SITE, 'page.tsx'))).toBe(true)
    expect(APEX_ALLOWED.has('/')).toBe(true)
    for (const path of SITE_PAGES) {
      expect(APEX_ALLOWED.has(path), path).toBe(true)
      expect(MARKETING_ONLY_PATHS.has(path), path).toBe(true)
    }
    // The dashboard host turns "/" into the overview instead.
    expect(MARKETING_ONLY_PATHS.has('/')).toBe(false)
  })

  it('names only endpoints that exist', () => {
    for (const path of APEX_ENDPOINTS) {
      expect(existsSync(join(APP, path, 'route.ts')), path).toBe(true)
    }
  })

  it('names only crawler files that exist — a metadata file or a route', () => {
    // `/robots.txt` is `app/robots.ts` and `/sitemap.xml` is `app/sitemap.ts` (Next's metadata
    // routes); `/llms.txt` is an ordinary route, `app/llms.txt/route.ts`.
    for (const path of CRAWLER_FILES) {
      const metadataFile = join(APP, `${path.slice(1).replace(/\.(txt|xml)$/, '')}.ts`)
      const route = join(APP, path, 'route.ts')
      expect(existsSync(metadataFile) || existsSync(route), path).toBe(true)
      expect(APEX_ALLOWED.has(path), path).toBe(true)
    }
    // Every host answers its own robots.txt; only the apex has pages to describe.
    expect(MARKETING_ONLY_PATHS.has('/robots.txt')).toBe(false)
    expect(MARKETING_ONLY_PATHS.has('/sitemap.xml')).toBe(true)
    expect(MARKETING_ONLY_PATHS.has('/llms.txt')).toBe(true)
  })

  it('allows nothing on the apex beyond the landing, the pages, those endpoints and the crawler files', () => {
    expect(APEX_ALLOWED.size).toBe(1 + SITE_PAGES.length + APEX_ENDPOINTS.length + CRAWLER_FILES.length)
  })

  it('tells the dashboard host by its prefix, whatever the case', () => {
    expect(isDashboardHostName('dashboard.uwumat9.com')).toBe(true)
    expect(isDashboardHostName('Dashboard.UwUMat9.com')).toBe(true)
    expect(isDashboardHostName('dashboard.localhost:3000')).toBe(true)
    expect(isDashboardHostName('uwumat9.com')).toBe(false)
    expect(isDashboardHostName('localhost:3100')).toBe(false)
    expect(isDashboardHostName('notdashboard.uwumat9.com')).toBe(false)
  })
})
