import type { ServerResponse } from 'node:http'

import { afterEach, describe, expect, it } from 'vitest'

import { openEnvelope } from '../src/lib/origin/envelope'
import { ORIGIN_MARK } from '../src/lib/origin/headers'
import { SESSION_COOKIE_NAME } from '../src/lib/supabase/session-cookie'

import { LARGEST } from './rooms'
import { stopAll } from './stand-in'
import { ask, markOf, pause, PATIENCE_MS, serve, until } from './stand-in-front'
import type { Times } from './times'

const MIB = 1024 * 1024
/** Longer than any test: a place comes back because it was given back, never because its time was over. */
const FOR_GOOD = { keepMs: 600_000 }

/** Ten minutes of sound and two seconds of each neighbour's at 32 kbit/s (`addons/media/uwu_media/clips/hear.py`). */
const SOUND = { target: '/api/engine-model', body: Buffer.alloc(2_416_000) }
/** Six hours of video, each piece asked for at the same moment (`Hear the chunk` in `n8n-workflow.json`). */
const PIECES = 36
/** How many sounds the app has at once, and how many of them from one address: what `rooms.ts` has room for. */
const SOUNDS_AT_ONCE = 20
const SOUNDS_OF_ONE = 19

const STRETCH = { target: '/api/clips/a/source', body: Buffer.alloc(8 * MIB) }
const STRETCHES_OF_ONE = 5
const ACTION = { target: '/login', body: Buffer.alloc(2 * MIB) }
const ACTIONS_OF_ONE = 6

const MY_SESSION = `${SESSION_COOKIE_NAME}=base64-mine`

type Sent = Parameters<typeof ask>[2] & { readonly target: string }

/** So many of the same at once. One that a test leaves unanswered is cut with its front, and is no failure of the test. */
const sendAll = (url: string, many: number, { target, ...init }: Sent): Promise<Response>[] =>
  Array.from({ length: many }, () => {
    const asked = ask(url, target, { method: 'POST', duplex: 'half', ...init })
    asked.catch(() => undefined)
    return asked
  })

/** An app that takes every request in and answers each only once it is told to; `inside.most` is how many it ever had at once. */
async function serveHeld(times?: Partial<Times>) {
  const held: ServerResponse[] = []
  const inside = { most: 0 }
  const front = await serve((req, res) => {
    req.resume()
    held.push(res)
    inside.most = Math.max(inside.most, held.filter((each) => !each.writableEnded).length)
  }, times)
  const done = (res: ServerResponse | undefined): unknown => res?.end('done')
  /** Answers so many, each once it has come in: a place is given back before the next one needs it. */
  const answerAll = async (many: number): Promise<void> => {
    for (let next = 0; next < many; next++) {
      await until(() => held.length > next)
      done(held[next])
    }
  }
  return { ...front, held, inside, done, answerAll }
}

/** So many bytes, and then nothing: whoever sends them never says that this was all. */
const bodyThatStops = (bytes: number): ReadableStream<Uint8Array> =>
  new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array(bytes)) })

type Who = Pick<Sent, 'address' | 'signal'> & { readonly cookie?: string }

/** So many requests that say their body is so long, begin it and never go on: each has a body of its own. */
const sendSlow = (
  url: string,
  many: number,
  { target, length }: { readonly target: string; readonly length: number },
  whoIs: (i: number) => Who = () => ({}),
): Promise<Response>[] =>
  Array.from({ length: many }, (_, i) => {
    const { cookie, ...from } = whoIs(i)
    const headers = { 'content-length': String(length), ...(cookie && { cookie }) }
    return sendAll(url, 1, { target, body: bodyThatStops(1_000), headers, ...from })
  }).flat()

const statusesOf = async (asked: Promise<Response>[]): Promise<number[]> =>
  (await Promise.all(asked)).map(({ status }) => status)

afterEach(stopAll)

describe('the sounds of a long video', () => {
  it('are all heard, though they come at once from one address', async () => {
    const { url, held, inside, told, answerAll } = await serveHeld({ keepMs: 40, waitMs: 100 })
    const asked = sendAll(url, PIECES, SOUND)
    await until(() => held.length === SOUNDS_OF_ONE)
    await pause(200)
    await answerAll(PIECES)
    expect([await statusesOf(asked), told]).toEqual([Array(PIECES).fill(200), []])
    expect(inside.most).toBe(SOUNDS_OF_ONE)
  })

  it('are never more at once than the app has room for, wherever they come from, and none is lost', async () => {
    const { url, held, inside, answerAll } = await serveHeld({ keepMs: 40 })
    const asked = ['198.51.100.1', '198.51.100.2', '198.51.100.3'].flatMap((address, i) =>
      sendAll(url, i < 2 ? 27 : 26, { ...SOUND, address }),
    )
    await until(() => held.length === SOUNDS_AT_ONCE)
    await pause(200)
    await answerAll(asked.length)
    expect(await statusesOf(asked)).toEqual(Array(80).fill(200))
    expect(inside.most).toBe(SOUNDS_AT_ONCE)
  })

  it('keep their places until the app is done with them, whether anybody still waits or not', async () => {
    const { url, held, done } = await serveHeld(FOR_GOOD)
    const leaving = new AbortController()
    sendAll(url, SOUNDS_OF_ONE, { ...SOUND, signal: leaving.signal })
    await until(() => held.length === SOUNDS_OF_ONE)
    leaving.abort()
    sendAll(url, 1, SOUND)
    await pause(100)
    expect(held).toHaveLength(SOUNDS_OF_ONE)
    done(held[0])
    await until(() => held.length === SOUNDS_OF_ONE + 1)
  })

  it('that wait past their asker’s patience are answered all the same, through the envelope', async () => {
    const { url, held, done } = await serveHeld(FOR_GOOD)
    sendAll(url, SOUNDS_OF_ONE, SOUND)
    await until(() => held.length === SOUNDS_OF_ONE)
    const response = await ask(url, SOUND.target, {
      method: 'POST',
      body: SOUND.body,
      unwraps: true,
    })
    expect([markOf(response), held.length]).toEqual([ORIGIN_MARK.envelope, SOUNDS_OF_ONE])
    done(held[0])
    await until(() => held.length === SOUNDS_OF_ONE + 1)
    done(held[SOUNDS_OF_ONE])
    const answer = await openEnvelope(response.body as ReadableStream<Uint8Array>, {
      silenceMs: 2_000,
    })
    expect([answer.status, await new Response(answer.body).text()]).toEqual([200, 'done'])
  })

  it('that no place came for are told to come back, inside an envelope as well', async () => {
    const { url, held, seen, told } = await serveHeld({ ...FOR_GOOD, bodyWaitMs: PATIENCE_MS * 4 })
    sendAll(url, SOUNDS_OF_ONE, SOUND)
    await until(() => held.length === SOUNDS_OF_ONE)
    const [plain, wrapped] = await Promise.all([
      ask(url, SOUND.target, { method: 'POST', body: SOUND.body }),
      ask(url, SOUND.target, { method: 'POST', body: SOUND.body, unwraps: true }),
    ])
    expect([plain.status, markOf(plain)]).toEqual([503, `${ORIGIN_MARK.refused}:busy`])
    const answer = await openEnvelope(wrapped.body as ReadableStream<Uint8Array>, {
      silenceMs: 2_000,
    })
    expect(answer.status).toBe(503)
    const headers = new Headers(answer.headers as [string, string][])
    expect(headers.get('retry-after')).toBe('60')
    expect(await new Response(answer.body).json()).toMatchObject({ error: 'away' })
    expect(told).toEqual(['a sound was turned away: too many were asked for at once'])
    expect(seen).toHaveLength(SOUNDS_OF_ONE)
  })
})

describe('a stretch of a file', () => {
  it('keeps its place until it is answered, since the app holds it that long', async () => {
    const { url, held, done } = await serveHeld({ keepMs: 20 })
    sendAll(url, STRETCHES_OF_ONE + 1, STRETCH)
    await until(() => held.length === STRETCHES_OF_ONE)
    await pause(200)
    expect(held).toHaveLength(STRETCHES_OF_ONE)
    done(held[0])
    await until(() => held.length === STRETCHES_OF_ONE + 1)
  })
})

describe('a large write', () => {
  it('waits for those before it, and is answered as they are done', async () => {
    const { url, held, answerAll } = await serveHeld(FOR_GOOD)
    const asked = sendAll(url, ACTIONS_OF_ONE + 2, ACTION)
    await until(() => held.length === ACTIONS_OF_ONE)
    await pause(50)
    expect(held).toHaveLength(ACTIONS_OF_ONE)
    await answerAll(asked.length)
    expect(await statusesOf(asked)).toEqual(asked.map(() => 200))
  })

  it('gives its place on a while after the app has it, as a publication that runs for minutes', async () => {
    const { url, held } = await serveHeld({ keepMs: 20 })
    sendAll(url, ACTIONS_OF_ONE + 1, ACTION)
    await until(() => held.length === ACTIONS_OF_ONE + 1)
  })

  it('leaves its room at the door to the next one as soon as the app has it', async () => {
    const { url, held, told } = await serveHeld({ ...FOR_GOOD, waitMs: 400 })
    const mine = { ...ACTION, headers: { cookie: MY_SESSION } }
    // a session has room for five in the app and for four more at the door
    sendAll(url, 9, mine)
    await until(() => held.length === 5)
    await pause(600)
    expect(told).toEqual([])
    sendAll(url, 1, mine)
    await until(() => told.length > 0)
    expect(told).toEqual(['a write was turned away: too many were asked for at once'])
  })

  it('holds up nothing that says it is small, as a sign-in or a publication', async () => {
    const { url, held } = await serveHeld(FOR_GOOD)
    sendAll(url, ACTIONS_OF_ONE + 2, ACTION)
    await until(() => held.length === ACTIONS_OF_ONE)
    sendAll(url, 3, { target: '/login', body: 'x' })
    await until(() => held.length === ACTIONS_OF_ONE + 3)
  })

  it('reaches the app as it was sent', async () => {
    const { url } = await serve((req, res) => {
      let sum = 0
      req.on('data', (piece: Buffer) => piece.forEach((byte) => (sum += byte)))
      req.once('end', () => res.end(`${sum} ${req.headers['content-length']}`))
    })
    const sent = { method: 'POST', body: Buffer.alloc(100_000, 3) }
    expect(await (await ask(url, '/login', sent)).text()).toBe('300000 100000')
  })
})

describe('a body no door of the app would take', () => {
  const DOORS = [
    ['sound', SOUND.target],
    ['file', STRETCH.target],
    ['write', ACTION.target],
  ] as const
  /** What is left of a body that was refused may not be read as the next request of its connection. */
  const refusalOf = async ([asked]: Promise<Response>[]): Promise<unknown[]> => {
    const answer = (await asked)!
    return [answer.status, markOf(answer), answer.headers.get('connection')]
  }

  it.each(DOORS)(
    'is refused by its length alone, and the largest is not: a %s',
    async (kind, target) => {
      const { url, held, seen, told, done } = await serveHeld()
      const [largest] = sendAll(url, 1, { target, body: Buffer.alloc(LARGEST[kind]) })
      await until(() => held.length === 1)
      done(held[0])
      expect((await largest)?.status).toBe(200)
      const larger = sendSlow(url, 1, { target, length: LARGEST[kind] + 1 })
      expect([await refusalOf(larger), seen.length]).toEqual([[413, ORIGIN_MARK.app, 'close'], 1])
      expect(told).toEqual([`a ${kind} was refused: it is too large`])
    },
  )

  it.each(DOORS)('is one that does not say how long it is: a %s', async (kind, target) => {
    const { url, seen, told } = await serveHeld()
    const unsaid = sendAll(url, 1, { target, body: bodyThatStops(1_000) })
    expect([await refusalOf(unsaid), seen.length]).toEqual([[411, ORIGIN_MARK.app, 'close'], 0])
    expect(told).toEqual([`a ${kind} was refused: it does not say how long it is`])
  })
})

describe('a body whose type is longer than any we take', () => {
  /** Next looks through a form posted at any page for these words, and through all of it for each of them. */
  const LONG = { 'content-type': `multipart/form-data; boundary=${'-'.repeat(2_000)}` }

  it.each([
    ['small, which nothing else would hold back', 'x'],
    ['large', Buffer.alloc(100_000)],
  ])('is refused before the app hears of it: one that is %s', async (_, body) => {
    const { url, seen, told } = await serveHeld()
    const answer = await ask(url, '/login', { method: 'POST', body, headers: LONG })
    const said = [answer.status, markOf(answer), answer.headers.get('connection')]
    expect([said, seen.length]).toEqual([[400, ORIGIN_MARK.app, 'close'], 0])
    expect(told).toEqual(['a request was refused: its type is longer than any we take'])
  })
})

describe('a body that comes slowly', () => {
  const ELSEWHERE = ['198.51.100.1', '198.51.100.2', '198.51.100.3', '198.51.100.4']
  const SLOW_WRITE = { target: ACTION.target, length: 100_000 }
  /** The slow ones that were ended: with their end anybody else comes in. */
  const endedOf = (told: readonly string[]) => told.filter((line) => line.includes('was ended'))

  it.each([
    ['without a session', ELSEWHERE, () => undefined],
    // no more than a claim until the app has read it
    [
      'by two who say they have sessions',
      ELSEWHERE.slice(0, 2),
      (i: number) => `${MY_SESSION}${i}`,
    ],
  ])('has no place in the app and keeps nobody’s out, sent %s', async (_, addresses, cookieOf) => {
    for (const { target, body } of [STRETCH, ACTION]) {
      const { url, held, seen, told, done } = await serveHeld()
      sendSlow(url, 16 * addresses.length, { target, length: body.length }, (i) => ({
        address: addresses[i % addresses.length],
        cookie: cookieOf(i),
      }))
      await pause(100)
      const [mine] = sendAll(url, 1, { target, body, headers: { cookie: MY_SESSION } })
      await until(() => held.length === 1)
      expect(endedOf(told)).toEqual([])
      done(held[0])
      expect([(await mine)?.status, seen.length]).toEqual([200, 1])
    }
  })

  it('leaves an engine its way in, though one address sends all the sounds it may', async () => {
    const { url, held, told } = await serveHeld()
    const largest = { target: SOUND.target, length: LARGEST.sound }
    sendSlow(url, 60, largest, () => ({ address: ELSEWHERE[0] }))
    await pause(100)
    sendAll(url, 1, SOUND)
    await until(() => held.length === 1)
    expect(endedOf(told)).toEqual([])
  })

  it('is ended once it stands still, which is told, and its room is given on', async () => {
    const { url, held, told } = await serveHeld({ paceMs: 60 })
    const standing = sendSlow(url, 1, SLOW_WRITE)
    await pause(20)
    sendAll(url, 1, { target: '/login', body: new Uint8Array(100_000) })
    const [ended] = await Promise.allSettled(standing)
    expect(ended?.status).toBe('rejected')
    await until(() => held.length === 1)
    expect(told).toEqual(['a write was ended: its body took too long to come'])
  })

  it('is said nothing of when its sender leaves', async () => {
    const { url, held, told } = await serveHeld()
    const leaving = new AbortController()
    sendSlow(url, 1, SLOW_WRITE, () => ({ signal: leaving.signal }))
    await pause(50)
    leaving.abort()
    sendSlow(url, 1, SLOW_WRITE)
    await pause(50)
    expect([held, told]).toEqual([[], []])
  })
})
