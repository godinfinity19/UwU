import type { Metadata } from 'next'

import { FeaturesView } from './features-view'

export const metadata: Metadata = {
  title: 'Features — UwUMat9',
  description: 'Engines, workflows, managed servers and the security model of the UwUMat9 automation broker — each marked built or Soon.',
}

export default function FeaturesPage() {
  return <FeaturesView />
}
