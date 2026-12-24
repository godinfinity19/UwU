import type { MessageKey } from '@/lib/messages';

import { DOOR_ORDER, doorState, type DoorId } from './doors';

/**
 * ── Who the automatic way is for, and what stands while it is shut (ADR-173) ───
 *
 * The questions a page and the server ask about the automatic way. Whether it is built is `doors.ts`'s to say,
 * through `doorState()`, so opening it there changes every answer here.
 *
 * Client-safe: no zod, no server import.
 */

/** The EU's 27, Switzerland and the United Kingdom: where Data Portability is offered. */
export const AUTOMATIC_COUNTRIES: ReadonlySet<string> = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
  'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH', 'GB',
]);

/**
 * Whether a two-letter country code is one of the 29. It only picks words and blocks nothing, so no country,
 * an unknown one (`XX`) and Tor (`T1`) simply count as outside.
 */
export function inAutomaticCountries(country: string | null | undefined): boolean {
  return typeof country === 'string' && AUTOMATIC_COUNTRIES.has(country.toUpperCase());
}

export function automaticOpen(): boolean {
  return doorState('automatic') === 'built';
}

/** The doors a person is shown, in order: the automatic way only to a person inside the 29. */
export function doorsFor(inside: boolean): readonly DoorId[] {
  return inside ? DOOR_ORDER : DOOR_ORDER.filter((id) => id !== 'automatic');
}

/** The door a person starts on: the first of theirs that is built. */
export function firstBuiltDoor(inside: boolean): DoorId {
  return doorsFor(inside).find((id) => doorState(id) === 'built') ?? 'upload';
}

/** The line about adding a video: it promises an automatic arrival only where that way is open to the person. */
export function addLineKey(inside: boolean): MessageKey {
  return inside && automaticOpen() ? 'lts.add.body.automatic' : 'lts.add.body';
}

export type AutomationStanding = 'on' | 'off' | 'paused' | 'locked';

/** How an automation stands: while the way is shut, one already on is paused and one that is off is locked. */
export function automationStanding(enabled: boolean): AutomationStanding {
  if (automaticOpen()) return enabled ? 'on' : 'off';
  return enabled ? 'paused' : 'locked';
}
