import type { MessageKey } from '@/lib/messages';
import type { PublicationRow, PublicationStatus } from '@/types/db';

/** A row a new claim may take over: one that failed, or a schedule called off (ADR-117). Client-safe. */
const RECLAIMABLE: readonly PublicationStatus[] = ['failed', 'cancelled'];

/** What a row keeps once its send was ended with nobody left to say how it went (`cut-off.ts`): the clip may be up. */
export const CUT_OFF = 'pub.err.cutOff' satisfies MessageKey;

/** Whether a publication in this state keeps its clip on its account: sending it there again answers "already". */
export const holdsClip = (status: PublicationStatus): boolean => !RECLAIMABLE.includes(status);

/**
 * Whether a new claim may take this row over. A clip that may be up goes again only for a person, who has read so and
 * looked: an automation's timeline (`alone`) has nobody who did.
 */
export const mayTakeOver = (row: Pick<PublicationRow, 'status' | 'error'>, alone: boolean): boolean =>
  !holdsClip(row.status) && !(alone && row.error === CUT_OFF);
