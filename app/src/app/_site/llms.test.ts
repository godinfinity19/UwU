import { describe, expect, it } from 'vitest'

import { SITE_PATHS, siteUrl } from '@/lib/seo/crawlers'

import { LEGAL_NAME, SITE_META, SITE_URLS, siteCopy } from './content'
import { llmsText } from './llms'
import { SITE_PAGE_META } from './metadata'

/** `/llms.txt` may only say what the site says: these hold it to the page table and the copy. */
describe('llms.txt', () => {
  const text = llmsText()

  it('opens with the name and the search description, in the llmstxt.org shape', () => {
    expect(text.startsWith(`# UwUMat9\n\n> ${SITE_META.description}\n`)).toBe(true)
    expect(text).toContain(siteCopy('en').hero.lede)
  })

  it('links every public page with its title and its own line', () => {
    for (const path of SITE_PATHS) {
      const page = SITE_PAGE_META[path]
      expect(text).toContain(`- [${page.title}](${siteUrl(path)}): ${page.description}\n`)
    }
  })

  it('ends with how to reach the company', () => {
    expect(text).toContain(`- ${SITE_URLS.email} — ${LEGAL_NAME}`)
    expect(text.endsWith('\n')).toBe(true)
  })
})
