import type { Metadata } from 'next'

import { JsonLd } from '@/app/_site/JsonLdScript'
import { faqJsonLd } from '@/app/_site/jsonld'
import { sitePageMetadata } from '@/app/_site/metadata'
import { readLocale } from '@/lib/locale-server'

import { FaqView } from './faq-view'

export const metadata: Metadata = sitePageMetadata('/faq')

/** The questions, and the same questions as structured data — in the visitor's language, from one list. */
export default async function FaqPage() {
  return (
    <>
      <JsonLd data={faqJsonLd(await readLocale())} />
      <FaqView />
    </>
  )
}
