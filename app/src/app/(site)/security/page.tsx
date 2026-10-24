import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'

import { SecurityView } from './security-view'

export const metadata: Metadata = sitePageMetadata('/security')

export default function SecurityPage() {
  return <SecurityView />
}
