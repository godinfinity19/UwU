import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'
import { FeaturesView } from './features-view'

export const metadata: Metadata = sitePageMetadata('/features')

export default function FeaturesPage() {
  return <FeaturesView />
}
