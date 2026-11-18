import { INTERNAL_PUBLISHING_PATH, internalRequest } from './internal'

/**
 * The Worker's half of the scheduler (ADR-117), framework-free like the health check's (`health-dispatch.ts`): the
 * minute's cron asks the app to move what platforms hold and to name the publications whose time has come, and
 * queues one message for each; the queue hands each back to the app to be started. A message delivered twice is
 * harmless: the app claims a due publication once, and a second start finds nothing to do.
 */

/** One queued message: a scheduled publication whose time has come. */
export type PublishMessage = { kind: 'publish'; id: string }

type AppFetch = (request: Request) => Promise<Response>
type MessageQueue = { sendBatch(messages: Iterable<{ body: PublishMessage }>): Promise<unknown> }
type QueuedMessage = { readonly body: unknown; ack(): void; retry(): void }

/** Cloudflare Queues take at most a hundred messages in one `sendBatch`. */
const SEND_BATCH_LIMIT = 100

/** Whether a queued message is the scheduler's (the health check's carry `ids`). */
export function isPublishMessage(body: unknown): body is PublishMessage {
  return typeof body === 'object' && body !== null && Reflect.get(body, 'kind') === 'publish' && typeof Reflect.get(body, 'id') === 'string'
}

/**
 * One delivery from the queue the scheduler shares with the health check (ADR-095: one queue), split by whose each
 * message is, each half in the order it came. Whatever is not the scheduler's goes to the health check, which drops
 * a message it cannot read itself.
 */
export function splitQueued<T extends { readonly body: unknown }>(messages: readonly T[]): { publishing: T[]; rest: T[] } {
  const publishing: T[] = []
  const rest: T[] = []
  for (const message of messages) (isPublishMessage(message.body) ? publishing : rest).push(message)
  return { publishing, rest }
}

function readDue(body: unknown): string[] | null {
  if (typeof body !== 'object' || body === null) return null
  const due: unknown = Reflect.get(body, 'due')
  return Array.isArray(due) && due.every((id) => typeof id === 'string') ? due : null
}

/** The minute's cron, the scheduler's half: the app moves what platforms hold and names what is due; each is queued. */
export async function dispatchPublishingPlan(app: AppFetch, queue: MessageQueue, origin: string, token: string): Promise<number> {
  const response = await app(internalRequest(origin, token, INTERNAL_PUBLISHING_PATH, { op: 'plan' }))
  if (!response.ok) throw new Error(`the publishing plan answered ${response.status}`)
  const due = readDue(await response.json())
  if (!due) throw new Error('the publishing plan answered without its due publications')
  for (let start = 0; start < due.length; start += SEND_BATCH_LIMIT) {
    await queue.sendBatch(due.slice(start, start + SEND_BATCH_LIMIT).map((id) => ({ body: { kind: 'publish' as const, id } })))
  }
  return due.length
}

/** One delivery's scheduler messages: each started by the app, acknowledged when it answered, retried when it could not. */
export async function dispatchPublishingMessages(app: AppFetch, messages: readonly QueuedMessage[], origin: string, token: string): Promise<void> {
  for (const message of messages) {
    if (!isPublishMessage(message.body)) {
      console.error('[publishing] a queued message without a publication was dropped')
      message.ack()
      continue
    }
    try {
      const response = await app(internalRequest(origin, token, INTERNAL_PUBLISHING_PATH, { op: 'start', id: message.body.id }))
      if (response.ok) message.ack()
      else message.retry()
    } catch (error) {
      console.error('[publishing] a scheduled publication could not reach the app', error)
      message.retry()
    }
  }
}
