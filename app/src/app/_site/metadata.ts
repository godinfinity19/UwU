import type { Metadata } from 'next';

import type { SitePath } from '@/lib/seo/crawlers';

import { SITE_META } from './content';

/**
 * What each public page tells a search engine, a link preview and an AI
 * crawler: its title, description, canonical address and share card.
 *
 * One table and one function, because Next merges metadata one key deep — a
 * page that declares `openGraph` replaces the layout's whole `openGraph`, and a
 * page that declares none inherits the LANDING's title. Every page shared from
 * the site used to unfurl as "UwUMat9 — The automation broker" with no picture.
 * The table is also where `/llms.txt` reads each page's line, so the words a
 * crawler sees are reviewed in one place.
 *
 * The canonical lives here and never in a layout: a canonical inherited by
 * every page would point the 404 and the dashboard at the landing.
 */

export const SITE_NAME = 'UwUMat9';

/**
 * The card a link to the site unfurls into (WhatsApp, LinkedIn, X, Slack):
 * `public/brand/og.jpg`, 1200×630, 66 kB — under the ~300 kB past which
 * WhatsApp shows no picture. `npm run og:card` draws it in Chromium from
 * `scripts/og-card/card.html`: the hero's own words, the logomark and the
 * mascot on the sky field, in IBM Plex Sans Arabic — and in English only, like
 * the metadata it travels with (ADR-079). `metadata.test.ts` fails when the
 * card's words leave the hero's or an Arabic letter enters them.
 */
export const SHARE_IMAGE = {
  url: '/brand/og.jpg',
  width: 1200,
  height: 630,
  alt: `${SITE_META.title}. ${SITE_META.ogDescription}`,
} as const;

/** The Open Graph fields every page shares; the root layout's default for pages that set none. */
export const OPEN_GRAPH_BASE = {
  type: 'website',
  siteName: SITE_NAME,
  // The apex is indexed in English; the same address serves Arabic to an Arabic visitor (ISSUES `PRD-14`).
  locale: 'en_US',
  alternateLocale: ['ar_EG'],
  images: [SHARE_IMAGE],
} satisfies NonNullable<Metadata['openGraph']>;

export const TWITTER_BASE = { card: 'summary_large_image', images: [SHARE_IMAGE.url] } satisfies NonNullable<Metadata['twitter']>;

export type SitePageMeta = {
  readonly title: string;
  readonly description: string;
  /** a shorter line for the share card, when the description is written for a search result */
  readonly shareDescription?: string;
};

/** Every public page's words for search and sharing — a `Record`, so a page missing here does not compile. */
export const SITE_PAGE_META: Readonly<Record<SitePath, SitePageMeta>> = {
  '/': { title: SITE_META.title, description: SITE_META.description, shareDescription: SITE_META.ogDescription },
  '/about': {
    title: 'About — UwUMat9',
    description: 'UwUMat9 is built by UwU Technologies LLC: the automation control plane that builds, installs and watches workflows for businesses that would rather not write them.',
  },
  '/aup': {
    title: 'Acceptable Use Policy — UwUMat9',
    description: 'What is permitted and what is prohibited when using UwUMat9, and how to report misuse.',
  },
  '/careers': {
    title: 'Careers — UwUMat9',
    description: 'UwU Technologies LLC is a one-person company today, with no open roles. How to reach us anyway.',
  },
  '/community': {
    title: 'Support & Community — UwUMat9',
    description: 'How to get help with UwUMat9 today, and the help centre and Discord community that are coming.',
  },
  '/contact': {
    title: 'Contact — UwUMat9',
    description: 'Reach UwUMat9 at Support@UwUMat9.com for support, managed servers, custom workflows, partnerships and data deletion.',
  },
  '/cookies': {
    title: 'Cookie Policy — UwUMat9',
    description: 'Which cookies UwUMat9 sets, why each one is needed, and how long it lasts. No advertising or tracking cookies.',
  },
  '/data-deletion': {
    title: 'Data Deletion — UwUMat9',
    description: 'What you can delete yourself in UwUMat9, what we delete on request, and how to ask.',
  },
  '/faq': {
    title: 'FAQ — UwUMat9',
    description: 'What UwUMat9 stores, how engine keys are protected, which engines work today, and what it costs.',
  },
  '/features': {
    title: 'Product — UwUMat9',
    description: 'What the UwUMat9 control plane does: engines behind one panel, a workflow catalogue, managed servers and its security model, each marked built or Soon.',
  },
  '/how-it-works': {
    title: 'How It Works — UwUMat9',
    description: 'Connect an engine, install a workflow, watch it run: the three steps, the two ways to run them, and an example workspace.',
  },
  '/legal': {
    title: 'Legal Centre — UwUMat9',
    description: 'Every UwUMat9 policy in one place: terms, privacy, cookies, refunds, acceptable use and data deletion.',
  },
  '/partners': {
    title: 'Partners — UwUMat9',
    description: 'The companies that support UwUMat9 through their startup programs, where each stands with the product, and the partners we would like to hear from.',
  },
  '/pricing': {
    title: 'Pricing — UwUMat9',
    description: 'Free during launch. The Business and Scale plans are shown so you can plan around them, and are marked not live until they are.',
  },
  '/privacy': {
    title: 'Privacy Policy — UwUMat9',
    description: 'What UwUMat9 stores, why, for how long, and how to delete it.',
  },
  '/refunds': {
    title: 'Refund & Cancellation Policy — UwUMat9',
    description: 'How cancellations and refunds will work for UwUMat9 plans and managed servers. Nothing is sold today.',
  },
  '/security': {
    title: 'Security — UwUMat9',
    description: 'How UwUMat9 protects engine keys and your data: AES-256-GCM sealing, no run payloads stored, server-side checks and guarded addresses.',
  },
  '/managed-servers': {
    title: 'Managed Servers — UwUMat9',
    description: 'A server dedicated to your business and run by us, powered by n8n, or n8n you install yourself and connect. Marked Soon until ordering is automated.',
  },
  '/terms': {
    title: 'Terms of Service — UwUMat9',
    description: 'The terms that govern your access to and use of UwUMat9.',
  },
  '/whitepaper': {
    title: 'Whitepaper — UwUMat9',
    description: 'The automation control plane, explained: its architecture, what is stored and what never is, the security model, the server modes and the roadmap.',
  },
  '/catalogue': {
    title: 'Workflows — UwUMat9',
    description: 'The UwUMat9 workflow catalogue, and custom workflows built with you, installed on your engine and watched from one panel.',
  },
};

/** The metadata of one public page; relative addresses resolve against the root layout's `metadataBase`. */
export function sitePageMetadata(path: SitePath): Metadata {
  const { title, description, shareDescription = description } = SITE_PAGE_META[path];
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { ...OPEN_GRAPH_BASE, url: path, title, description: shareDescription },
    twitter: { ...TWITTER_BASE, title, description: shareDescription },
  };
}
