import { INTERNAL_HEALTH_PATH, internalRequest } from './internal'

/**
 * The Worker's half of the minute's health check (ADR-091 rule 5), framework-
 * free: the entry passes it Next's handler, the queue binding and the token.
 * The app plans and checks (`/api/internal/health`); this only carries.
 */

/** One queued message: a batch of connection ids to check. */
export type HealthMessage = { ids: string[] }

type AppFetch = (request: Request) => Promise<Response>
type HealthQueue = { sendBatch(messages: Iterable<{ body: HealthMessage }>): Promise<unknown> }
type QueuedMessage = { readonly body: unknown; ack(): void; retry(): void }

/** Cloudflare Queues take at most a hundred messages in one `sendBatch`. */
const SEND_BATCH_LIMIT = 100

const isIdList = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === 'string')

function readBatches(body: unknown): string[][] | null {
  if (typeof body !== 'object' || body === null) return null
  const batches: unknown = Reflect.get(body, 'batches')
  return Array.isArray(batches) && batches.every(isIdList) ? batches : null
}

function readIds(body: unknown): string[] | null {
  if (typeof body !== 'object' || body === null) return null
  const ids: unknown = Reflect.get(body, 'ids')
  return isIdList(ids) && ids.length > 0 ? ids : null
}

/** The minute's cron: ask the app for the batches and queue them; returns how many. */
export async function dispatchHealthPlan(app: AppFetch, queue: HealthQueue, origin: string, token: string): Promise<number> {
  const response = await app(internalRequest(origin, token, INTERNAL_HEALTH_PATH, { op: 'plan' }))
  if (!response.ok) throw new Error(`the health plan answered ${response.status}`)
  const batches = readBatches(await response.json())
  if (!batches) throw new Error('the health plan answered without batches')
  for (let start = 0; start < batches.length; start += SEND_BATCH_LIMIT) {
    await queue.sendBatch(batches.slice(start, start + SEND_BATCH_LIMIT).map((ids) => ({ body: { ids } })))
  }
  return batches.length
}

/**
 * One delivery from the queue: each message goes back to the app to be checked,
 * acknowledged when the app answered, retried when it could not.
 */
export async function dispatchHealthMessages(
  app: AppFetch,
  messages: readonly QueuedMessage[],
  origin: string,
  token: string,
): Promise<void> {
  for (const message of messages) {
    const ids = readIds(message.body)
    if (!ids) {
      console.error('[live] a health message without ids was dropped')
      message.ack()
      continue
    }
    try {
      const response = await app(internalRequest(origin, token, INTERNAL_HEALTH_PATH, { op: 'check', ids }))
      if (response.ok) message.ack()
      else message.retry()
    } catch (error) {
      console.error('[live] a health batch could not reach the app', error)
      message.retry()
    }
  }
}
