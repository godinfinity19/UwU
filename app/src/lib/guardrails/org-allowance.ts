import 'server-only'

import { LIVE_ROOM_BINDING, roomOf } from '@/lib/live/rooms'
import { within } from '@/lib/net/within'
import { reportServerTrouble } from '@/lib/observability/server'

import { rateLimit } from './rate-limit'
import type { RateLimitPolicy } from './window'

/** How long an organisation's room may take to count, past which this isolate counts instead. */
const ROOM_ANSWERS_MS = 2_000

/** The room's answer, or null off the Worker and when the room cannot be asked, which is told. */
async function countInRoom(orgId: string, name: string, policy: RateLimitPolicy, units: number): Promise<boolean | null> {
  try {
    const room = roomOf(orgId)
    return room ? await within(ROOM_ANSWERS_MS, () => room.countAllowance(name, policy, units)) : null
  } catch (error) {
    reportServerTrouble(
      'worker.binding',
      '[allowance] an organisation\'s room could not count; this isolate\'s window decided alone',
      'warning',
      { binding: LIVE_ROOM_BINDING, why: 'broke' },
      { cause: error },
    )
    return null
  }
}

/**
 * Whether the organisation may spend one more of the allowance `name` (or `units` more, where one ask costs more than
 * another; a larger one that no longer fits takes nothing), asked before anything that costs is. Its room
 * counts, once for the organisation whatever isolate or location the request reached (ADR-205). Where the room cannot
 * be asked this isolate's window decides, so a room that is down never stops a customer's work and never opens the
 * allowance altogether.
 */
export async function withinAllowance(orgId: string, name: string, policy: RateLimitPolicy, units = 1): Promise<boolean> {
  return (await countInRoom(orgId, name, policy, units)) ?? rateLimit(`allowance:${name}:${orgId}`, policy.limit, policy.windowMs, units).allowed
}
