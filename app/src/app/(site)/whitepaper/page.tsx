import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'

import { WhitepaperView } from './whitepaper-view'

export const metadata: Metadata = sitePageMetadata('/whitepaper')

export default function WhitepaperPage() {
  return <WhitepaperView />
}
