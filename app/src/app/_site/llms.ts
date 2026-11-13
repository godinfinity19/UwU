import { DASHBOARD_ORIGIN, SITE_PATHS, siteUrl } from '@/lib/seo/crawlers';

import { LEGAL_NAME, SITE_META, SITE_URLS, siteCopy } from './content';
import { SITE_NAME, SITE_PAGE_META } from './metadata';

/**
 * `/llms.txt` — a plain-text summary of the site for AI crawlers, in the
 * community format of llmstxt.org: a title, a one-line summary, a paragraph,
 * then the pages as links with their one line each.
 *
 * A convention, not a standard: Google has said it does not read it, and
 * crawlers fetch it rarely (docs/ISREADY_SPEC.md S7). It is here because it
 * costs nothing to keep true — every line is a sentence the site already says:
 * the search description, the hero's lede (engine names composed from the
 * registry, ADR-058), and the page table `sitePageMetadata` reads.
 */
export function llmsText(): string {
  const pages = SITE_PATHS.map((path) => `- [${SITE_PAGE_META[path].title}](${siteUrl(path)}): ${SITE_PAGE_META[path].description}`);
  return [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_META.description}`,
    '',
    siteCopy('en').hero.lede,
    '',
    '## Pages',
    '',
    ...pages,
    '',
    '## Product',
    '',
    `- [Create an account](${DASHBOARD_ORIGIN}/signup)`,
    `- [Sign in](${DASHBOARD_ORIGIN}/login)`,
    '',
    '## Contact',
    '',
    `- ${SITE_URLS.email} — ${LEGAL_NAME}`,
    '',
  ].join('\n');
}
