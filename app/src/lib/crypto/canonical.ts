import { sha256Hex } from './sha256';

/** One order for names wherever a digest depends on it: by their code units, never by a language's own order. */
export const byCodeUnits = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * One text for one value, in the canonical JSON of RFC 8785: members by their names' code units, no spaces, so a digest
 * says the same of the same contents however they were built. Built by hand, because an object puts names that look like
 * numbers first whatever order they are given in. For plain JSON values, which is all that a parsed boundary hands on; a
 * member that is undefined is left out, as JSON leaves it. Framework-free.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const members = Object.entries(value)
    .filter(([, member]) => member !== undefined)
    .sort(([a], [b]) => byCodeUnits(a, b));
  return `{${members.map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`).join(',')}}`;
}

/** SHA-256 of a value's canonical text, in hex. */
export function digestOf(value: unknown): Promise<string> {
  return sha256Hex(canonicalJson(value));
}
