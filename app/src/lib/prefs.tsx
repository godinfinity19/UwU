'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  dirOf,
  isLocale,
  translatorFor,
  type Direction,
  type Locale,
  type MessageKey,
  type Translator,
} from '@/lib/i18n';

/**
 * Chrome-level preferences: the two switches that change how every screen
 * reads, but nothing about what the data means.
 *
 * Kept separate from the domain store on purpose — these outlive a session and
 * belong to the person, not to the workspace.
 */

export type Currency = 'USD' | 'EGP';

/** what one unit of the display currency costs in USD, the storage currency */
export const FX: Record<Currency, number> = { USD: 1, EGP: 48.6 };

type Prefs = {
  locale: Locale;
  dir: Direction;
  setLocale: (next: Locale) => void;
  t: Translator;
  currency: Currency;
  setCurrency: (next: Currency) => void;
  /** USD in → display-currency out */
  fx: (usd: number) => number;
};

const Ctx = createContext<Prefs | null>(null);

function readCookieLocale(): Locale | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]+)`));
  const raw = match?.[1]?.trim();
  return isLocale(raw) ? raw : undefined;
}

export function PrefsProvider({
  initialLocale = DEFAULT_LOCALE,
  children,
}: {
  initialLocale?: Locale;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [currency, setCurrency] = useState<Currency>('USD');
  /**
   * A page rendered per request nests a provider that knows the language on the
   * first byte (the dashboard, the landing, the sign-in pages). What sits outside
   * it — the mascot, under the root's provider — reads the enclosing one, so a
   * switch made inside is passed outward too, or the mascot keeps talking in the
   * language the page just left. `undefined` at the root.
   */
  const setEnclosingLocale = useContext(Ctx)?.setLocale;

  useEffect(() => {
    const saved = readCookieLocale();
    const active = saved ?? initialLocale;
    if (saved && saved !== locale) {
      setLocaleState(saved);
    }
    // Effects run child-first, so a nested provider (the dashboard, the design
    // preview) stamps the document before the root one does. The root must not
    // undo that: it only writes when it has something of its own to say — a
    // cookie, or an initial locale that is not the default.
    if (!saved && initialLocale === DEFAULT_LOCALE) return;
    if (typeof document !== 'undefined') {
      document.documentElement.lang = active;
      document.documentElement.dir = dirOf(active);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Direction is stamped on `<html>` by the server, so switching it in the
   * client has to touch the same attributes rather than re-render into them.
   * The cookie is what the next request reads — that is why there is no flash.
   */
  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    setEnclosingLocale?.(next);
    const dir = dirOf(next);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
      document.documentElement.dir = dir;
      document.cookie = `${LOCALE_COOKIE}=${next};path=/;max-age=31536000;samesite=lax`;
    }
  }, [setEnclosingLocale]);

  const value = useMemo<Prefs>(
    () => ({
      locale,
      dir: dirOf(locale),
      setLocale,
      t: translatorFor(locale),
      currency,
      setCurrency,
      fx: (usd: number) => usd * FX[currency],
    }),
    [locale, setLocale, currency],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs(): Prefs {
  const v = useContext(Ctx);
  if (!v) throw new Error('usePrefs must be used inside <PrefsProvider>');
  return v;
}

export function useT(): Translator {
  return usePrefs().t;
}

export function useLocale(): Locale {
  return usePrefs().locale;
}

/** for the rare component that needs a key without the hook ceremony */
export function useMessage(key: MessageKey): string {
  return usePrefs().t(key);
}

/**
 * Platform names, status words and the other enum labels are message keys, not
 * strings on the constant. Storing the Arabic on `PLATFORM_LABEL` is what made
 * the first pass untranslatable: a display string sitting in a data module can
 * only ever be one language.
 */
export function useLabels() {
  const { t } = usePrefs();
  return {
    platform: (p: string) => t(`platform.${p}` as MessageKey),
    status: (s: string) => t(`status.${s}` as MessageKey),
    actor: (a: string) => t(`actor.${a}` as MessageKey),
    run: (k: string) => t(`run.${k}` as MessageKey),
  };
}
