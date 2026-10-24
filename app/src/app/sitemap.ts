import type { MetadataRoute } from 'next'

import { sitemapEntries } from '@/lib/seo/crawlers'

/**
 * `/sitemap.xml` — the landing and every page under `app/(site)/`, from the
 * same list the middleware keeps on the apex, so a page added there is mapped
 * in the same commit. No `lastModified`: there is no honest date to give, and
 * a made-up one teaches a crawler to ignore the field.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapEntries()
}
