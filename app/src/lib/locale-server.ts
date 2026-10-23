import 'server-only';

import { cookies } from 'next/headers';

import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from '@/lib/i18n';

/**
 * The locale the browser asked for, read on the server so a page is rendered in
 * the right language on the first byte — no English flash, no re-render after
 * hydration. `cookies()` makes the caller render per request; on the Worker that
 * costs nothing extra, because with OpenNext's default ("dummy") incremental
 * cache every page is rendered per request already (`(site)/layout.tsx`).
 */
export async function readLocale(): Promise<Locale> {
  const raw = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(raw) ? raw : DEFAULT_LOCALE;
}
