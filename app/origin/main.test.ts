/** The process a container runs, as a release carries it: one bundled file beside a stand-in for Next. */
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { PASSAGE_HEADER } from '../src/lib/origin/headers'
import { noteKey } from '../src/lib/origin/note'

import { bundle } from './bundle'
import { freePort, noteFor } from './stand-in'
import { standInRelease } from './stand-in-release'

const SECRET = Uint8Array.from({ length: 32 }, (_, i) => i + 1)
const here = path.dirname(fileURLToPath(import.meta.url))

let bundled: string
let releaseDir: string
let settingsDir: string
let child: ChildProcess | undefined
let said = ''

beforeAll(async () => {
  bundled = mkdtempSync(path.join(tmpdir(), 'uwu-front-'))
  await bundle(path.join(here, 'main.ts'), path.join(bundled, 'front.cjs'))
})
afterAll(() => rmSync(bundled, { recursive: true, force: true }))

beforeEach(() => {
  settingsDir = mkdtempSync(path.join(tmpdir(), 'uwu-settings-'))
  writeFileSync(
    path.join(settingsDir, 'TOKEN_ENCRYPTION_KEY'),
    Buffer.from(SECRET).toString('base64'),
  )
  said = ''
})
afterEach(() => {
  child?.kill('SIGKILL')
  for (const made of [releaseDir, settingsDir, pidFile()]) {
    rmSync(made, { recursive: true, force: true })
  }
})

// beside the settings, which are read whole
const pidFile = (): string => `${settingsDir}.pid`

/** Starts the bundled front in a release whose Next is the stand-in, changed by `more`. */
async function run(more = ''): Promise<{ frontPort: number; exit: Promise<unknown[]> }> {
  releaseDir = standInRelease(more)
  copyFileSync(path.join(bundled, 'front.cjs'), path.join(releaseDir, 'front.cjs'))
  const [frontPort, appPort] = [await freePort(), await freePort()]
  const started = spawn(process.execPath, [path.join(releaseDir, 'front.cjs')], {
    env: {
      NODE_ENV: 'production',
      UWU_SETTINGS_DIR: settingsDir,
      UWU_FRONT_PORT: String(frontPort),
      UWU_APP_PORT: String(appPort),
      UWU_PID_FILE: pidFile(),
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  started.stderr.on('data', (piece: Buffer) => (said += piece.toString()))
  child = started
  return { frontPort, exit: once(started, 'exit') }
}

const isReady = () => vi.waitFor(() => expect(said).toContain('uwu-app: ready'), 5_000)
const journal = (): string => readFileSync(path.join(releaseDir, 'journal'), 'utf8')

describe('the container’s one process', () => {
  it('answers what is signed once it is ready, and ends with 0 after whom it was answering', async () => {
    const { frontPort, exit } = await run()
    await isReady()
    const note = await noteFor('/works-on', { key: await noteKey(SECRET, 'forward') })
    const asked = fetch(`http://127.0.0.1:${frontPort}/works-on`, {
      headers: { [PASSAGE_HEADER]: note },
    })
    await delay(60)
    child?.kill('SIGTERM')
    expect((await asked).status).toBe(200)
    expect(await exit).toEqual([0, null])
    expect(journal()).toContain('finished')
    expect(said).toContain('uwu-app: stopped\n')
  })

  it('is asked to stop once: whoever asks again cuts nothing short', async () => {
    const { frontPort, exit } = await run()
    await isReady()
    const note = await noteFor('/works-on', { key: await noteKey(SECRET, 'forward') })
    const asked = fetch(`http://127.0.0.1:${frontPort}/works-on`, {
      headers: { [PASSAGE_HEADER]: note },
    })
    await delay(60)
    for (const signal of ['SIGTERM', 'SIGTERM', 'SIGINT'] as const) {
      child?.kill(signal)
      await delay(20)
    }
    expect((await asked).status).toBe(200)
    expect(await exit).toEqual([0, null])
    expect(journal()).toContain('finished')
    expect(said.match(/asked to stop/g)).toHaveLength(1)
  })

  it('writes its number where the health check looks for it, before it starts', async () => {
    rmSync(path.join(settingsDir, 'TOKEN_ENCRYPTION_KEY'))
    const { exit } = await run()
    await exit
    expect(readFileSync(pidFile(), 'utf8')).toBe(String(child?.pid))
  })

  it('lets what was already on its way out leave, and waits no longer than that', async () => {
    const lastWord = `
      const { getRequestHandlers: made } = exports
      exports.getRequestHandlers = async (options) => ({
        ...(await made(options)),
        server: { close: async () => {
          setTimeout(() => require('node:fs').appendFileSync('journal', 'the last word'), 300)
          setInterval(() => {}, 1_000)
        } },
      })`
    const { exit } = await run(lastWord)
    await isReady()
    const from = Date.now()
    child?.kill('SIGTERM')
    expect(await exit).toEqual([0, null])
    expect(journal()).toBe('the last word')
    expect(Date.now() - from).toBeLessThan(4_000)
  })

  it('ends at once when it is asked to stop before it is ready', async () => {
    const neverReady = `
      exports.getRequestHandlers = () => {
        require('node:fs').appendFileSync('journal', 'starting')
        return new Promise((resolve) => setTimeout(resolve, 60_000))
      }`
    const { exit } = await run(neverReady)
    await vi.waitFor(() => expect(journal()).toBe('starting'), 5_000)
    child?.kill('SIGTERM')
    expect(await exit).toEqual([0, null])
    expect(said).not.toContain('ready')
  })

  it('says what keeps it from starting, and ends with 1', async () => {
    rmSync(path.join(settingsDir, 'TOKEN_ENCRYPTION_KEY'))
    const { exit } = await run()
    expect(await exit).toEqual([1, null])
    expect(said).toBe(
      'uwu-app: did not start: TOKEN_ENCRYPTION_KEY is missing or is not a key of 32 bytes\n',
    )
  })
})
