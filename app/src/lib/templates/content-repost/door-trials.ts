import 'server-only';

import { doorTrials } from '@/lib/env';

import { DOOR_ORDER, doorState, type DoorId } from './doors';

/**
 * ── A way that is finished and not yet everyone's (ADR-215) ─────────────────
 *
 * A way of adding a video is tried by one workspace before it opens: the registry (`doors.ts`) still says "Soon" to
 * everyone, and the installation names the workspace in `DOOR_TRIALS`. The page draws the way open there, and every
 * action and route of that way asks `isDoorOpenFor` for itself, whatever the page drew. Opening a way for everyone is
 * marking it `built` in the registry, and its trial then means nothing.
 */

/** The ways open for this workspace alone, in the registry's order. */
export function trialDoorsOf(orgId: string): readonly DoorId[] {
  const named = new Set(doorTrials().flatMap((trial) => (trial.orgId === orgId.toLowerCase() ? [trial.door] : [])));
  return DOOR_ORDER.filter((id) => doorState(id) !== 'built' && named.has(id));
}

/** Whether a workspace may use a way: one that is built, or one it tries. */
export function isDoorOpenFor(orgId: string, door: DoorId): boolean {
  return doorState(door) === 'built' || trialDoorsOf(orgId).includes(door);
}
