import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'

import { HowItWorksView } from './how-it-works-view'

export const metadata: Metadata = sitePageMetadata('/how-it-works')

export default function HowItWorksPage() {
  return <HowItWorksView />
}
