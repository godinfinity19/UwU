import { INTERNAL_AUTOMATION_PATH, internalRequest } from './internal'

/**
 * The Worker's half of full automation (ADR-139), framework-free like the scheduler's (`publishing-dispatch.ts`):
 * the minute's cron asks the app to look at the sources and give new videos jobs, and queues one message for each
 * job whose time has come; the queue hands each back to the app to be moved one step. A message delivered twice is
 * harmless: the conductor takes a job once (`claimed_until`), and a second delivery finds it held or not due.
 */

/** One queued message: a job of full automation whose time has come, in its organisation. */
export type AutomationMessage = { kind: 'automation'; org: string; id: string }

type AppFetch = (request: Request) => Promise<Response>
type MessageQueue = { sendBatch(messages: Iterable<{ body: AutomationMessage }>): Promise<unknown> }
type QueuedMessage = { readonly body: unknown; ack(): void; retry(): void }

/** Cloudflare Queues take at most a hundred messages in one `sendBatch`. */
const SEND_BATCH_LIMIT = 100

/** Whether a queued message is the automation's. */
export function isAutomationMessage(body: unknown): body is AutomationMessage {
  return (
    typeof body === 'object' &&
    body !== null &&
    Reflect.get(body, 'kind') === 'automation' &&
    typeof Reflect.get(body, 'org') === 'string' &&
    typeof Reflect.get(body, 'id') === 'string'
  )
}

/** One delivery, split into the automation's messages and the rest, each in the order it came. */
export function splitAutomation<T extends { readonly body: unknown }>(messages: readonly T[]): { automation: T[]; rest: T[] } {
  const automation: T[] = []
  const rest: T[] = []
  for (const message of messages) (isAutomationMessage(message.body) ? automation : rest).push(message)
  return { automation, rest }
}

function readDue(body: unknown): { org: string; id: string }[] | null {
  if (typeof body !== 'object' || body === null) return null
  const due: unknown = Reflect.get(body, 'due')
  if (!Array.isArray(due)) return null
  const jobs = due.filter((job): job is { org: string; id: string } => typeof job?.org === 'string' && typeof job?.id === 'string')
  return jobs.length === due.length ? jobs : null
}

/** The minute's cron, the automation's half: the app looks and plans, and each due job is queued. */
export async function dispatchAutomationPlan(app: AppFetch, queue: MessageQueue, origin: string, token: string): Promise<number> {
  const response = await app(internalRequest(origin, token, INTERNAL_AUTOMATION_PATH, { op: 'plan' }))
  if (!response.ok) throw new Error(`the automation plan answered ${response.status}`)
  const due = readDue(await response.json())
  if (!due) throw new Error('the automation plan answered without its due jobs')
  for (let start = 0; start < due.length; start += SEND_BATCH_LIMIT) {
    await queue.sendBatch(due.slice(start, start + SEND_BATCH_LIMIT).map(({ org, id }) => ({ body: { kind: 'automation' as const, org, id } })))
  }
  return due.length
}

/** One delivery's automation messages: each moved by the app, acknowledged when it answered, retried when it could not. */
export async function dispatchAutomationMessages(app: AppFetch, messages: readonly QueuedMessage[], origin: string, token: string): Promise<void> {
  for (const message of messages) {
    if (!isAutomationMessage(message.body)) {
      console.error('[automation] a queued message without a job was dropped')
      message.ack()
      continue
    }
    try {
      const { org, id } = message.body
      const response = await app(internalRequest(origin, token, INTERNAL_AUTOMATION_PATH, { op: 'advance', org, id }))
      if (response.ok) message.ack()
      else message.retry()
    } catch (error) {
      console.error('[automation] a job could not reach the app', error)
      message.retry()
    }
  }
}
