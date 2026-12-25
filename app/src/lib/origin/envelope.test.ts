import { describe, expect, it } from 'vitest'

import {
  ALIVE,
  BODY_FRAME_MAX,
  END,
  HEAD_MAX,
  bodyFrames,
  headFrame,
  openEnvelope,
} from './envelope'

const SILENCE_MS = 200
const text = (value: string): Uint8Array => new TextEncoder().encode(value)

const joined = (parts: readonly Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts))

/** A stream that hands out exactly these pieces, then ends, breaks or falls silent. */
function streamOf(parts: readonly Uint8Array[], after: 'ends' | 'breaks' | 'waits' = 'ends') {
  const seen = { asked: 0, cancelled: false }
  const left = [...parts]
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        seen.asked += 1
        const part = left.shift()
        if (part) controller.enqueue(part)
        else if (after === 'ends') controller.close()
        else if (after === 'breaks') controller.error(new Error('the connection dropped'))
        else return new Promise(() => {})
      },
      cancel() {
        seen.cancelled = true
      },
    },
    { highWaterMark: 0 },
  )
  return { stream, seen }
}

const HEAD = headFrame({
  status: 201,
  headers: [
    ['content-type', 'text/plain'],
    ['Set-Cookie', 'a=1; Path=/'],
    ['Set-Cookie', 'b=2; Path=/'],
  ],
})
const open = (parts: readonly Uint8Array[], after?: 'ends' | 'breaks' | 'waits') =>
  openEnvelope(streamOf(parts, after).stream, { silenceMs: SILENCE_MS })

describe('a long answer in its envelope', () => {
  it('comes out as the app gave it: its status, every cookie apart, its body', async () => {
    const answer = await open([
      ALIVE,
      ALIVE,
      HEAD,
      ...bodyFrames(text('one ')),
      ALIVE,
      ...bodyFrames(text('two')),
      END,
    ])
    expect(answer.status).toBe(201)
    expect(answer.headers).toEqual([
      ['content-type', 'text/plain'],
      ['Set-Cookie', 'a=1; Path=/'],
      ['Set-Cookie', 'b=2; Path=/'],
    ])
    expect(await new Response(answer.body).text()).toBe('one two')
  })

  it('comes out the same however the network cut it up', async () => {
    const whole = joined([ALIVE, HEAD, ...bodyFrames(text('a sentence, cut anywhere')), END])
    for (const size of [1, 3, 7, whole.length]) {
      const pieces = Array.from({ length: Math.ceil(whole.length / size) }, (_, i) =>
        whole.slice(i * size, (i + 1) * size),
      )
      const answer = await open(pieces)
      expect(await new Response(answer.body).text()).toBe('a sentence, cut anywhere')
    }
  })

  it('holds a body larger than one frame', async () => {
    const large = new Uint8Array(BODY_FRAME_MAX * 2 + 5).fill(7)
    const frames = bodyFrames(large)
    expect(frames).toHaveLength(6)
    const answer = await open([HEAD, ...frames, END])
    expect(Buffer.from(await new Response(answer.body).arrayBuffer()).equals(large)).toBe(true)
  })

  it('is broken when it ends, or its connection drops, before the app answered', async () => {
    await expect(open([])).rejects.toThrow('ended before it was whole')
    await expect(open([ALIVE, ALIVE])).rejects.toThrow('ended before it was whole')
    await expect(open([HEAD.slice(0, 9)])).rejects.toThrow('ended before it was whole')
    await expect(open([ALIVE], 'breaks')).rejects.toThrow('the connection dropped')
  })

  it('never passes half a body off as whole', async () => {
    const half = joined(bodyFrames(text('half')))
    for (const part of [half, half.slice(0, 7), half.slice(0, 2)]) {
      const answer = await open([HEAD, part])
      await expect(new Response(answer.body).text()).rejects.toThrow('ended before it was whole')
    }
    const dropped = await open([HEAD, ...bodyFrames(text('half'))], 'breaks')
    await expect(new Response(dropped.body).text()).rejects.toThrow('the connection dropped')
  })

  it('is broken when it falls silent, before the answer or in the middle of it', async () => {
    await expect(open([ALIVE], 'waits')).rejects.toThrow('silent')
    const answer = await open([HEAD, ...bodyFrames(text('half'))], 'waits')
    await expect(new Response(answer.body).text()).rejects.toThrow('silent')
  })

  it('is broken when it holds anything but what we write', async () => {
    const frame = (
      kind: number,
      length: number,
      payload: Uint8Array = new Uint8Array(0),
    ): Uint8Array =>
      joined([
        new Uint8Array([
          kind,
          length >>> 24,
          (length >>> 16) & 255,
          (length >>> 8) & 255,
          length & 255,
        ]),
        payload,
      ])
    const notHeads = [
      '',
      '[]',
      '{"status":"200","headers":[]}',
      '{"status":99,"headers":[]}',
      '{"status":600,"headers":[]}',
      '{"status":200}',
      '{"status":200,"headers":[["a"]]}',
      '{"status":200,"headers":[["a",1]]}',
    ]
    for (const body of notHeads)
      await expect(open([frame(1, body.length, text(body))])).rejects.toThrow('no head')
    await expect(open([frame(9, 0)])).rejects.toThrow('unknown')
    await expect(open([...bodyFrames(text('early')), HEAD])).rejects.toThrow('unknown')
    await expect(open([frame(1, HEAD_MAX + 1)])).rejects.toThrow('too large')
    const second = await open([HEAD, HEAD, END])
    await expect(new Response(second.body).text()).rejects.toThrow('unknown')
    const heavy = await open([HEAD, frame(2, BODY_FRAME_MAX + 1)])
    await expect(new Response(heavy.body).text()).rejects.toThrow('too large')
  })

  it('is read only as fast as the asker takes it, and let go when they leave', async () => {
    const { stream, seen } = streamOf([
      HEAD,
      joined(bodyFrames(text('one'))),
      joined(bodyFrames(text('two'))),
      END,
    ])
    const answer = await openEnvelope(stream, { silenceMs: SILENCE_MS })
    expect(seen.asked).toBe(1)
    const reader = answer.body.getReader()
    await reader.read()
    expect(seen.asked).toBe(2)
    await reader.cancel()
    expect(seen.cancelled).toBe(true)
  })

  it('lets the connection go when it is broken', async () => {
    const { stream, seen } = streamOf([ALIVE], 'waits')
    await expect(openEnvelope(stream, { silenceMs: SILENCE_MS })).rejects.toThrow('silent')
    expect(seen.cancelled).toBe(true)
  })
})
