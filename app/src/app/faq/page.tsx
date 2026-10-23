import type { Metadata } from 'next'

import { FaqView } from './faq-view'

export const metadata: Metadata = {
  title: 'FAQ — UwUMat9',
  description: 'What UwUMat9 stores, how engine keys are protected, which engines work today, and what it costs.',
}

export default function FaqPage() {
  return <FaqView />
}
