import type { Eligibility } from '@/lib/youtube/uploads';

/**
 * ── Why a video cannot be made ──────────────────────────────────────────────
 *
 * One answer for the pasted link and for the channel's list, so neither offers what the other refuses. The rule that
 * reads YouTube's words is `eligibilityOf`; this adds the length it cannot tell apart: a video YouTube gives no length
 * for (`P0D` while it is live or being processed, or nothing yet) reads there as short, and calling an hour's talk too
 * short would be untrue. Client-safe: its one import is a type.
 */
export type NotMadeWhy = Exclude<Eligibility, 'eligible'> | 'no-length';

/** Why a video cannot be made, the strongest reason first, or null when it can; `eligibility` is null for one not described yet. */
export function whyNotMade(eligibility: Eligibility | null, seconds: number | null): NotMadeWhy | null {
  if (eligibility !== null && eligibility !== 'eligible' && eligibility !== 'short') return eligibility;
  if (!seconds) return 'no-length';
  return eligibility === 'short' ? 'short' : null;
}
