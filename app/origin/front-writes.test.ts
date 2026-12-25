import type { ServerResponse } from 'node:http'

import { afterEach, describe, expect, it } from 'vitest'

import { ORIGIN_MARK } from '../src/lib/origin/headers'

import { stopAll } from './stand-in'
import { ask, markOf, pause, serve, until } from './stand-in-front'

/** How many large writes from one address the app may hold at once, and how many more may wait (`crowd.ts`). */
const AT_ONCE = 8
const IN_LINE = 40
/** Longer than any test: a place comes back because it was given back, never because its time was over. */
const FOR_GOOD = { keepMs: 600_000 }

const LARGE = 'x'.repeat(64 * 1024 + 1)
/** One byte more than an action may carry, as a stretch of a file is. */
const STRETCH = 'x'.repeat(2 * 1024 * 1024 + 1)

/** An app that takes every write in and answers each only once it is told to. */
async function serveWrites(times?: Parameters<typeof serve>[1]) {
  const held: ServerResponse[] = []
  const front = await serve((req, res) => {
    req.resume()
    held.push(res)
  }, times)
  return { ...front, held, done: (res: ServerResponse | undefined): unknown => res?.end('done') }
}

/** So many writes from one address, with nobody signed in, each with a body of its own. */
const writes = (
  url: string,
  many: number,
  body: () => BodyInit = () => LARGE,
  signal?: AbortSignal,
): Promise<Response>[] =>
  Array.from({ length: many }, () => {
    const asked = ask(url, '/login', { method: 'POST', body: body(), duplex: 'half', signal })
    // one that a test leaves unanswered is cut with its front, and that is no failure of the test
    asked.catch(() => undefined)
    return asked
  })

/** A body that has begun, does not say its length, and never goes on. */
const slowBody = (): ReadableStream<Uint8Array> =>
  new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array(1_000)) })

afterEach(stopAll)

describe('a crowd of large writes at the front', () => {
  it('has a few from one address in the app at a time, and the rest as those are done', async () => {
    const { url, held, done } = await serveWrites(FOR_GOOD)
    const asked = writes(url, AT_ONCE + 2)
    await until(() => held.length === AT_ONCE)
    await pause(30)
    expect(held).toHaveLength(AT_ONCE)
    for (let next = 0; next < asked.length; next++) {
      await until(() => held.length > next)
      done(held[next])
    }
    const answers = await Promise.all((await Promise.all(asked)).map((answer) => answer.text()))
    expect(answers).toEqual(asked.map(() => 'done'))
  })

  it('holds up nothing that says it is small, as a sign-in or a publication', async () => {
    const { url, held } = await serveWrites(FOR_GOOD)
    writes(url, AT_ONCE + IN_LINE + 1)
    await until(() => held.length === AT_ONCE)
    writes(url, 3, () => 'x')
    await until(() => held.length === AT_ONCE + 3)
  })

  it('keeps a place while a body is on its way, since that is what weighs', async () => {
    const { url, held } = await serveWrites({ keepMs: 20 })
    writes(url, AT_ONCE, slowBody)
    await until(() => held.length === AT_ONCE)
    writes(url, 1)
    await pause(80)
    expect(held).toHaveLength(AT_ONCE)
  })

  it('gives the place of an action on a while after its body has come, as of a publication', async () => {
    const { url, held } = await serveWrites({ keepMs: 20 })
    writes(url, AT_ONCE + 1)
    await until(() => held.length === AT_ONCE + 1)
  })

  it('keeps the place of a stretch of a file until it is answered, since the app holds it that long', async () => {
    const { url, held, done } = await serveWrites({ keepMs: 20 })
    writes(url, AT_ONCE, () => STRETCH)
    await until(() => held.length === AT_ONCE)
    writes(url, 1)
    await pause(200)
    expect(held).toHaveLength(AT_ONCE)
    done(held[0])
    await until(() => held.length === AT_ONCE + 1)
  })

  it('ends a write whose body does not come whole in time, says so, and gives its place on', async () => {
    const { url, held, told } = await serveWrites({ ...FOR_GOOD, bodyMs: 60 })
    const slow = writes(url, AT_ONCE, slowBody)
    await until(() => held.length === AT_ONCE)
    writes(url, 1)
    await until(() => held.length === AT_ONCE + 1)
    const ends = (await Promise.allSettled(slow)).map(({ status }) => status)
    expect(ends).toEqual(slow.map(() => 'rejected'))
    expect(told).toEqual(['a write was ended: its body took too long to come'])
  })

  it('leaves a write alone once its body is whole, however long its answer takes', async () => {
    const { url, held, told, done } = await serveWrites({ ...FOR_GOOD, bodyMs: 40 })
    const [asked] = writes(url, 1)
    await until(() => held.length === 1)
    await pause(120)
    done(held[0])
    expect([(await asked)?.status, told]).toEqual([200, []])
  })

  it('says nothing of a body whose sender left, and gives their place on', async () => {
    const { url, held, told } = await serveWrites({ ...FOR_GOOD, bodyMs: 80 })
    const leaving = new AbortController()
    writes(url, AT_ONCE, slowBody, leaving.signal)
    await until(() => held.length === AT_ONCE)
    writes(url, 1)
    leaving.abort()
    await until(() => held.length === AT_ONCE + 1)
    await pause(160)
    expect(told).toEqual([])
  })

  it('turns away what finds no room to wait, and says what it was', async () => {
    const { url, seen, told } = await serveWrites(FOR_GOOD)
    const turnedAway = await Promise.race(writes(url, AT_ONCE + IN_LINE + 1))
    expect([turnedAway.status, markOf(turnedAway)]).toEqual([503, `${ORIGIN_MARK.refused}:busy`])
    expect(told).toEqual(['a write was turned away: too many were asked for at once'])
    expect(seen).toHaveLength(AT_ONCE)
  })
})
