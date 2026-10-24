import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'

import { LegalView } from './legal-view'

export const metadata: Metadata = sitePageMetadata('/legal')

export default function LegalPage() {
  return <LegalView />
}
