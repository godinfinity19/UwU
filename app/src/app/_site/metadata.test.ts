import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { SITE_PATHS } from '@/lib/seo/crawlers'
import { SITE_PAGES } from '@/lib/site-paths'

import { SITE_META, siteCopy } from './content'
import { SHARE_IMAGE, SITE_PAGE_META, sitePageMetadata } from './metadata'

/**
 * Next merges metadata one key deep, so a page that set only a title shared the
 * landing's Open Graph card. These hold every public page to the one table and
 * the table to a complete card.
 */

const APP = resolve(__dirname, '..')
const SITE = join(APP, '(site)')

/** Width and height from a JPEG's start-of-frame segment (baseline, extended or progressive). */
function jpegSize(bytes: Buffer): [number, number] | null {
  let at = 2 // past the start-of-image marker
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0
    if (marker >= 0xc0 && marker <= 0xc2) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]
    at += 2 + bytes.readUInt16BE(at + 2)
  }
  return null
}

describe('a public page’s metadata', () => {
  const meta = sitePageMetadata('/pricing')

  it('names its own canonical address and its own card', () => {
    expect(meta.alternates?.canonical).toBe('/pricing')
    expect(meta.title).toBe(SITE_PAGE_META['/pricing'].title)
    expect(meta.openGraph).toMatchObject({ url: '/pricing', title: SITE_PAGE_META['/pricing'].title, description: SITE_PAGE_META['/pricing'].description, siteName: 'UwUMat9' })
    expect(meta.twitter).toMatchObject({ card: 'summary_large_image', title: SITE_PAGE_META['/pricing'].title })
  })

  it('carries the share image on every card', () => {
    expect(meta.openGraph?.images).toEqual([SHARE_IMAGE])
    expect(meta.twitter?.images).toEqual([SHARE_IMAGE.url])
  })

  it('gives the landing its search description and its shorter share line', () => {
    const landing = sitePageMetadata('/')
    expect(landing.description).toBe(SITE_META.description)
    expect(landing.openGraph?.description).toBe(SITE_META.ogDescription)
    expect(landing.twitter?.description).toBe(SITE_META.ogDescription)
  })

  it('is distinct on every page — no two pages share a title or a description', () => {
    const rows = SITE_PATHS.map((path) => SITE_PAGE_META[path])
    expect(new Set(rows.map((row) => row.title)).size).toBe(rows.length)
    expect(new Set(rows.map((row) => row.description)).size).toBe(rows.length)
    for (const row of rows) expect(row.description.length, row.title).toBeLessThanOrEqual(200)
  })
})

describe('the share image', () => {
  it('exists in public/ at the size the tags declare, small enough for WhatsApp to show', () => {
    const file = join(APP, '../../public', SHARE_IMAGE.url)
    expect(existsSync(file)).toBe(true)
    const jpeg = readFileSync(file)
    expect(jpegSize(jpeg)).toEqual([SHARE_IMAGE.width, SHARE_IMAGE.height])
    expect(jpeg.length).toBeLessThan(300 * 1024)
  })

  it('still says what the hero says — when this fails, redraw public/brand/og.jpg', () => {
    expect(siteCopy('en').hero.eyebrow).toBe('The automation broker')
    expect(siteCopy('en').hero.title).toEqual(['Connect an engine.', 'Install a workflow. Watch it run.'])
    expect(siteCopy('ar').hero.eyebrow).toBe('سمسار الأتمتة')
  })
})

describe('every public page', () => {
  it('takes its metadata from its own row of the table', () => {
    for (const path of ['/', ...SITE_PAGES] as const) {
      const file = join(SITE, path === '/' ? '' : path.slice(1), 'page.tsx')
      expect(readFileSync(file, 'utf8'), file).toContain(`export const metadata: Metadata = sitePageMetadata('${path}')`)
    }
  })
})
