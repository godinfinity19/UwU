import type { PublicationStatus } from '@/types/db';

/** A row a new claim may take over: one that failed, or a schedule called off (ADR-117). Client-safe. */
export const RECLAIMABLE: readonly PublicationStatus[] = ['failed', 'cancelled'];

/** Whether a publication in this state keeps its clip on its account: sending it there again answers "already". */
export const holdsClip = (status: PublicationStatus): boolean => !RECLAIMABLE.includes(status);
