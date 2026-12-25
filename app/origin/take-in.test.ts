import { PassThrough } from 'node:stream'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { STRETCH_MAX_BYTES } from '../src/lib/templates/content-repost/source-file'

import { BODY_MOST, takeIn, type TakenIn } from './take-in'
import { TIMES } from './times'

const KIB = 1024
const PATTERN = Buffer.from(Array.from({ length: 251 }, (_, i) => i))

/** A request whose body the test writes, and what becomes of it once it is taken in with the times that ship. */
function coming(length?: number) {
  const headers = length === undefined ? {} : { 'content-length': String(length) }
  const req = Object.assign(new PassThrough({ highWaterMark: 32 * KIB * KIB }), { headers })
  let taken: TakenIn | undefined
  void takeIn(req, TIMES).then((result) => (taken = result))
  /** Sends so much each second until the body is whole or was given up; says after how many seconds that was. */
  const sendEachSecond = async (piece: number, whole: number): Promise<number> => {
    let seconds = 0
    for (let sent = 0; !taken && seconds < 1_000; seconds++) {
      const next = Math.min(piece, whole - sent)
      if (next > 0) req.write(Buffer.alloc(next, 1))
      sent += next
      if (sent === whole) req.end()
      await vi.advanceTimersByTimeAsync(1_000)
    }
    return seconds
  }
  return { req, sendEachSecond, becomes: () => taken }
}

const soon = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('a body taken in whole', () => {
  it('is every byte that came, in one piece, whether it said how many or not', async () => {
    const pieces = [PATTERN, Buffer.alloc(70_000, 7), PATTERN]
    const whole = Buffer.concat(pieces)
    for (const length of [whole.length, undefined]) {
      const { req, becomes } = coming(length)
      for (const piece of pieces) req.write(piece)
      req.end()
      await soon()
      const taken = becomes()
      expect(taken?.came && whole.equals(taken.body)).toBe(true)
    }
  })

  it('comes from an honest slow line: the largest stretch of a file in a little under three minutes', async () => {
    const { sendEachSecond, becomes } = coming(STRETCH_MAX_BYTES)
    expect(await sendEachSecond(Math.ceil(STRETCH_MAX_BYTES / 170), STRETCH_MAX_BYTES)).toBe(170)
    expect(becomes()).toMatchObject({ came: true })
  })

  it('may be small and slow, as long as it is whole before anybody looks', async () => {
    const { sendEachSecond, becomes } = coming(100 * KIB)
    expect(await sendEachSecond(8 * KIB, 100 * KIB)).toBe(13)
    expect(becomes()).toMatchObject({ came: true })
  })

  it('leaves nothing behind on its request: that lives as long as the answer takes', async () => {
    const { req, becomes } = coming(3)
    const before = ['data', 'end', 'close'].map((event) => new PassThrough().listenerCount(event))
    req.end('abc')
    await soon()
    expect(becomes()?.came).toBe(true)
    expect(['data', 'end', 'close'].map((event) => req.listenerCount(event))).toEqual(before)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a body given up', () => {
  it('is one that comes in a trickle: a byte now and then holds nothing longer than a first look', async () => {
    const { sendEachSecond, becomes } = coming()
    expect(await sendEachSecond(1, 1_000)).toBe(TIMES.paceMs / 1_000)
    expect(becomes()).toEqual({ came: false, why: 'slow' })
  })

  it('is one that began well and stands still', async () => {
    const { req, becomes } = coming(STRETCH_MAX_BYTES)
    req.write(Buffer.alloc(4 * KIB * KIB))
    await vi.advanceTimersByTimeAsync(2 * TIMES.paceMs - 1)
    expect(becomes()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(becomes()).toEqual({ came: false, why: 'slow' })
  })

  it('is one below sixteen kilobytes a second, and no other', async () => {
    const below = coming(BODY_MOST)
    expect(await below.sendEachSecond(15 * KIB, BODY_MOST)).toBe(TIMES.paceMs / 1_000)
    expect(below.becomes()).toEqual({ came: false, why: 'slow' })
    // that one goes on for as long as any may take
    const above = coming(BODY_MOST)
    expect(await above.sendEachSecond(17 * KIB, BODY_MOST)).toBe(TIMES.bodyMs / 1_000)
    expect(above.becomes()).toEqual({ came: false, why: 'slow' })
  })

  it('is one that turns out larger than any door takes', async () => {
    const { req, becomes } = coming()
    req.write(Buffer.alloc(BODY_MOST))
    await soon()
    expect(becomes()).toBeUndefined()
    req.write('x')
    await soon()
    expect(becomes()).toEqual({ came: false, why: 'large' })
  })

  it('is one whose sender left', async () => {
    const { req, becomes } = coming(10)
    req.write('abc')
    await soon()
    req.destroy()
    await soon()
    expect(becomes()).toEqual({ came: false, why: 'left' })
  })
})
