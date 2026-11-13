import type { Tone } from '@/components/ui/Pill';
import type { RunStatus } from '@/lib/workspace/types';

/** The tone each run status wears in a `StatusPill` (its glyph and word come with it): one table for every list of runs. */
export const RUN_TONE = { queued: 'muted', running: 'info', succeeded: 'ok', failed: 'bad', cancelled: 'neutral' } as const satisfies Record<RunStatus, Tone>;
