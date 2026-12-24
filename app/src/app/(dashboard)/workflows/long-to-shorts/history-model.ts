import type { MessageKey } from '@/lib/messages';
import type { RunPublished } from '@/lib/publishing/published';
import type { RunStatus } from '@/lib/workspace/types';

/**
 * ── How a video's card in History says where it stands (ADR-148) ─────────────
 *
 * The owner's word of 2026-12-04: a card's edge carries its state instead of a badge, green for success, red for an
 * error and yellow for what needs his review. A run's clips are a success once one is up or on its way and nothing
 * failed; made and never sent, or sent and refused once, they wait for him. The word is always written beside the
 * edge too, so the state never rests on colour alone. Pure and client-safe.
 */

/** The edge's tone: `working` while the run waits or works, `quiet` for one that was stopped. */
export type CardTone = 'ok' | 'review' | 'bad' | 'working' | 'quiet';

export type CardState = { readonly tone: CardTone; readonly word: MessageKey };

/**
 * `published` is undefined for a run none of whose clips was sent, and null when the page could not read where any
 * went: a run that succeeded then says only that, never that it waits for a review nobody can be sure of. `liveWord`
 * is the word for a run that waits or works, when something says more than its status does (`statusKey`).
 */
export function cardStateOf(status: RunStatus, published: RunPublished | undefined | null, liveWord?: MessageKey): CardState {
  if (status === 'queued' || status === 'running') return { tone: 'working', word: liveWord ?? `runs.status.${status}` };
  if (status === 'failed') return { tone: 'bad', word: 'runs.status.failed' };
  if (status === 'cancelled') return { tone: 'quiet', word: 'runs.status.cancelled' };
  if (published === null) return { tone: 'ok', word: 'runs.status.succeeded' };
  if (published && published.failed > 0) return { tone: 'review', word: 'lts.card.notSent' };
  if (published && published.went.length > 0) return { tone: 'ok', word: 'lts.card.published' };
  if (published && published.waiting.length > 0) return { tone: 'ok', word: 'lts.card.onItsWay' };
  return { tone: 'review', word: 'lts.card.review' };
}
