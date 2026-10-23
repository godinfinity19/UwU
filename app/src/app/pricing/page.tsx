import type { Metadata } from 'next'

import { PricingView } from './pricing-view'

export const metadata: Metadata = {
  title: 'Pricing — UwUMat9',
  description: 'Free during launch. The Business and Scale plans are shown so you can plan around them, and are marked not live until they are.',
}

export default function PricingPage() {
  return <PricingView />
}
