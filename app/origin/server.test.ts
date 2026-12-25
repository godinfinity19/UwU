import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { PASSAGE_HEADER } from '../src/lib/origin/headers'
import { noteKey } from '../src/lib/origin/note'

import { startServer, type RunningServer } from './server'
import { freePort, noteFor } from './stand-in'
import { standInRelease } from './stand-in-release'

const SECRET = Uint8Array.from({ length: 32 }, (_, i) => i + 1)

let releaseDir: string
let settingsDir: string
let running: RunningServer | undefined
const told: string[] = []
const before = { folder: process.cwd(), env: { ...process.env } }

const set = (name: string, value: string): void =>
  writeFileSync(path.join(settingsDir, name), value)

beforeEach(() => {
  releaseDir = standInRelease()
  settingsDir = mkdtempSync(path.join(tmpdir(), 'uwu-settings-'))
  set('TOKEN_ENCRYPTION_KEY', Buffer.from(SECRET).toString('base64'))
  told.length = 0
})

afterEach(async () => {
  await running?.close(0)
  running = undefined
  process.chdir(before.folder)
  process.env = { ...before.env }
  for (const folder of [releaseDir, settingsDir]) rmSync(folder, { recursive: true, force: true })
})

async function start(insideHosts?: string) {
  if (insideHosts) process.env.UWU_INSIDE_HOSTS = insideHosts
  const [frontPort, appPort] = [await freePort(), await freePort()]
  const tell = (line: string): void => void told.push(line)
  running = await startServer({ settingsDir, releaseDir, frontPort, appPort, tell })
  const url = `http://127.0.0.1:${frontPort}`
  /** Asks as the Worker does, with a passage signed under the setting's key. */
  const ask = async (target: string, init: RequestInit = {}): Promise<string> => {
    const note = await noteFor(target, { key: await noteKey(SECRET, 'forward') })
    return (await fetch(`${url}${target}`, { ...init, headers: { [PASSAGE_HEADER]: note } })).text()
  }
  return { url, ask, appPort, frontPort }
}

describe('the app’s copy on our own server', () => {
  it('reads its settings before the app starts, and opens to what is signed with their key', async () => {
    set('DAILY_WORD', 'as it was written')
    const { url, ask } = await start()
    expect(await ask('/setting/DAILY_WORD')).toBe('as it was written')
    expect((await fetch(`${url}/setting/DAILY_WORD`)).status).toBe(403)
  })

  it('does not start without the key that opens a passage, and says which setting is missing', async () => {
    for (const value of [null, 'c2hvcnQ=']) {
      rmSync(path.join(settingsDir, 'TOKEN_ENCRYPTION_KEY'), { force: true })
      if (value) set('TOKEN_ENCRYPTION_KEY', value)
      await expect(start()).rejects.toThrow(
        /^TOKEN_ENCRYPTION_KEY is missing or is not a key of 32 bytes$/,
      )
    }
  })

  it('lets go of each page’s render as it ends, for as long as it runs', async () => {
    /** Written out as it ended, an Error keeps its words whatever becomes of its message later. */
    const isLetGo = (): boolean => {
      const end = Error('This render completed successfully.')
      new AbortController().abort(end)
      end.message = 'changed later'
      return !end.stack?.includes(end.message)
    }
    expect(isLetGo()).toBe(false)
    await start()
    expect(isLetGo()).toBe(true)
    await running?.close(0)
    running = undefined
    expect(isLetGo()).toBe(false)
  })

  it('lets the app reach itself and the hosts it is told of, and nothing else on the inside', async () => {
    const { ask, appPort } = await start(' localhost , gateway')
    const reach = (address: string) => ask(`/asks/${encodeURIComponent(address)}`)
    expect(await reach(`http://127.0.0.1:${appPort}/told`)).toBe('200')
    expect(await reach(`http://localhost:${appPort}/told`)).toBe('200')
    expect(await reach(`http://[::1]:${appPort}/told`)).toBe('ERR_INSIDE_ADDRESS')
  })
})

describe('its end', () => {
  it('answers whom it had begun to answer, takes nobody new, and ends the app last', async () => {
    const { url, ask } = await start()
    const asked = ask('/works-on')
    await delay(50)
    const closing = running?.close(5_000)
    await expect(fetch(url)).rejects.toThrow()
    expect(JSON.parse(await asked)).toMatchObject({ mode: 'production' })
    expect(await closing).toBe(true)
    const journal = readFileSync(path.join(releaseDir, 'journal'), 'utf8')
    expect(journal.startsWith('finished ')).toBe(true)
    expect(journal.endsWith('closed')).toBe(true)
  })

  it('has one limit for all of it, and says when something was cut', async () => {
    const { ask } = await start()
    const asked = ask('/works-on').catch(() => 'cut')
    await delay(50)
    const from = Date.now()
    expect(await running?.close(40)).toBe(false)
    expect(Date.now() - from).toBeLessThan(150)
    expect(await asked).toBe('cut')
  })
})
