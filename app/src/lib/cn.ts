/** Minimal class joiner — no dependency, no conflict resolution magic. */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}
