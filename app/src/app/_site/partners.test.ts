import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { ARABIC_LETTER } from '@/test/script'

import { BAND_LOGO_AREA, FEATURED_PARTNERS, PARTNER_CATEGORIES, PARTNERS, bandSize, partnersIn } from './partners'

/**
 * The partners the site names (ADR-123). Each promise is one a partner's reviewer checks, or one the law asks: the
 * three grants that ask for attribution lead, each partner has its own address on the page, every link goes to the
 * partner's own site, a logo is only an official file the project holds, every word is in both languages, and no
 * partner is said to work inside the product unless the privacy policy names it as a processor.
 */

const APP = fileURLToPath(new URL('../../..', import.meta.url))
const PRIVACY = readFileSync(join(APP, 'src/app/(site)/privacy/page.tsx'), 'utf8')

describe('the partners', () => {
  it('lead with the three grants whose terms ask for attribution, in the order the owner gave', () => {
    expect(FEATURED_PARTNERS.map((partner) => partner.id)).toEqual(['cartesia', 'rodin', 'elevenlabs'])
  })

  it('each have an address of their own on the page, never shared', () => {
    const ids = PARTNERS.map((partner) => partner.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]*$/)
  })

  it('link only to their own site, over HTTPS', () => {
    for (const partner of PARTNERS) {
      const url = new URL(partner.url)
      expect(url.protocol, partner.id).toBe('https:')
      expect(url.hostname.endsWith(partner.domain), partner.id).toBe(true)
    }
  })

  it('wear a logo only from a file the project holds, and their name in type until then', () => {
    for (const partner of PARTNERS) {
      if (partner.logo === null) continue
      expect(partner.logo.src, partner.id).toMatch(/^\/brand\/partners\/[a-z0-9-]+\.svg$/)
      const file = join(APP, 'public', partner.logo.src)
      expect(existsSync(file), partner.id).toBe(true)
      // drawn by the browser as a picture, a file that could run anything is refused
      expect(readFileSync(file, 'utf8'), partner.id).not.toMatch(/<script|<foreignObject|href=["'](?!#)|\son[a-z]+=|url\((?!["']?#)/i)
    }
  })

  it('weigh the same in the landing band: one area each, inside its slot', () => {
    for (const partner of PARTNERS) {
      if (partner.logo === null) continue
      const { width, height } = bandSize(partner.logo)
      expect(Math.abs(width * height - BAND_LOGO_AREA) / BAND_LOGO_AREA, partner.id).toBeLessThan(0.05)
      // the slot is 192 wide (`w-48`); a logo keeps 16 either side of it
      expect(width, partner.id).toBeLessThanOrEqual(160)
    }
  })

  it('say what they make and where they stand with us in both languages, one language each', () => {
    for (const partner of PARTNERS) {
      for (const words of [partner.makes, partner.withUs]) {
        expect(words.en.length, partner.id).toBeGreaterThan(20)
        expect(ARABIC_LETTER.test(words.en), partner.id).toBe(false)
        expect(ARABIC_LETTER.test(words.ar), partner.id).toBe(true)
      }
    }
  })

  it('are never said to work inside the product unless the privacy policy names them as a processor', () => {
    for (const partner of PARTNERS) {
      if (partner.standing !== 'inProduct') continue
      expect(PRIVACY.includes(partner.name), partner.id).toBe(true)
    }
  })
})

describe('the filter', () => {
  it('offers only categories some partner is in, and every partner is in one it offers', () => {
    for (const category of PARTNER_CATEGORIES) expect(partnersIn(category).length, category).toBeGreaterThan(0)
    for (const partner of PARTNERS) expect(PARTNER_CATEGORIES).toContain(partner.category)
  })

  it('shows every partner under "all", in the page order', () => {
    expect(partnersIn('all')).toEqual(PARTNERS)
  })
})
