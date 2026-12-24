import type { BuildState } from '@/lib/engines/registry';

/**
 * ── How a YouTube video's own file reaches the run (ADR-173, plan section 5.4) ─
 *
 * A YouTube run takes its owner's file, never its link: a door is the way that file arrives. The page's one
 * field lists them (`source-field.tsx`), and a "Soon" badge asks this file, never the page (ADR-058). The automatic way,
 * for channels in the 29 countries, is listed first and is not built (`automatic.ts` holds its rules). Upload is
 * Phase 1; a watched cloud folder (OneDrive, Dropbox) and a Google Takeout archive are Phase 2.
 *
 * Client-safe: no zod, no server import.
 */

export const DOOR_ORDER = ['automatic', 'upload', 'cloud-folder', 'takeout'] as const;
export type DoorId = (typeof DOOR_ORDER)[number];

export type DoorEntry = {
  readonly id: DoorId;
  readonly state: BuildState;
};

export const DOOR_REGISTRY = {
  // The automatic way (ADR-173), for channels in the 29 countries. A video picked from the channel goes through it where
  // a workspace tries it (`lib/google-way/`); a new video that starts by itself is not built. Whoever builds that marks
  // this 'built'
  // AND lifts the `YOUTUBE_TAKES` stop in `lib/automation/conductor.ts`, or every video of a newly opened
  // automation fails.
  automatic: { id: 'automatic', state: 'soon' },
  // the resumable upload into the run (YT-4): `api/clips/[run]/source`, then the media service's intake
  upload: { id: 'upload', state: 'built' },
  'cloud-folder': { id: 'cloud-folder', state: 'soon' },
  takeout: { id: 'takeout', state: 'soon' },
} as const satisfies Record<DoorId, DoorEntry>;

export function doorState(id: DoorId): BuildState {
  return DOOR_REGISTRY[id].state;
}
