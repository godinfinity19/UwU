import http from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { drained, patternedClip } from '@/test/patterned-clip'

import { ClipEndedEarly } from './clip-bytes'
import { carrying, ClipWentOn, sized } from './sized-body'

/**
 * A clip sent at the length it was said to have, in both homes of the app: against a real server for
 * Node, and with a stand-in for the one class only a Worker has.
 */

const MIB = 1024 * 1024

type Arrived = { readonly headers: http.IncomingHttpHeaders; readonly bytes: number }

let server: http.Server
let address: string
let arrived: Arrived[]

beforeEach(async () => {
  arrived = []
  server = http.createServer((req, res) => {
    let bytes = 0
    req.on('data', (piece: Buffer) => (bytes += piece.length))
    req.on('end', () => {
      arrived.push({ headers: req.headers, bytes })
      res.end('taken')
    })
    req.on('error', () => undefined)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})

afterEach(() => {
  vi.unstubAllGlobals()
  server.closeAllConnections()
  server.close()
})

const REQUEST = { method: 'POST', headers: { 'content-type': 'video/mp4' } } as const
const send = (length: number, declared = length): Promise<Response> =>
  fetch(address, carrying({ body: patternedClip(length).body, length: declared }, REQUEST))

describe('an upload’s request on our own server', () => {
  it('says the clip’s length and sends the clip at it, never in chunks of no known total', async () => {
    expect(await (await send(300_000)).text()).toBe('taken')
    expect(arrived).toHaveLength(1)
    expect(arrived[0]).toMatchObject({
      headers: { 'content-length': '300000', 'content-type': 'video/mp4' },
      bytes: 300_000,
    })
    expect(arrived[0]?.headers).not.toHaveProperty('transfer-encoding')
  })

  it('fails when the clip ends before its length, and does not wait for the rest', async () => {
    const error: Error = await send(1_000, 1_001).then(
      () => new Error('it was taken'),
      (thrown: Error) => thrown,
    )
    expect(error.cause ?? error).toBeInstanceOf(ClipEndedEarly)
    expect(arrived).toEqual([])
  })

  it('fails when the clip goes on past its length, and does not wait for ever', async () => {
    const error: Error = await send(3 * MIB, 2 * MIB).then(
      () => new Error('it was taken'),
      (thrown: Error) => thrown,
    )
    expect(error.cause ?? error).toBeInstanceOf(ClipWentOn)
    expect(arrived).toEqual([])
  })
})

describe('an upload’s request on a Worker', () => {
  it('leaves the length to the stream that a Worker reads it from', async () => {
    const made: number[] = []
    class FixedLengthStream extends TransformStream<Uint8Array, Uint8Array> {
      constructor(length: number) {
        super()
        made.push(length)
      }
    }
    vi.stubGlobal('FixedLengthStream', FixedLengthStream)
    const init = carrying(patternedClip(500), REQUEST)
    expect(init.headers).toEqual({ 'content-type': 'video/mp4' })
    expect(made).toEqual([500])
    expect(await new Response(init.body).arrayBuffer()).toHaveProperty('byteLength', 500)
  })
})

describe('an answer that streams a clip', () => {
  it('is broken off, never passed off as whole, when the clip is not as long as was said', async () => {
    const short = { body: patternedClip(1_000).body, length: 1_001 }
    await expect(drained(sized(short))).rejects.toBeInstanceOf(ClipEndedEarly)
  })

  it('reads nothing of the clip before it is asked for, and lets the engine go when its reader leaves', async () => {
    const letGo = vi.fn()
    const pulled = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) =>
      controller.enqueue(new Uint8Array(10)),
    )
    const body = new ReadableStream<Uint8Array>(
      { pull: pulled, cancel: letGo },
      { highWaterMark: 0 },
    )
    const reader = sized({ body, length: 1_000 }).getReader()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(pulled).not.toHaveBeenCalled()
    await reader.read()
    await reader.cancel()
    expect(letGo).toHaveBeenCalledTimes(1)
  })

  it('lets the engine go when the clip goes on past its length', async () => {
    const letGo = vi.fn()
    const long = patternedClip(3 * MIB, { cancel: letGo })
    await expect(drained(sized({ body: long.body, length: MIB }))).rejects.toBeInstanceOf(
      ClipWentOn,
    )
    expect(letGo).toHaveBeenCalledTimes(1)
  })
})
