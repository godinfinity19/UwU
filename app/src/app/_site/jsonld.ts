import type { Locale } from '@/lib/i18n';
import { SITE_ORIGIN, siteUrl } from '@/lib/seo/crawlers';

import { LEGAL_NAME, SITE_URLS, siteCopy } from './content';
import { faqSections } from './faq';
import { SITE_NAME } from './metadata';

/**
 * Structured data (schema.org JSON-LD): the facts a search engine or a model
 * would otherwise have to infer from prose — who makes UwUMat9, what it is, and
 * what the FAQ answers.
 *
 * Every value comes from the copy the page shows (`content.ts`), in the
 * visitor's language. What the site cannot source is absent rather than
 * approximated: no price (nothing is sold yet — `content.test.ts`), no rating
 * or review, no `sameAs` profile nobody has confirmed. Structured data that
 * overstates is a machine-readable claim, and the one a reviewer checks first.
 */

type Ref = { readonly '@id': string };

type OrganizationNode = {
  readonly '@type': 'Organization';
  readonly '@id': string;
  readonly name: string;
  readonly legalName: string;
  readonly url: string;
  readonly logo: string;
  readonly email: string;
  readonly contactPoint: {
    readonly '@type': 'ContactPoint';
    readonly contactType: 'customer support';
    readonly email: string;
    readonly availableLanguage: readonly string[];
  };
};

type WebSiteNode = {
  readonly '@type': 'WebSite';
  readonly '@id': string;
  readonly name: string;
  readonly url: string;
  readonly inLanguage: readonly string[];
  readonly publisher: Ref;
};

type SoftwareApplicationNode = {
  readonly '@type': 'SoftwareApplication';
  readonly '@id': string;
  readonly name: string;
  readonly url: string;
  readonly applicationCategory: 'BusinessApplication';
  readonly operatingSystem: 'Web';
  readonly description: string;
  readonly inLanguage: Locale;
  readonly publisher: Ref;
};

type QuestionNode = {
  readonly '@type': 'Question';
  readonly name: string;
  readonly acceptedAnswer: { readonly '@type': 'Answer'; readonly text: string };
};

type FaqPageNode = {
  readonly '@type': 'FAQPage';
  readonly '@id': string;
  readonly url: string;
  readonly inLanguage: Locale;
  readonly isPartOf: Ref;
  readonly mainEntity: readonly QuestionNode[];
};

export type JsonLdNode = OrganizationNode | WebSiteNode | SoftwareApplicationNode | FaqPageNode;

export type JsonLdDocument = { readonly '@context': 'https://schema.org'; readonly '@graph': readonly JsonLdNode[] };

const ORGANIZATION_ID = `${SITE_ORIGIN}/#organization`;
const WEBSITE_ID = `${SITE_ORIGIN}/#website`;

function organization(): OrganizationNode {
  return {
    '@type': 'Organization',
    '@id': ORGANIZATION_ID,
    name: SITE_NAME,
    legalName: LEGAL_NAME,
    url: siteUrl('/'),
    logo: `${SITE_ORIGIN}/brand/logo.png`,
    email: SITE_URLS.email,
    contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: SITE_URLS.email, availableLanguage: ['English', 'Arabic'] },
  };
}

function website(): WebSiteNode {
  return { '@type': 'WebSite', '@id': WEBSITE_ID, name: SITE_NAME, url: siteUrl('/'), inLanguage: ['en', 'ar'], publisher: { '@id': ORGANIZATION_ID } };
}

/** The landing: who makes UwUMat9, the site, and the product — described by the hero's own lede. */
export function landingJsonLd(locale: Locale): JsonLdDocument {
  const product: SoftwareApplicationNode = {
    '@type': 'SoftwareApplication',
    '@id': `${SITE_ORIGIN}/#software`,
    name: SITE_NAME,
    url: siteUrl('/'),
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    description: siteCopy(locale).hero.lede,
    inLanguage: locale,
    publisher: { '@id': ORGANIZATION_ID },
  };
  return { '@context': 'https://schema.org', '@graph': [organization(), website(), product] };
}

/** The FAQ page: every question it shows, in the order it shows them. */
export function faqJsonLd(locale: Locale): JsonLdDocument {
  const page: FaqPageNode = {
    '@type': 'FAQPage',
    '@id': `${siteUrl('/faq')}#faq`,
    url: siteUrl('/faq'),
    inLanguage: locale,
    isPartOf: { '@id': WEBSITE_ID },
    mainEntity: faqSections(locale).flatMap((section) =>
      section.items.map((item): QuestionNode => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
    ),
  };
  return { '@context': 'https://schema.org', '@graph': [page] };
}

/**
 * Inside a `<script>` element the HTML parser ends the element at the first
 * `</script` whatever JSON thinks; `<`, `>` and `&` are written as JSON escapes
 * so no string can close it or open a comment, and U+2028/2029 because they end
 * a line in older JavaScript parsers.
 */
const SCRIPT_UNSAFE = /[<>&\u2028\u2029]/g;
const SCRIPT_ESCAPES = new Map([
  ['<', '\\u003c'],
  ['>', '\\u003e'],
  ['&', '\\u0026'],
  ['\u2028', '\\u2028'],
  ['\u2029', '\\u2029'],
]);

/** JSON for a `<script type="application/ld+json">`, safe to place in HTML. */
export function serializeJsonLd(document: JsonLdDocument): string {
  return JSON.stringify(document).replace(SCRIPT_UNSAFE, (character) => SCRIPT_ESCAPES.get(character) ?? character);
}
