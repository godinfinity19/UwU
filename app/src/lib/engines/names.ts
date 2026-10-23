import { enginesIn, type BuildState } from '@/lib/engines/registry';
import type { Locale } from '@/lib/i18n';

/**
 * ── Engine names inside a sentence ───────────────────────────────────────────
 *
 * Every sentence that names engines — on the public site, in the dashboard,
 * beside the sign-in form — is composed here from the registry, so flipping an
 * engine to built rewrites all of them in the same commit (ADR-058, ADR-063).
 * Dashboard copy takes `{built}` / `{builtOr}` / `{soon}` params from
 * `engineNameParams`; it never types a brand list itself. (Before Make shipped,
 * four messages did, and all four went stale the day it did.)
 *
 * Client-safe: the registry is plain data. Import this module by path — the
 * `@/lib/engines` barrel also carries the server-only adapters.
 */

type Conjunction = 'and' | 'or';

/** Arabic `و` is written joined to the next word; `أو` is a word of its own. */
const JOIN: Record<Locale, Record<Conjunction, { two: string; last: string; sep: string }>> = {
  en: {
    and: { two: ' and ', last: ', and ', sep: ', ' },
    or: { two: ' or ', last: ', or ', sep: ', ' },
  },
  ar: {
    and: { two: ' و', last: ' و', sep: ' و' },
    or: { two: ' أو ', last: ' أو ', sep: '، ' },
  },
};

/**
 * "n8n" · "n8n and Make" · "Make, Zapier, and Albato" · "n8n or Make".
 * Hand-rolled on purpose: `Intl.ListFormat` reads ICU data that differs between
 * Node, workerd and the browser, and a difference here is a hydration mismatch
 * on every load.
 */
export function joinNames(names: readonly string[], locale: Locale, conjunction: Conjunction = 'and'): string {
  const j = JOIN[locale][conjunction];
  const last = names[names.length - 1];
  if (names.length <= 1 || last === undefined) return names[0] ?? '';
  if (names.length === 2) return `${names[0]}${j.two}${last}`;
  return `${names.slice(0, -1).join(j.sep)}${j.last}${last}`;
}

/** Engine brand names in one state, in registry order. */
export function engineNamesIn(state: BuildState): string[] {
  return enginesIn(state).map((engine) => engine.name);
}

export type EngineNameParams = { built: string; builtOr: string; soon: string };

/** The params every engine-naming message takes: "n8n and Make" · "n8n or Make" · "Zapier and Albato". */
export function engineNameParams(locale: Locale): EngineNameParams {
  const built = engineNamesIn('built');
  return {
    built: joinNames(built, locale),
    builtOr: joinNames(built, locale, 'or'),
    soon: joinNames(engineNamesIn('soon'), locale),
  };
}
