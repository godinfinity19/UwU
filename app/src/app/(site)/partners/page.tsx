import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'

import { PartnersView } from './partners-view'

export const metadata: Metadata = sitePageMetadata('/partners')

/** Who supports UwUMat9 and how, and the partners we would like to hear from (ADR-123). */
export default function PartnersPage() {
  return <PartnersView />
}
