import { AsyncResource } from 'node:async_hooks'
import { createRequire } from 'node:module'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { letFinishedRendersGo } from './finished-renders'

/** What this test asks of the React that Next's server draws pages with. */
interface ServerReact {
  React: { cache<T>(read: () => Promise<T>): () => Promise<T> }
  ReactJsxRuntime: { jsx(type: unknown, props: object): unknown }
  ReactServerDOMWebpackServer: {
    renderToReadableStream(page: unknown, clientParts: object): AsyncIterable<Uint8Array>
  }
}
const require = createRequire(import.meta.url)
require('next/dist/server/node-environment-baseline')
const runtime = require('next/dist/compiled/next-server/app-page.runtime.prod.js') as {
  vendored: { 'react-rsc': ServerReact }
}
const { React, ReactJsxRuntime, ReactServerDOMWebpackServer } = runtime.vendored['react-rsc']

setFlagsFromString('--expose-gc')
const collectGarbage = runInNewContext('gc') as () => void
const heapKiB = (): number => {
  collectGarbage()
  return process.memoryUsage().heapUsed / 1024
}

/** What a page has read weighs about 80 KiB, kept for its render as the dashboard keeps a workspace. */
const ROWS = 10_000
const WIDTH = 40
const PAGES = 400

/** Opened while the first page is drawn and kept for the next ones, as a database's are. */
let connection: AsyncResource | undefined
const readRows = React.cache(async () => {
  connection ??= new AsyncResource('a connection')
  await nextTurn()
  return Array.from({ length: ROWS }, Math.random)
})

async function Part({ inside }: { inside: number }): Promise<unknown> {
  const rows = await readRows()
  await nextTurn()
  return inside > 0 ? ReactJsxRuntime.jsx(Part, { inside: inside - 1 }) : rows.length
}

async function answerPage(): Promise<void> {
  const page = ReactJsxRuntime.jsx(Part, { inside: 5 })
  const answer = ReactServerDOMWebpackServer.renderToReadableStream(page, {})
  for await (const piece of answer) expect(piece.length).toBeGreaterThan(0)
}

/** Forty people who ask for one page after another, each beginning a turn after the one before. */
async function askSideBySide(pages: number): Promise<void> {
  let left = pages
  const asker = async (_: unknown, place: number): Promise<void> => {
    for (let turn = 0; turn < place; turn++) await nextTurn()
    while (left-- > 0) await answerPage()
  }
  await Promise.all(Array.from({ length: WIDTH }, asker))
}

/** KiB still held for each answered page once all garbage is collected, its connection still open. */
async function keptOfEachPage(): Promise<number> {
  await askSideBySide(WIDTH)
  connection = undefined
  const before = heapKiB()
  await askSideBySide(PAGES)
  return (heapKiB() - before) / PAGES
}

let putBack: () => void
beforeEach(() => {
  putBack = letFinishedRendersGo()
})
afterEach(() => putBack())

describe('a page that was answered', () => {
  it('leaves next to nothing behind, forty of them side by side', async () => {
    expect(await keptOfEachPage()).toBeLessThan(8)
  })

  it('would be kept without this: once that is no longer so, React has its fix and the file can go', async () => {
    putBack()
    expect(await keptOfEachPage()).toBeGreaterThan(60)
  })
})

describe('whatever else is ended with an Error', () => {
  it('keeps the very reason it was given, or the usual one', () => {
    const reasonOf = (...given: [unknown?]): unknown => {
      const controller = new AbortController()
      controller.abort(...given)
      expect(controller.signal.aborted).toBe(true)
      return controller.signal.reason
    }
    const reason = Error('This render completed successfully. And so on.')
    expect(reasonOf(reason)).toBe(reason)
    expect(reasonOf('enough')).toBe('enough')
    expect(reasonOf()).toMatchObject({ name: 'AbortError' })
  })

  it('still says what its owner makes of it later: V8 settles a stack’s words when it is first read', () => {
    const reason = Error('the first words')
    new AbortController().abort(reason)
    reason.message = 'the last words'
    expect(reason.stack).toMatch(/^Error: the last words\n/)
  })

  it('is not stopped by a stack that cannot be written', () => {
    const { prepareStackTrace } = Error
    const controller = new AbortController()
    Error.prepareStackTrace = () => {
      throw new Error('no stacks here')
    }
    try {
      expect(() => controller.abort(Error('This render completed successfully.'))).not.toThrow()
    } finally {
      Error.prepareStackTrace = prepareStackTrace
    }
    expect(controller.signal.aborted).toBe(true)
  })
})
