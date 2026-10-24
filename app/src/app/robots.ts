import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'

import { robotsFor } from '@/lib/seo/crawlers'

/**
 * `/robots.txt`, answered by each host for itself — the apex maps its pages,
 * the dashboard says there is nothing to crawl (`lib/seo/crawlers.ts`). Reading
 * the host makes this per request, which on the Worker every response already is.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  return robotsFor((await headers()).get('host') ?? '')
}
