import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'

import { CommunityView } from './community-view'

export const metadata: Metadata = sitePageMetadata('/community')

export default function CommunityPage() {
  return <CommunityView />
}
