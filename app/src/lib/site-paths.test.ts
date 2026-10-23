import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { APEX_ALLOWED, APEX_ENDPOINTS, MARKETING_ONLY_PATHS, SITE_PAGES } from './site-paths'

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

  it('allows nothing on the apex beyond the landing, the pages and those endpoints', () => {
    expect(APEX_ALLOWED.size).toBe(1 + SITE_PAGES.length + APEX_ENDPOINTS.length)
  })
})
