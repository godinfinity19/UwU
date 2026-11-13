import type { ReactNode } from 'react';

import { SiteLinksProvider } from '@/app/_site/SiteLinks';
import { readLocale } from '@/lib/locale-server';
import { PrefsProvider } from '@/lib/prefs';
import { accountLinks } from '@/lib/urls';
import { RevealStage } from '@/components/motion/Reveal';

/**
 * Every public page on the apex — the landing, the company pages and the legal
 * pages — in the visitor's language from the first byte. Built once at build
 * time, they used to arrive in English and switch after the scripts ran, so an
 * Arabic visitor read English laid out right-to-left for most of a second on a
 * mid-range phone (ISSUES `PRD-13`).
 *
 * Reading the cookie renders these pages per request. On the Worker they
 * already were: with no incremental cache configured (`open-next.config.ts`
 * leaves OpenNext on its "dummy" cache), there is nowhere to read a prerendered
 * copy from, so a page `next build` lists as static is rendered on every
 * request anyway. The language costs a cookie read, not a render.
 *
 * A path here is also a path the middleware must keep on the apex
 * (`APEX_ALLOWED`, `MARKETING_ONLY_PATHS`) — `site-paths.test.ts` holds the
 * two lists to this folder.
 *
 * Every page here is on the stage (`RevealStage`, ADR-088): on a desktop its
 * objects arrive and leave as they come into view and go, where the
 * dashboard's arrive once and stay.
 *
 * Its buttons learn here where this deployment's sign-up and sign-in are
 * (`SiteLinksProvider`): the dashboard's host in production, the host that was
 * asked on the development environment.
 */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <PrefsProvider initialLocale={await readLocale()}>
      <SiteLinksProvider links={accountLinks()}>
        <RevealStage>{children}</RevealStage>
      </SiteLinksProvider>
    </PrefsProvider>
  );
}
