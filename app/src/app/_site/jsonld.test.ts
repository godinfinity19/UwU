import { describe, expect, it } from 'vitest'

import { LOCALES } from '@/lib/i18n'
import { SITE_ORIGIN } from '@/lib/seo/crawlers'

import { LEGAL_NAME, SITE_URLS, siteCopy } from './content'
import { faqSections } from './faq'
import { faqJsonLd, landingJsonLd, serializeJsonLd, type JsonLdDocument } from './jsonld'

/**
 * Structured data is a claim a machine reads as fact. These hold it to the copy
 * the page shows, keep out what the site cannot source, and keep the element it
 * travels in closed.
 */

/** Every key anywhere in a JSON value. */
function keysIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysIn)
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, inner]) => [key, ...keysIn(inner)])
  }
  return []
}

/** Every string anywhere in a JSON value. */
function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(stringsIn)
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(stringsIn)
  return []
}

const documents: [string, JsonLdDocument][] = LOCALES.flatMap((locale) => [
  [`landing (${locale})`, landingJsonLd(locale)] as [string, JsonLdDocument],
  [`faq (${locale})`, faqJsonLd(locale)] as [string, JsonLdDocument],
])

describe('what the structured data claims', () => {
  it('names the company as the footer does, with the site’s own address', () => {
    const org = landingJsonLd('en')['@graph'].find((node) => node['@type'] === 'Organization')
    expect(org).toMatchObject({ name: 'UwUMat9', legalName: LEGAL_NAME, email: SITE_URLS.email, url: `${SITE_ORIGIN}/` })
    expect(siteCopy('en').footer.rights).toContain(LEGAL_NAME)
    expect(siteCopy('ar').footer.rights).toContain(LEGAL_NAME)
  })

  it('describes the product with the hero’s own words, in the visitor’s language', () => {
    for (const locale of LOCALES) {
      const product = landingJsonLd(locale)['@graph'].find((node) => node['@type'] === 'SoftwareApplication')
      expect(product).toMatchObject({ description: siteCopy(locale).hero.lede, inLanguage: locale })
    }
  })

  it('carries every question the FAQ page shows, in its order, with its answer', () => {
    for (const locale of LOCALES) {
      const page = faqJsonLd(locale)['@graph'][0]
      const shown = faqSections(locale).flatMap((section) => section.items)
      expect(page?.['@type']).toBe('FAQPage')
      expect(page && 'mainEntity' in page ? page.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]) : []).toEqual(shown.map((item) => [item.q, item.a]))
      expect(shown.length).toBeGreaterThan(5)
    }
  })

  it('claims no price, rating, review or profile the site cannot source', () => {
    for (const [name, document] of documents) {
      const keys = keysIn(document)
      for (const forbidden of ['offers', 'price', 'aggregateRating', 'review', 'sameAs']) {
        expect(keys, `${name}: ${forbidden}`).not.toContain(forbidden)
      }
    }
  })

  it('points every address at the apex', () => {
    for (const [name, document] of documents) {
      const addresses = stringsIn(document).filter((value) => value.startsWith('http'))
      expect(addresses.length, name).toBeGreaterThan(0)
      for (const address of addresses.filter((value) => value !== 'https://schema.org')) {
        expect(address.startsWith(`${SITE_ORIGIN}/`), `${name}: ${address}`).toBe(true)
      }
    }
  })
})

describe('the element it travels in', () => {
  const hostile: JsonLdDocument = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'FAQPage',
        '@id': 'x',
        url: 'x',
        inLanguage: 'en',
        isPartOf: { '@id': 'y' },
        mainEntity: [{ '@type': 'Question', name: '</script><script>alert(1)</script>', acceptedAnswer: { '@type': 'Answer', text: 'a & b <!-- c --> \u2028 \u2029' } }],
      },
    ],
  }

  it('cannot be closed or commented by anything in the copy', () => {
    const text = serializeJsonLd(hostile)
    expect(text).not.toMatch(/[<>&\u2028\u2029]/)
  })

  it('still reads back as the same data', () => {
    expect(JSON.parse(serializeJsonLd(hostile))).toEqual(hostile)
    for (const [, document] of documents) expect(JSON.parse(serializeJsonLd(document))).toEqual(document)
  })
})
