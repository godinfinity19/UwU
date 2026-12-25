import 'server-only'

import { getCloudflareContext } from '@opennextjs/cloudflare'

import { remoteRoom } from '@/lib/edge/remote'
import { servedBy } from '@/lib/served-by'
import type { RateLimitPolicy } from '@/lib/guardrails/window'
import { reportServerTrouble } from '@/lib/observability/server'

import type { LiveEvent } from './protocol'

/** The Durable Object binding in the Wrangler files: one room per organisation (ADR-091). */
export const LIVE_ROOM_BINDING = 'LIVE_ROOM'

/** An organisation's room (`worker/room.ts`) as the application asks it, typed by the calls it makes. */
export type OrganisationRoom = {
  publish(event: LiveEvent): Promise<number>
  countAllowance(name: string, policy: RateLimitPolicy, units: number): Promise<boolean>
}

type RoomNamespace = {
  idFromName(name: string): unknown
  get(id: unknown): OrganisationRoom
}

const isRoomNamespace = (value: unknown): value is RoomNamespace =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'idFromName') === 'function' &&
  typeof Reflect.get(value, 'get') === 'function'

/**
 * The organisation's room, asked through the Worker's edge door on our own server, or `undefined` elsewhere off the
 * Worker: `next dev`, `next start` and the tests have no Cloudflare context. On the Worker a missing binding is a deployment mistake, and is told.
 */
export function roomOf(orgId: string): OrganisationRoom | undefined {
  if (servedBy() === 'ovh') return remoteRoom(orgId)
  let env: object
  try {
    env = getCloudflareContext().env
  } catch {
    return undefined
  }
  const rooms: unknown = Reflect.get(env, LIVE_ROOM_BINDING)
  if (isRoomNamespace(rooms)) return rooms.get(rooms.idFromName(orgId))
  reportServerTrouble(
    'worker.binding',
    `[live] binding ${LIVE_ROOM_BINDING} is missing on this Worker; open pages hear nothing and allowances count per isolate`,
    'error',
    { binding: LIVE_ROOM_BINDING, why: 'missing' },
  )
  return undefined
}
