import { DurableObject } from 'cloudflare:workers'

import { countAllowance, forgetAllowances } from '../src/lib/guardrails/allowance-ledger'
import type { RateLimitPolicy } from '../src/lib/guardrails/window'
import { LIVE_PING, LIVE_PONG, LIVE_USER_HEADER, type LiveEvent } from '../src/lib/live/protocol'
import { broadcast, closeQuietly } from '../src/lib/live/room-core'

/**
 * One organisation's room (ADR-091): the WebSockets of its open pages, held
 * with the Hibernation API so a quiet room costs nothing, and the count of what
 * the organisation spends on the platform's keys, which must be one wherever
 * its requests land (ADR-205). Nothing here may keep it awake: no timers, no
 * awaited fetch. The keepalive is answered by the runtime and never reaches
 * this code.
 */
export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG))
  }

  /** Called only by the Worker's entry, once the gate has admitted the socket. */
  override async fetch(request: Request): Promise<Response> {
    const userId = request.headers.get(LIVE_USER_HEADER)
    const pair = new WebSocketPair()
    // tagged with the person, so one member's pages can be closed (ISSUES W-39)
    this.ctx.acceptWebSocket(pair[1], userId ? [userId] : [])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  /** Tell every open page of this organisation what changed; returns how many heard it. */
  publish(event: LiveEvent): number {
    return broadcast(this.ctx.getWebSockets(), event)
  }

  /**
   * Count one more attempt, of so many units, against one of the organisation's allowances; answers whether it had a place. The count is
   * done before the first pause, and an alarm empties the ledger once its last window has closed, so the room keeps
   * nothing of an organisation that has gone quiet or been erased.
   */
  async countAllowance(name: string, policy: RateLimitPolicy, units: number): Promise<boolean> {
    const { allowed, emptyAt } = countAllowance(this.ctx.storage.kv, name, policy, Date.now(), units)
    if (allowed && emptyAt !== null) await this.ctx.storage.setAlarm(emptyAt)
    return allowed
  }

  override async alarm(): Promise<void> {
    const emptyAt = forgetAllowances(this.ctx.storage.kv, Date.now())
    if (emptyAt !== null) await this.ctx.storage.setAlarm(emptyAt)
  }

  /* A page sends nothing but the keepalive, which never reaches here; anything
     else would wake the room for nothing, so the socket is closed. */
  override async webSocketMessage(ws: WebSocket): Promise<void> {
    closeQuietly(ws, 1003, 'pages send nothing')
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    closeQuietly(ws, code, reason)
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    closeQuietly(ws, 1011, 'socket error')
  }
}
