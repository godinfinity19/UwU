import 'server-only';

import { cookies } from 'next/headers';

import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from '@/lib/i18n';

/**
 * The locale the browser asked for, read on the server so a dynamic page is
 * rendered in the right language on the first byte — no English flash, no
 * re-render after hydration. Only dynamic routes call this: `cookies()` opts a
 * route out of static rendering, and the marketing pages stay static.
 */
export function readLocale(): Locale {
  const raw = cookies().get(LOCALE_COOKIE)?.value;
  return isLocale(raw) ? raw : DEFAULT_LOCALE;
}
