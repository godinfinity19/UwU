import 'server-only'

import { reportServerTrouble } from '@/lib/observability/server'

import type { LiveTopic } from './protocol'
import { LIVE_ROOM_BINDING, roomOf } from './rooms'

/**
 * Tell an organisation's open pages that something changed: after the write,
 * always (ADR-091 rule 3). Never throws, because the write has happened and a
 * page that missed this re-reads when it reconnects; a failure is told.
 */
export async function publishLive(orgId: string, topic: LiveTopic, at: Date = new Date()): Promise<void> {
  try {
    await roomOf(orgId)?.publish({ topic, at: at.toISOString() })
  } catch (error) {
    reportServerTrouble('worker.binding', `[live] publishing ${topic} to a room failed`, 'warning', { binding: LIVE_ROOM_BINDING, why: 'broke' }, { cause: error })
  }
}
