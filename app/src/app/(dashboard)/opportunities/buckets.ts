/**
 * How a bucket and an impact *look*.
 *
 * The rules engine in `lib/studio/derive.ts` decides which bucket a card belongs
 * to — that is a domain fact and it stays there. Which pill tone and which glyph
 * that bucket wears is a presentation fact, and the list screen and the detail
 * screen have to agree on it, so there is one copy of the mapping rather than a
 * ternary in each file drifting apart.
 */
import type { IconName } from '@/components/ui/Icon';
import type { Tone } from '@/components/ui/Pill';
import type { Impact, OpportunityBucket } from '@/lib/studio/derive';

/** reading order on the page: what earns, what threatens, what wastes */
export const BUCKETS: readonly OpportunityBucket[] = ['revenue', 'risk', 'efficiency'];

export const BUCKET_TONE: Record<OpportunityBucket, Tone> = {
  revenue: 'ok',
  risk: 'bad',
  efficiency: 'info',
};

/**
 * Each bucket brings its own glyph because the tone's default would be a tick
 * for revenue and a cross for risk — and these name a *category*, not a
 * pass/fail. Status is still never carried by colour alone: tone, glyph, word.
 */
export const BUCKET_ICON: Record<OpportunityBucket, IconName> = {
  revenue: 'trending-up',
  risk: 'alert',
  efficiency: 'zap',
};

export const IMPACT_TONE: Record<Impact, Tone> = {
  high: 'info',
  medium: 'neutral',
  low: 'muted',
};
