import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'
import { PricingView } from './pricing-view'

export const metadata: Metadata = sitePageMetadata('/pricing')

export default function PricingPage() {
  return <PricingView />
}
