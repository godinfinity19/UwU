import http, { type IncomingMessage } from 'node:http'

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { openEnvelope } from '../src/lib/origin/envelope'
import { ORIGIN_HEADER, ORIGIN_MARK, PASSAGE_HEADER } from '../src/lib/origin/headers'

import { noteFor, readAll, stopAll } from './stand-in'
import { ask, HEARTBEAT_MS, markOf, PATIENCE_MS, serve } from './stand-in-front'

const opened = async (response: Response) =>
  openEnvelope(response.body as ReadableStream<Uint8Array>, { silenceMs: 2_000 })

/** What a timer threw: an envelope begun on an answer already given does, and in the container that ends the app. */
const thrown: Error[] = []
const takeNote = (error: Error): unknown => thrown.push(error)

beforeAll(() => void process.on('uncaughtException', takeNote))
afterAll(() => void process.off('uncaughtException', takeNote))
afterEach(stopAll)

describe('an answer that takes its time', () => {
  it('comes in an envelope that shows a sign of life until it is there, and says what the app said', async () => {
    const { url } = await serve(
      (req, res) =>
        void readAll(req).then(() =>
          setTimeout(
            () =>
              res
                .writeHead(422, [
                  'Set-Cookie',
                  'a=1',
                  'Set-Cookie',
                  'b=2',
                  'Content-Type',
                  'text/plain',
                ])
                .end('late'),
            PATIENCE_MS * 4,
          ),
        ),
    )
    const response = await ask(url, '/slow', { method: 'POST', body: 'x', unwraps: true })
    expect([response.status, markOf(response), response.headers.get('content-type')]).toEqual([
      200,
      ORIGIN_MARK.envelope,
      'text/event-stream',
    ])
    expect(response.headers.get('cache-control')).toContain('no-transform')
    const answer = await opened(response)
    expect(answer.status).toBe(422)
    expect(answer.headers).toEqual(
      expect.arrayContaining([
        ['Set-Cookie', 'a=1'],
        ['Set-Cookie', 'b=2'],
        ['Content-Type', 'text/plain'],
      ]),
    )
    expect(await new Response(answer.body).text()).toBe('late')
  })

  it('keeps showing one while its body is quiet', async () => {
    const { url } = await serve((_, res) => {
      setTimeout(() => res.writeHead(200).write('one '), PATIENCE_MS * 2)
      setTimeout(() => res.end('two'), PATIENCE_MS * 5)
    })
    const response = await ask(url, '/slow', { unwraps: true })
    const answer = await openEnvelope(response.body as ReadableStream<Uint8Array>, {
      silenceMs: HEARTBEAT_MS * 5,
    })
    expect(await new Response(answer.body).text()).toBe('one two')
  })

  it('comes plain to an asker that cannot open one, however long it takes', async () => {
    const { url } = await serve((_, res) => void setTimeout(() => res.end('late'), PATIENCE_MS * 3))
    const response = await ask(url, '/slow')
    expect([markOf(response), await response.text()]).toEqual([ORIGIN_MARK.app, 'late'])
  })

  it('is not put into an envelope once it was given, however long the rest of it takes', async () => {
    const { url } = await serve((_, res) => {
      res.writeHead(200).write('one ')
      setTimeout(() => res.end('two'), PATIENCE_MS * 3)
    })
    const response = await ask(url, '/slow', { unwraps: true })
    expect([markOf(response), await response.text()]).toEqual([ORIGIN_MARK.app, 'one two'])
    expect(thrown).toEqual([])
  })

  it('nor when the end of its request comes only after it', async () => {
    const { url } = await serve((_, res) => {
      res.writeHead(200).write('early ')
      setTimeout(() => res.end('and late'), PATIENCE_MS * 4)
    })
    const note = await noteFor('/upload', { method: 'POST' })
    const headers = { [PASSAGE_HEADER]: note, 'content-length': '2' }
    const req = http.request(`${url}/upload`, { method: 'POST', headers })
    req.write('a')
    const answer = await new Promise<IncomingMessage>((resolve) => req.once('response', resolve))
    req.end('b')
    expect(answer.headers[ORIGIN_HEADER]).toBe(ORIGIN_MARK.app)
    expect((await readAll(answer)).toString()).toBe('early and late')
    expect(thrown).toEqual([])
  })

  it('is broken, never whole, when the app dies before it, or in the middle of it', async () => {
    const { url } = await serve((req, res) => {
      if (req.url === '/middle') setTimeout(() => res.writeHead(200).write('half'), PATIENCE_MS * 2)
      setTimeout(() => res.destroy(), PATIENCE_MS * 3)
    })
    await expect(opened(await ask(url, '/before', { unwraps: true }))).rejects.toThrow()
    const answer = await opened(await ask(url, '/middle', { unwraps: true }))
    await expect(new Response(answer.body).text()).rejects.toThrow()
  })
})
