import type { BuildState } from '@/lib/engines/registry';
import type { MessageKey } from '@/lib/messages';

/**
 * ── How a YouTube video's own file reaches the run (ADR-173, plan section 5.4) ─
 *
 * A YouTube run takes its owner's file, never its link: a door is the way that file arrives. The setup window
 * draws one tile a door here, and its "Soon" badge asks this file, never the page (ADR-058). Upload is Phase 1;
 * a watched cloud folder (OneDrive, Dropbox) and a Google Takeout archive are Phase 2.
 *
 * Client-safe: no zod, no server import.
 */

export const DOOR_ORDER = ['upload', 'cloud-folder', 'takeout'] as const;
export type DoorId = (typeof DOOR_ORDER)[number];

export type DoorEntry = {
  readonly id: DoorId;
  readonly state: BuildState;
  readonly nameKey: MessageKey;
  readonly bodyKey: MessageKey;
};

export const DOOR_REGISTRY = {
  // the resumable upload into the run (YT-4): `api/clips/[run]/source`, then the media service's intake
  upload: { id: 'upload', state: 'built', nameKey: 'runsetup.door.upload', bodyKey: 'runsetup.door.upload.body' },
  'cloud-folder': { id: 'cloud-folder', state: 'soon', nameKey: 'runsetup.door.cloud', bodyKey: 'runsetup.door.cloud.body' },
  takeout: { id: 'takeout', state: 'soon', nameKey: 'runsetup.door.takeout', bodyKey: 'runsetup.door.takeout.body' },
} as const satisfies Record<DoorId, DoorEntry>;

export function doorState(id: DoorId): BuildState {
  return DOOR_REGISTRY[id].state;
}
