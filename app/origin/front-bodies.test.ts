import type { ServerResponse } from 'node:http'

import { afterEach, describe, expect, it } from 'vitest'

import { openEnvelope } from '../src/lib/origin/envelope'
import { ORIGIN_MARK } from '../src/lib/origin/headers'
import { SESSION_COOKIE_NAME } from '../src/lib/supabase/session-cookie'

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
const ACTION = { target: '/login', body: Buffer.alloc(4 * MIB) }
const ACTIONS_OF_ONE = 3

const MY_SESSION = `${SESSION_COOKIE_NAME}=base64-mine`

type Sent = Parameters<typeof ask>[2] & { readonly target: string }

/** So many of the same at once. One that a test leaves unanswered is cut with its front, and is no failure of the test. */
const sendAll = (url: string, many: number, { target, ...init }: Sent): Promise<Response>[] =>
  Array.from({ length: many }, () => {
    const asked = ask(url, target, { method: 'POST', duplex: 'half', ...init })
    asked.catch(() => undefined)
    return asked
  })

/** An app that takes every request in and answers each only once it is told to. */
async function serveHeld(times?: Partial<Times>) {
  const held: ServerResponse[] = []
  const front = await serve((req, res) => {
    req.resume()
    held.push(res)
  }, times)
  return { ...front, held, done: (res: ServerResponse | undefined): unknown => res?.end('done') }
}

/** An app that takes so long over each, and how many it ever had at once. */
async function serveHearing(hearsMs: number, times?: Partial<Times>) {
  const inside = { now: 0, most: 0 }
  const front = await serve((req, res) => {
    inside.now += 1
    inside.most = Math.max(inside.most, inside.now)
    req.resume().once('end', () =>
      setTimeout(() => {
        inside.now -= 1
        res.end('heard')
      }, hearsMs),
    )
  }, times)
  return { ...front, inside }
}

/** A body that has begun, does not say its length, and never goes on. */
const slowBody = (): ReadableStream<Uint8Array> =>
  new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array(1_000)) })

const statusesOf = async (asked: Promise<Response>[]): Promise<number[]> =>
  (await Promise.all(asked)).map(({ status }) => status)

afterEach(stopAll)

describe('the sounds of a long video', () => {
  it('are all heard, though they come at once from one address', async () => {
    const { url, inside, told } = await serveHearing(300, { keepMs: 40, waitMs: 100 })
    const statuses = await statusesOf(sendAll(url, PIECES, SOUND))
    expect([statuses, told]).toEqual([Array(PIECES).fill(200), []])
    expect(inside.most).toBe(SOUNDS_OF_ONE)
  })

  it('are never more at once than the app has room for, wherever they come from, and none is lost', async () => {
    const { url, inside } = await serveHearing(300, { keepMs: 40 })
    const asked = ['198.51.100.1', '198.51.100.2', '198.51.100.3'].flatMap((address, i) =>
      sendAll(url, i < 2 ? 27 : 26, { ...SOUND, address }),
    )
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
    const headers = new Headers(answer.headers.map(([name, value]) => [name, value]))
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
    const { url, held, done } = await serveHeld(FOR_GOOD)
    const asked = sendAll(url, ACTIONS_OF_ONE + 2, ACTION)
    await until(() => held.length === ACTIONS_OF_ONE)
    await pause(50)
    expect(held).toHaveLength(ACTIONS_OF_ONE)
    for (let next = 0; next < asked.length; next++) {
      await until(() => held.length > next)
      done(held[next])
    }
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
    // a session has room for two in the app and for three more at the door
    sendAll(url, 5, mine)
    await until(() => held.length === 2)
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

  it('reaches the app as it was sent, whether it said its length or not', async () => {
    const { url } = await serve((req, res) => {
      let sum = 0
      req.on('data', (piece: Buffer) => piece.forEach((byte) => (sum += byte)))
      req.once('end', () => {
        const { 'content-length': length, 'transfer-encoding': coding } = req.headers
        res.end(`${sum} ${length} ${coding}`)
      })
    })
    const bytes = Buffer.alloc(100_000, 3)
    const said = { method: 'POST', body: bytes }
    expect(await (await ask(url, '/login', said)).text()).toBe('300000 100000 undefined')
    const pieces = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes)
        controller.enqueue(bytes)
        controller.close()
      },
    })
    const unsaid = { method: 'POST', body: pieces, duplex: 'half' } as const
    expect(await (await ask(url, '/login', unsaid)).text()).toBe('600000 undefined chunked')
  })

  it('is refused when it is more than any door takes, and the app never hears of it', async () => {
    const { url, seen } = await serveHeld()
    const [said] = sendAll(url, 1, { target: '/login', body: Buffer.alloc(10 * MIB + 1) })
    expect([(await said)?.status, seen.length]).toEqual([413, 0])
  })
})

describe('a body that comes slowly', () => {
  it('has no place in the app, and whoever sends it without a session keeps nobody’s file out', async () => {
    const { url, held, seen, done } = await serveHeld()
    for (const address of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) {
      sendAll(url, 8, { target: STRETCH.target, body: slowBody(), address })
    }
    await pause(100)
    const [upload] = sendAll(url, 1, { ...STRETCH, headers: { cookie: MY_SESSION } })
    await until(() => held.length === 1)
    done(held[0])
    expect([(await upload)?.status, seen.length]).toEqual([200, 1])
  })

  it('is ended once it stands still, which is told, and its room is given on', async () => {
    const { url, held, told } = await serveHeld({ paceMs: 60 })
    const slow = sendAll(url, 1, { target: '/login', body: slowBody() })
    await pause(20)
    sendAll(url, 1, { target: '/login', body: new Uint8Array(100_000) })
    const [ended] = await Promise.allSettled(slow)
    expect(ended?.status).toBe('rejected')
    await until(() => held.length === 1)
    expect(told).toEqual(['a write was ended: its body took too long to come'])
  })

  it('is said nothing of when its sender leaves', async () => {
    const { url, held, told } = await serveHeld()
    const leaving = new AbortController()
    sendAll(url, 1, { target: '/login', body: slowBody(), signal: leaving.signal })
    await pause(50)
    leaving.abort()
    sendAll(url, 1, { target: '/login', body: slowBody() })
    await pause(50)
    expect([held, told]).toEqual([[], []])
  })
})
