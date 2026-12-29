import { createHash } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { startNextApp, type RunningApp } from './next-app'
import { freePort } from './stand-in'
import { BUILT, journalOf, standInRelease, untilWritten } from './stand-in-release'

let releaseDir: string
let app: RunningApp | undefined
const told: string[] = []
const before = { folder: process.cwd(), env: { ...process.env } }

beforeEach(() => {
  releaseDir = standInRelease()
  told.length = 0
})

afterEach(async () => {
  await app?.close(0)
  app = undefined
  process.chdir(before.folder)
  process.env = { ...before.env }
  rmSync(releaseDir, { recursive: true, force: true })
})

async function start(): Promise<string> {
  const port = await freePort()
  app = await startNextApp({ releaseDir, port, tell: (line) => told.push(line) })
  return `http://127.0.0.1:${port}`
}

describe('the app on our own server', () => {
  it('is started from its release’s folder with what the build settled, but for four things', async () => {
    const url = await start()
    const said = await (await fetch(`${url}/told`)).json()
    expect(said).toMatchObject({
      folder: releaseDir,
      mode: 'production',
      options: { dir: releaseDir, isDev: false },
    })
    expect(said.config).toEqual({
      ...BUILT.config,
      compress: false,
      skipMiddlewareUrlNormalize: true,
      experimental: { kept: 1, trustHostHeader: true, isrFlushToDisk: false },
    })
  })

  it('has no address of its own, so a route sees the one the visitor asked', async () => {
    const url = await start()
    const said = await (await fetch(`${url}/told`)).json()
    expect(said.options).not.toHaveProperty('hostname')
    expect(said.options.port).toBe(0)
    expect(said.origin).toBe(url)
  })

  it('knows whom the visitor asked when it asks itself, as it does for an action’s redirect', async () => {
    const url = await start()
    const headers = { 'x-forwarded-host': 'dashboard.example.com' }
    const said = await (await fetch(`${url}/told`, { headers })).json()
    expect(said.host).toBe('dashboard.example.com')
  })

  it('answers on this machine’s own address alone', async () => {
    const url = await start()
    const { port } = new URL(url)
    await expect(fetch(`http://[::1]:${port}/told`)).rejects.toThrow()
    await expect(fetch(`http://127.0.0.2:${port}/told`)).rejects.toThrow()
  })

  it('answers 500 for a request it failed on, and lives on', async () => {
    const url = await start()
    const failed = await fetch(`${url}/broken`)
    expect([failed.status, await failed.text()]).toEqual([500, 'Internal Server Error'])
    expect(told).toEqual(['the app failed on a request: Error'])
    expect((await fetch(`${url}/told`)).status).toBe(200)
  })
})

describe('the app’s end', () => {
  it('waits for the work of a request whose asker has left', async () => {
    const url = await start()
    const leaving = new AbortController()
    const asked = fetch(`${url}/works-on/1000`, { signal: leaving.signal }).catch(() => 'left')
    await untilWritten(releaseDir, 'begun')
    leaving.abort()
    await asked
    expect(await app?.close(5_000)).toBe(true)
    expect(journalOf(releaseDir)).toBe('begun left finished closed')
  })

  it('waits for what a request still does once its answer is whole', async () => {
    const url = await start()
    expect(await (await fetch(`${url}/works-after`)).text()).toBe('whole')
    expect(await app?.close(5_000)).toBe(true)
    expect(journalOf(releaseDir)).toBe('finished closed')
  })

  it('does not wait for an answer that had begun when its asker left', async () => {
    const url = await start()
    const leaving = new AbortController()
    await fetch(`${url}/never-settles`, { signal: leaving.signal })
    leaving.abort()
    await untilWritten(releaseDir, 'left')
    expect(await app?.close(1_000)).toBe(true)
  })

  it('waits no longer than it was told, and says that work was cut', async () => {
    const url = await start()
    const asked = fetch(`${url}/works-on/10000`).catch(() => 'cut')
    await untilWritten(releaseDir, 'begun')
    expect(await app?.close(20)).toBe(false)
    expect(await asked).toBe('cut')
  })
})

describe('the Next this was read against', () => {
  it('is still the one installed: its start is repeated here, and read again when it changes', () => {
    const source = path.resolve(__dirname, '../node_modules/next/dist/server/lib/start-server.js')
    const digest = createHash('sha256').update(readFileSync(source)).digest('hex')
    expect(digest).toBe('4fc60134bccded87b2ec648e6cbaece79136f80e87031b3057240d9be6655380')
  })
})
