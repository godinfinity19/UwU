import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'

import { ManagedServersView } from './managed-servers-view'

export const metadata: Metadata = sitePageMetadata('/managed-servers')

export default function ManagedServersPage() {
  return <ManagedServersView />
}
