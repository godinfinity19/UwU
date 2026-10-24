import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'

import { CatalogueView } from './catalogue-view'

export const metadata: Metadata = sitePageMetadata('/catalogue')

export default function CataloguePage() {
  return <CatalogueView />
}
