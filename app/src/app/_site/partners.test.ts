import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { BAND_LOGO_AREA, FEATURED_PARTNERS, PARTNERS, WALL_LOGO_AREA, bandSize, wallSize } from './partners'

/**
 * The partners the site names (ADR-123, ADR-125). Each promise is one a partner's reviewer checks, or one the owner
 * asked for: the three grants that ask for attribution lead, each partner has its own address on the page, every link
 * goes to the partner's own site, every partner wears its official logo and never its name set in type, every logo
 * weighs the same as the others wherever it is drawn, and no partner is said to work inside the product unless the
 * privacy policy names it as a processor.
 */

const APP = fileURLToPath(new URL('../../..', import.meta.url))
const PRIVACY = ['page.tsx', 'data-home.ts'].map((file) => readFileSync(join(APP, 'src/app/(site)/privacy', file), 'utf8')).join('\n')
const fileOf = (src: string): string => join(APP, 'public', src)

/** A logo file's own proportions: an SVG's viewBox, a PNG's header. */
function drawnBox(file: string): { width: number; height: number } {
  if (file.endsWith('.png')) {
    const bytes = readFileSync(file)
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  }
  const box = /viewBox="([^"]+)"/.exec(readFileSync(file, 'utf8'))?.[1]?.trim().split(/[\s,]+/).map(Number) ?? []
  if (box.length !== 4) throw new Error(`${file} has no viewBox`)
  return { width: box[2] ?? 0, height: box[3] ?? 0 }
}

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

  it('each wear their official logo from a file the project holds, never their name set in type', () => {
    for (const partner of PARTNERS) {
      expect(partner.logo, partner.id).toBeTruthy()
      expect(partner.logo.src, partner.id).toMatch(/^\/brand\/partners\/[a-z0-9-]+\.(svg|png)$/)
      const file = fileOf(partner.logo.src)
      expect(existsSync(file), partner.id).toBe(true)
      if (file.endsWith('.png')) {
        expect(readFileSync(file).subarray(0, 8).toString('hex'), partner.id).toBe('89504e470d0a1a0a')
        continue
      }
      // drawn by the browser as a picture, a file that could run anything is refused
      expect(readFileSync(file, 'utf8'), partner.id).not.toMatch(/<script|<foreignObject|href=["'](?!#)|\son[a-z]+=|url\((?!["']?#)/i)
    }
  })

  it('are sized from the proportions of their own file, so a logo is never stretched', () => {
    for (const partner of PARTNERS) {
      const box = drawnBox(fileOf(partner.logo.src))
      const ratio = box.width / box.height
      expect(Math.abs(partner.logo.width / partner.logo.height - ratio) / ratio, partner.id).toBeLessThan(0.01)
    }
  })

  it('say when their only file is white, so the light page draws it in ink and it never vanishes', async () => {
    for (const partner of PARTNERS) {
      const file = fileOf(partner.logo.src)
      if (!file.endsWith('.png')) continue
      const { data } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      let opaque = 0
      let white = 0
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i + 3] ?? 0) <= 128) continue
        opaque += 1
        if ((data[i] ?? 0) > 240 && (data[i + 1] ?? 0) > 240 && (data[i + 2] ?? 0) > 240) white += 1
      }
      expect(partner.logo.white === true, partner.id).toBe(white / opaque > 0.95)
    }
  })

  it('weigh the same in the landing band: one area each, inside its slot', () => {
    for (const partner of PARTNERS) {
      const { width, height } = bandSize(partner.logo)
      expect(Math.abs(width * height - BAND_LOGO_AREA) / BAND_LOGO_AREA, partner.id).toBeLessThan(0.05)
      // the slot is 192 wide (`w-48`); a logo keeps 16 either side of it
      expect(width, partner.id).toBeLessThanOrEqual(160)
    }
  })

  it('weigh the same on the partners page: one area each, with air around it in its cell', () => {
    for (const partner of PARTNERS) {
      const { width, height } = wallSize(partner.logo)
      expect(Math.abs(width * height - WALL_LOGO_AREA) / WALL_LOGO_AREA, partner.id).toBeLessThan(0.05)
      // a cell is about 290 wide from `lg` (the 1180 column in four) and its logo row 64 high
      expect(width, partner.id).toBeLessThanOrEqual(190)
      expect(height, partner.id).toBeLessThanOrEqual(40)
    }
  })

  it('are never said to work inside the product unless the privacy policy names them as a processor', () => {
    for (const partner of PARTNERS) {
      if (partner.standing !== 'inProduct') continue
      expect(PRIVACY.includes(partner.name), partner.id).toBe(true)
    }
  })
})
