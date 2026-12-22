import 'server-only'

import { getCloudflareContext } from '@opennextjs/cloudflare'

import { reportServerTrouble } from '@/lib/observability/server'

import type { LiveEvent, LiveTopic } from './protocol'

/** The Durable Object binding in the Wrangler files: one room per organisation (ADR-091). */
export const LIVE_ROOM_BINDING = 'LIVE_ROOM'

/** The room namespace as the publisher uses it, typed by the calls it makes. */
type RoomNamespace = {
  idFromName(name: string): unknown
  get(id: unknown): { publish(event: LiveEvent): Promise<number> }
}

const isRoomNamespace = (value: unknown): value is RoomNamespace =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'idFromName') === 'function' &&
  typeof Reflect.get(value, 'get') === 'function'

/**
 * The rooms, or `undefined` off the Worker: `next dev`, `next start` and the
 * tests have no Cloudflare context, and a page there simply hears nothing. On
 * the Worker a missing binding is a deployment mistake, and is told.
 */
function liveRooms(): RoomNamespace | undefined {
  let env: object
  try {
    env = getCloudflareContext().env
  } catch {
    return undefined
  }
  const candidate: unknown = Reflect.get(env, LIVE_ROOM_BINDING)
  if (isRoomNamespace(candidate)) return candidate
  reportServerTrouble('worker.binding', `[live] binding ${LIVE_ROOM_BINDING} is missing on this Worker; open pages hear nothing`, 'error', { binding: LIVE_ROOM_BINDING, why: 'missing' })
  return undefined
}

/**
 * Tell an organisation's open pages that something changed: after the write,
 * always (ADR-091 rule 3). Never throws, because the write has happened and a
 * page that missed this re-reads when it reconnects; a failure is told.
 */
export async function publishLive(orgId: string, topic: LiveTopic, at: Date = new Date()): Promise<void> {
  const rooms = liveRooms()
  if (!rooms) return
  try {
    await rooms.get(rooms.idFromName(orgId)).publish({ topic, at: at.toISOString() })
  } catch (error) {
    reportServerTrouble('worker.binding', `[live] publishing ${topic} to a room failed`, 'warning', { binding: LIVE_ROOM_BINDING, why: 'broke' }, { cause: error })
  }
}
