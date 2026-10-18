import { MESSAGES, interpolate, type MessageKey, type Params } from '@/lib/messages';

/**
 * ── Locale and direction ─────────────────────────────────────────────────────
 *
 * The governing idea: **language and direction are two axes, not one.**
 *
 *   `lang` chooses strings, numerals, date and number formatting.
 *   `dir`  chooses layout.
 *
 * Direction is solved structurally — every component uses CSS logical properties
 * — so adding a language is a dictionary job, not a layout job. And the
 * dictionary covers *everything*, including the explainer prose, because a
 * switch that flips the direction and leaves the words alone reads as broken.
 *
 * Direction is decided on the server from a cookie and stamped on `<html>`, so
 * there is no flash of the wrong direction and no hydration mismatch.
 *
 * Deliberately NOT a `/[locale]` route segment: this product is entirely behind
 * auth, so per-language URLs buy no SEO and would multiply every route.
 */

export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

export type Direction = 'rtl' | 'ltr';

type LocaleMeta = {
  readonly code: Locale;
  /** endonym — a language is always listed in its own language */
  readonly label: string;
  readonly dir: Direction;
  /** BCP-47 tag handed to Intl */
  readonly tag: string;
};

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  ar: { code: 'ar', label: 'العربية', dir: 'rtl', tag: 'ar-EG' },
  en: { code: 'en', label: 'English', dir: 'ltr', tag: 'en-GB' },
};

export function dirOf(locale: Locale): Direction {
  return LOCALE_META[locale].dir;
}

export function tagOf(locale: Locale): string {
  return LOCALE_META[locale].tag;
}

export function isLocale(value: string | undefined): value is Locale {
  return value === 'ar' || value === 'en';
}

export const LOCALE_COOKIE = 'rf_locale_v2';

/**
 * Numerals are a separate decision from language.
 *
 * Arabic prose may use Arabic-Indic digits (٤٥), but a dashboard aligns numbers
 * in columns with tabular figures, and the Arabic-Indic digits in these faces do
 * not carry tabular metrics. So: **Western digits in data, always.** One token
 * decides it — not each component.
 */
export const NUMERALS: 'latn' = 'latn';

/* ── the translator ───────────────────────────────────────────────────────── */

export type Translator = (key: MessageKey, params?: Params) => string;

export function translatorFor(locale: Locale): Translator {
  const table = MESSAGES[locale];
  return (key, params) => {
    /**
     * A parameter whose value is itself a message key is resolved first, so the
     * derivation layer can pass `{ name: 'platform.tiktok' }` without knowing
     * what language it will be read in. That is what lets a pure function build
     * "TikTok — token expired" in either direction without ever holding a word.
     */
    const resolved = params
      ? Object.fromEntries(
          Object.entries(params).map(([k, v]) => [k, typeof v === 'string' && v in table ? table[v as MessageKey] : v]),
        )
      : undefined;
    return interpolate(table[key], resolved);
  };
}

export function translate(locale: Locale, key: MessageKey, params?: Params): string {
  return interpolate(MESSAGES[locale][key], params);
}

/**
 * Arabic has six plural categories. Any `n === 1 ? 'clip' : 'clips'` is wrong
 * here, so counts route through `Intl.PluralRules` and supply the forms the
 * locale actually needs.
 */
export function plural(
  locale: Locale,
  count: number,
  forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string },
): string {
  const rule = new Intl.PluralRules(tagOf(locale)).select(count);
  return forms[rule] ?? forms.other;
}

export type { MessageKey, Params };
