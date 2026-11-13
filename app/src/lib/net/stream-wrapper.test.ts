import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { Transform, type TransformCallback } from 'node:stream'
import { pathToFileURL } from 'node:url'

import type { StreamCreator } from '@opennextjs/aws/types/open-next'
import type { Wrapper } from '@opennextjs/aws/types/overrides'
import { pipeToNodeResponse } from 'next/dist/server/pipe-readable'
import { describe, expect, it, vi } from 'vitest'

import openNextConfig from '../../../open-next.config'

import { isDesignPreviewEnabled, platformAdminIds } from '../env'

import { BODY_HIGH_WATER_MARK, WRAPPER_NAME, backpressureWrapper, createBodyChannel } from './stream-wrapper'

/**
 * A streamed response on the Worker waits for the browser. The body's own rules are checked on its two ends:
 * Node's Writable the server writes into, and the ReadableStream the browser reads. The wrapper is then served
 * a request the way OpenNext's worker serves one, with a route that streams a clip through Next's own
 * `pipeToNodeResponse` into a stand-in for OpenNext's response, beside OpenNext's own `cloudflare-node`
 * wrapper, read from the package the build uses. On workerd it was measured by hand on 2026-11-13, a route
 * streaming 150 MiB read at 2 MiB/s through `wrangler dev`: OpenNext's own wrapper had the whole body made
 * 0.2 s into a 75 s download, workerd up 164 MiB; this one made its last chunk 74 s in, workerd flat; and a
 * reader leaving after 10 s cancelled the route's source 0.1 s later, 1.3 MiB ahead of what was read.
 */

const KIB = 1024
const MIB = 1024 * KIB
/** The writes of the body's own tests: 128 of them fill the queue. */
const SMALL = 8 * KIB
const FITS = BODY_HIGH_WATER_MARK / SMALL
/** A clip's chunk, about what a fetch body hands over at a time, and a clip much larger than the queue. */
const CHUNK = 64 * KIB
const CLIP = 32 * MIB
/** How far a route may run ahead of the browser: the queue, plus a chunk or so in each stream between them. */
const AHEAD_AT_MOST = BODY_HIGH_WATER_MARK + 8 * CHUNK

const range = (count: number): number[] => Array.from({ length: count }, (_, index) => index)
/** `size` bytes, each one `mark`: enough to see a chunk lost or out of order. */
const chunk = (size: number, mark: number): Buffer => Buffer.alloc(size, mark % 256)
/** Time for queued stream work to run: pipes, Transforms and pulls move on ticks, microtasks and immediates. */
const settle = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function eventually(condition: () => boolean, ms = 2000): Promise<boolean> {
  const giveUp = Date.now() + ms
  while (!condition()) {
    if (Date.now() > giveUp) return false
    await settle(5)
  }
  return true
}

const within = (work: Promise<unknown>, ms: number): Promise<'settled' | 'still waiting'> =>
  Promise.race([
    work.then(
      () => 'settled' as const,
      () => 'settled' as const,
    ),
    new Promise<'still waiting'>((resolve) => setTimeout(() => resolve('still waiting'), ms)),
  ])

describe('the body of a streamed response', () => {
  it('takes the server’s writes until 1 MiB waits for the reader, then holds the write that filled it', async () => {
    const { sink } = createBodyChannel(() => undefined)
    const done: number[] = []
    for (const index of range(FITS + 2)) sink.write(chunk(SMALL, index), () => done.push(index))
    await settle()

    expect(BODY_HIGH_WATER_MARK).toBe(MIB)
    expect(done).toEqual(range(FITS - 1))
  })

  it('makes a pipe wait: write() answers false behind the held write, and no drain comes until the reader reads', async () => {
    const { body, sink } = createBodyChannel(() => undefined)
    const answers = range(FITS + 2).map((index) => sink.write(chunk(SMALL, index)))
    let drained = false
    sink.on('drain', () => {
      drained = true
    })
    await settle()
    expect(answers.slice(0, FITS).every(Boolean)).toBe(true)
    expect(answers.slice(FITS)).toEqual([false, false])
    expect(drained).toBe(false)

    const reader = body.getReader()
    for (let read = 0; read < 3; read += 1) await reader.read()
    await settle()
    expect(drained).toBe(true)
  })

  it('lets one held write go each time the reader makes room, and delivers every chunk in order before the end', async () => {
    const { body, sink } = createBodyChannel(() => undefined)
    const total = FITS + 32
    const done: number[] = []
    for (const index of range(total)) sink.write(chunk(SMALL, index), () => done.push(index))
    let finished = false
    sink.end(() => {
      finished = true
    })
    await settle()
    const reader = body.getReader()
    const seen: number[] = []
    const take = async (): Promise<boolean> => {
      const { done: ended, value } = await reader.read()
      if (!ended) seen.push(value[0] ?? -1)
      return !ended
    }

    for (let reads = 1; reads <= 10; reads += 1) {
      await take()
      await settle(5)
      expect(done).toHaveLength(FITS - 1 + reads)
    }
    expect(finished).toBe(false)

    let more = true
    while (more) more = await take()
    await settle()
    expect(seen).toEqual(range(total).map((index) => index % 256))
    expect(done).toEqual(range(total))
    expect(finished).toBe(true)
  })

  it('fails the held write and every later one when the reader cancels, and tells the wrapper why', async () => {
    const reasons: unknown[] = []
    const { body, sink } = createBodyChannel((reason) => reasons.push(reason))
    const outcomes = new Map<number, Error | null | undefined>()
    for (const index of range(FITS + 2)) sink.write(chunk(SMALL, index), (error) => outcomes.set(index, error))
    await settle()
    expect(outcomes.has(FITS - 1)).toBe(false)

    const why = new Error('the tab was closed')
    await body.cancel(why)
    await settle()
    const held = outcomes.get(FITS - 1)
    expect(held).toBeInstanceOf(Error)
    expect(held?.cause).toBe(why)
    expect(outcomes.get(FITS)).toBeInstanceOf(Error)
    expect(outcomes.get(FITS + 1)).toBeInstanceOf(Error)
    expect(reasons).toEqual([why])

    const later = await new Promise<Error | null | undefined>((resolve) => sink.write(chunk(SMALL, 0), resolve))
    expect(later).toBeInstanceOf(Error)
  })

  it('fails at once a write that comes after the reader left', async () => {
    const { body, sink } = createBodyChannel(() => undefined)
    await body.cancel(new Error('the tab was closed'))
    const later = await new Promise<Error | null | undefined>((resolve) => sink.write(chunk(SMALL, 0), resolve))
    expect(later).toBeInstanceOf(Error)
  })

  it('carries the end and an error to the reader, as OpenNext’s own body did', async () => {
    const ended = createBodyChannel(() => undefined)
    ended.sink.end(chunk(SMALL, 7))
    const endedReader = ended.body.getReader()
    expect((await endedReader.read()).value?.[0]).toBe(7)
    expect((await endedReader.read()).done).toBe(true)

    const broken = createBodyChannel(() => undefined)
    const failure = new Error('the engine dropped the connection')
    // a Writable destroyed with an error emits it, as OpenNext's did
    broken.sink.on('error', () => undefined)
    broken.sink.destroy(failure)
    await expect(broken.body.getReader().read()).rejects.toBe(failure)
  })
})

/**
 * The parts of OpenNext's response (`OpenNextNodeResponse`, @opennextjs/aws 4.1.12, `http/openNextResponse.js`)
 * that move a body: a Transform that, on its first write, asks the wrapper for the body and pipes itself into
 * it, and that destroys itself when the wrapper's signal aborts.
 */
class OpenNextResponse extends Transform {
  private headersSent = false

  constructor(private readonly streamCreator: StreamCreator) {
    super()
    streamCreator.abortSignal?.addEventListener('abort', () => {
      this.destroy()
    })
  }

  flushHeaders(): void {
    this.headersSent = true
    this.pipe(this.streamCreator.writeHeaders({ statusCode: 200, cookies: [], headers: { 'content-type': 'video/mp4' } }))
  }

  override _transform(data: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    if (!this.headersSent) this.flushHeaders()
    this.push(data)
    callback()
  }

  override _flush(callback: TransformCallback): void {
    if (!this.headersSent) this.flushHeaders()
    callback()
  }
}

type OpenNextHandler = Parameters<Wrapper['wrapper']>[0]
type Converter = Parameters<Wrapper['wrapper']>[1]
type Route = (streamCreator: StreamCreator) => Promise<void>

/** What the platform hands a request beside the request itself: its variables and bindings, and the request's own abort. */
type Platform = { readonly env?: Record<string, unknown>; readonly abortSignal?: AbortSignal }

/** One request through `wrapper`, as OpenNext's worker makes it; `work` is what the wrapper left to `waitUntil`. */
async function serve(wrapper: Wrapper, route: Route, url = 'https://app.example.test/api/clips/run/clip-1.mp4', platform: Platform = {}) {
  const works: Promise<unknown>[] = []
  const handler: OpenNextHandler = async (_event, options) => {
    await route(options?.streamCreator as StreamCreator)
    return {} as Awaited<ReturnType<OpenNextHandler>>
  }
  const converter = { name: 'edge', convertFrom: async () => ({}), convertTo: async () => undefined } as unknown as Converter
  const fetch = await wrapper.wrapper(handler, converter)
  const context = { waitUntil: (work: Promise<unknown>) => works.push(work) }
  const response = (await fetch(new Request(url), platform.env ?? {}, context, platform.abortSignal)) as Response
  return { response, work: Promise.all(works) }
}

/** A clip's source: `total` bytes in chunks, counting what was pulled out of it and whether it was cancelled. */
function clipSource(total: number) {
  const seen = { pulled: 0, cancelled: false }
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.pulled >= total) {
        controller.close()
        return
      }
      controller.enqueue(chunk(CHUNK, seen.pulled / CHUNK))
      seen.pulled += CHUNK
    },
    cancel() {
      seen.cancelled = true
    },
  })
  return { stream, seen }
}

/** A route handler's streamed answer, sent the way Next sends one. */
const streaming =
  (source: ReadableStream<Uint8Array>): Route =>
  async (streamCreator) => {
    await pipeToNodeResponse(source, new OpenNextResponse(streamCreator) as unknown as ServerResponse)
  }

const fromHere = createRequire(import.meta.url)
const adapterEntry = fromHere.resolve('@opennextjs/cloudflare')
/** A file of OpenNext's Cloudflare adapter, and of the OpenNext core that adapter builds with. */
const adapterFile = (path: string): string => join(dirname(adapterEntry), '..', path)
const coreFile = (path: string): string => createRequire(adapterEntry).resolve(`@opennextjs/aws/${path}`)
const STOCK_WRAPPER = 'overrides/wrappers/cloudflare-node.js'
/** sha256 of `cloudflare-node.js` in @opennextjs/aws 4.1.12, line endings as LF: the file `stream-wrapper.ts` copies. */
const STOCK_WRAPPER_SHA256 = '6a5521bf7978d433b92827e1a472468a7187cfc334f29930e4672d21a5b79a17'
const STOCK_RESPONSE = 'http/openNextResponse.js'
/** sha256 of `openNextResponse.js` in the same release: the response this wrapper's body is written by, and the listener that stops it. */
const STOCK_RESPONSE_SHA256 = '9ccfc422cca4c7108dfc29054df1dc0d967959b395bf67f635826a04f0fbf3aa'

const digestOf = (path: string): string => createHash('sha256').update(readFileSync(coreFile(path), 'utf8').replace(/\r\n/g, '\n')).digest('hex')

const stockWrapper = async (): Promise<Wrapper> => ((await import(pathToFileURL(coreFile(STOCK_WRAPPER)).href)) as { default: Wrapper }).default

describe('the wrapper', () => {
  it('is the one OpenNext’s own wrapper was copied from: when an upgrade changes that file, port the change', () => {
    expect(digestOf(STOCK_WRAPPER)).toBe(STOCK_WRAPPER_SHA256)
  })

  it('is written by the response these tests stand in for: when an upgrade changes that file, compare the stand-in with it', () => {
    // stopping a route whose reader left relies on that file's listener on the wrapper's signal (`OpenNextResponse` here)
    expect(digestOf(STOCK_RESPONSE)).toBe(STOCK_RESPONSE_SHA256)
  })

  it('hands the platform’s variables to the app as OpenNext’s own does: a text one reaches the config module, a binding never', async () => {
    // recorded first, so both are put back afterwards: the wrapper writes the process's own environment
    vi.stubEnv('UWU_DESIGN_PREVIEW', '')
    vi.stubEnv('PLATFORM_ADMIN_USER_IDS', '')
    const nothing: Route = async (streamCreator) => {
      streamCreator.writeHeaders({ statusCode: 204, cookies: [], headers: {} }).end()
    }
    // a binding (a queue, a limiter) is an object; were it copied, the environment would hold what it turns into
    const binding = { send: () => undefined, toString: () => '11111111-1111-4111-8111-111111111111' }
    try {
      const { work } = await serve(backpressureWrapper, nothing, undefined, { env: { UWU_DESIGN_PREVIEW: '1', PLATFORM_ADMIN_USER_IDS: binding } })
      await work
      expect(isDesignPreviewEnabled()).toBe(true)
      expect(platformAdminIds().size).toBe(0)
    } finally {
      vi.unstubAllEnvs()
    }
    expect(isDesignPreviewEnabled()).toBe(false)
  })

  it('still stops the response with the request: the request’s own abort reaches it beside the body’s', async () => {
    const request = new AbortController()
    let handed: AbortSignal | undefined
    const { work } = await serve(
      backpressureWrapper,
      async (streamCreator) => {
        handed = streamCreator.abortSignal
        streamCreator.writeHeaders({ statusCode: 204, cookies: [], headers: {} }).end()
      },
      undefined,
      { abortSignal: request.signal },
    )
    await work
    expect(handed?.aborted).toBe(false)
    request.abort(new Error('the request was aborted'))
    expect(handed?.aborted).toBe(true)
  })

  it('is needed: OpenNext’s own reads a route to its end while the browser has read one chunk', async () => {
    const source = clipSource(CLIP)
    const { response } = await serve(await stockWrapper(), streaming(source.stream))
    await response.body?.getReader().read()
    expect(await eventually(() => source.seen.pulled === CLIP)).toBe(true)
  })

  it('runs a route no more than about 1 MiB ahead of a slow browser, and delivers all of it in order', async () => {
    const source = clipSource(CLIP)
    const { response, work } = await serve(backpressureWrapper, streaming(source.stream))
    const reader = response.body!.getReader()
    let read = 0
    const marks: number[] = []
    const take = async (): Promise<boolean> => {
      const { done, value } = await reader.read()
      if (done) return false
      read += value.byteLength
      marks.push(value[0] ?? -1)
      return true
    }

    for (let reads = 0; reads < 16; reads += 1) {
      await take()
      expect(await eventually(() => source.seen.pulled - read >= BODY_HIGH_WATER_MARK)).toBe(true)
      await settle()
      expect(source.seen.pulled - read).toBeLessThanOrEqual(AHEAD_AT_MOST)
    }

    let more = true
    while (more) more = await take()
    await work
    expect(read).toBe(CLIP)
    expect(marks).toEqual(range(CLIP / CHUNK).map((index) => index % 256))
  })

  it('stops the route when the browser goes away, instead of leaving it waiting for a reader that is gone', async () => {
    const source = clipSource(CLIP)
    const { response, work } = await serve(backpressureWrapper, streaming(source.stream))
    const reader = response.body!.getReader()
    await reader.read()
    expect(await eventually(() => source.seen.pulled >= BODY_HIGH_WATER_MARK)).toBe(true)

    await reader.cancel(new Error('the tab was closed'))
    // the route stops reading its source at once, and has read little of it
    expect(await eventually(() => source.seen.cancelled, 1000)).toBe(true)
    expect(source.seen.pulled).toBeLessThanOrEqual(AHEAD_AT_MOST)
    // And the route itself ends. Not on Node 22, where CI runs: its pipeTo still writes one chunk after the response
    // closed, and Next's writer then waits for a drain that cannot come (measured on node:22.23.4-alpine, the source
    // cancelled 6 ms after the reader left; Node 24 and 26 end the route in 2 ms). Next's, not this wrapper's.
    if (Number(process.versions.node.split('.')[0]) >= 24) expect(await within(work, 1000)).toBe('settled')
  })

  it('answers as OpenNext’s own does in all else: status, headers, cookies, the encoding under wrangler dev, no body for 204, 205, 304', async () => {
    const stock = await stockWrapper()
    const cases: Array<[string, number]> = [
      ['https://app.example.test/page', 200],
      ['http://localhost:8799/page', 200],
      ['https://app.example.test/missing', 404],
      ['https://app.example.test/nothing', 204],
      ['https://app.example.test/reset', 205],
      ['http://localhost:8799/unchanged', 304],
    ]
    for (const [url, statusCode] of cases) {
      const answer = async (wrapper: Wrapper) => {
        const { response, work } = await serve(
          wrapper,
          async (streamCreator) => {
            const sink = streamCreator.writeHeaders({ statusCode, cookies: ['a=1; Path=/', 'b=2; HttpOnly'], headers: { 'content-type': 'text/plain', 'x-trace': 'abc' } })
            sink.end(Buffer.from('hello'))
          },
          url,
        )
        await work
        return { status: response.status, headers: [...response.headers], body: response.body ? await response.text() : null }
      }
      expect(await answer(backpressureWrapper), `${statusCode} ${url}`).toEqual(await answer(stock))
    }
  })

  it('names itself, so the built Worker can be searched for it', () => {
    expect(backpressureWrapper.name).toBe(WRAPPER_NAME)
    expect(backpressureWrapper.supportStreaming).toBe(true)
  })
})

describe('open-next.config.ts', () => {
  it('serves the default function through this wrapper, and leaves the middleware on OpenNext’s', async () => {
    const wrapper = openNextConfig.default.override?.wrapper
    if (typeof wrapper !== 'function') throw new Error('the default function’s wrapper is not given as a module')
    expect(await wrapper()).toBe(backpressureWrapper)
    expect(openNextConfig.middleware).toMatchObject({ external: true, override: { wrapper: 'cloudflare-edge' } })
    expect(openNextConfig.edgeExternals).toContain('node:stream')
  })

  it('passes Cloudflare’s own check in everything but the wrapper, which that check accepts only by name', async () => {
    const checks = (await import(pathToFileURL(adapterFile('cli/build/utils/ensure-cf-config.js')).href)) as {
      ensureCloudflareConfig: (config: unknown) => void
    }
    const strict = { ...openNextConfig, cloudflare: { ...openNextConfig.cloudflare, dangerousDisableConfigValidation: false } }
    const named = { ...strict, default: { ...strict.default, override: { ...strict.default.override, wrapper: 'cloudflare-node' } } }

    // what the build and the deploy run on the configuration as it is: one warning, and they go on
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(() => checks.ensureCloudflareConfig(openNextConfig)).not.toThrow()
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
    }
    expect(() => checks.ensureCloudflareConfig(named)).not.toThrow()
    expect(() => checks.ensureCloudflareConfig(strict)).toThrow()
  })
})
