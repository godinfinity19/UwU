/** What is asked of a door before visitors are sent to it: of our own front, and of doors that are wrong. */
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { afterEach, describe, expect, it } from 'vitest'

import { ORIGIN_HEADER, ORIGIN_MARK } from '../src/lib/origin/headers'
import { noteKey } from '../src/lib/origin/note'
import { isProofBody } from '../src/lib/origin/proof-body'

import { askDoor } from './ask-door'
import { bundle } from './bundle'
import { createFront } from './front'
import { freePort, KEY, listen, readAll, stopAll } from './stand-in'
import { tunnelTo, withoutLength } from './stand-in-tunnel'

const DASHBOARD = 'dashboard.example.com'
const SECRET = Uint8Array.from({ length: 32 }, (_, i) => i)
const HEALTHY = { servedBy: 'ovh', databaseAnswers: true }

let told: string[] = []
afterEach(async () => {
  await stopAll()
  told = []
})

/** The questions that were not answered as they should be. */
const wrong = (): string[] =>
  told.filter((line) => line.startsWith('NOT ')).map((line) => line.slice(4, line.indexOf(':')))

const STRANGERS = ['/', '/login', '/api/health', '/api/internal/health', '/api/edge'].map(
  (path) => `nobody signed ${path}`,
)
const BADLY_SIGNED = ['signed two minutes ago', 'signed for another page']
const OPENED = [
  'the health',
  'the sign-in page',
  'a page that wants a session',
  'a large body',
].map((page) => `signed, ${page}`)

/** What the questions open and send, as the app answers it, with this health. */
const appWith = (health: object, headers: http.OutgoingHttpHeaders = {}): http.Server =>
  http.createServer(async (req, res) => {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value ?? '')
    if (req.method === 'POST' && req.url === '/api/health?home=ovh') {
      return void res.end(JSON.stringify({ bodyArrives: isProofBody(await readAll(req)) }))
    }
    if (req.url === '/api/health') return void res.end(JSON.stringify(health))
    if (req.url === '/login') return void res.end('<!doctype html><html lang="en"></html>')
    res.writeHead(req.url === '/overview' ? 307 : 404, { location: '/login' }).end()
  })

/** Our own front before such an app; says its address. */
async function ourDoor(health: object = HEALTHY): Promise<string> {
  const appPort = await listen(appWith(health))
  return addressOf(createFront({ key: await KEY, appPort, tell: () => undefined }))
}
const addressOf = async (server: http.Server): Promise<string> =>
  `http://127.0.0.1:${await listen(server)}`

const ask = async (door: string, more: { key?: CryptoKey; reads?: number } = {}) =>
  askDoor({
    door,
    dashboard: DASHBOARD,
    key: await KEY,
    tell: (line) => void told.push(line),
    reads: 0,
    ...more,
  })

describe('asking a door what it must answer before visitors come', () => {
  it('is content with ours, and says each answer', async () => {
    expect(await ask(await ourDoor())).toBe(true)
    expect(told).toHaveLength(11)
    expect(wrong()).toEqual([])
    expect(told[1]).toMatch(/^ok {2}nobody signed \/login: 403 refused:missing \(\d+ ms\)$/)
    expect(told[9]).toMatch(
      /^ok {2}signed, a page that wants a session: 307 app to \/login \(\d+ ms\)$/,
    )
    expect(told[10]).toMatch(/^ok {2}signed, a large body: 200 app \(\d+ ms\)$/)
  })

  it('says how long two pages take when it is asked to', async () => {
    expect(await ask(await ourDoor(), { reads: 3 })).toBe(true)
    expect(told.slice(11)).toEqual([
      expect.stringMatching(
        /^ok {2}\/api\/health, 3 times: half within \d+ ms, the slowest \d+ ms$/,
      ),
      expect.stringMatching(/^ok {2}\/login, 3 times: half within \d+ ms, the slowest \d+ ms$/),
    ])
  })

  it('is not content when a page that opened once does not open every time', async () => {
    let opened = 0
    const app = http.createServer((req, res) => {
      if (req.url === '/login' && (opened += 1) === 3) return void res.writeHead(500).end()
      appWith(HEALTHY).emit('request', req, res)
    })
    const front = createFront({ key: await KEY, appPort: await listen(app), tell: () => undefined })
    expect(await ask(await addressOf(front), { reads: 4 })).toBe(false)
    expect(told.at(-1)).toBe('NOT /login, 4 times: 1 of them without a page')
  })

  it('names the health alone when the database is silent or the Worker is what answered', async () => {
    for (const health of [
      { ...HEALTHY, databaseAnswers: false },
      { ...HEALTHY, servedBy: 'worker' },
    ]) {
      told = []
      expect(await ask(await ourDoor(health))).toBe(false)
      expect(wrong()).toEqual(['signed, the health'])
    }
  })

  it('names the large body alone when the way to the door takes its length off', async () => {
    const tunnel = await tunnelTo(await ourDoor(), withoutLength)
    expect(await ask(`http://127.0.0.1:${tunnel}`)).toBe(false)
    expect(wrong()).toEqual(['signed, a large body'])
  })

  it('is not content with a door that opens to whoever comes', async () => {
    const open = appWith(HEALTHY, { [ORIGIN_HEADER]: ORIGIN_MARK.app })
    expect(await ask(await addressOf(open))).toBe(false)
    expect(wrong()).toEqual([...STRANGERS, ...BADLY_SIGNED])
  })

  it('takes no answer for ours that does not say it is', async () => {
    expect(await ask(await addressOf(appWith(HEALTHY)))).toBe(false)
    expect(wrong()).toEqual([...STRANGERS, ...BADLY_SIGNED, ...OPENED])
    expect(told[9]).toContain('307 unmarked to /login')
  })

  it('is not content with a door that holds another key', async () => {
    const key = await noteKey(SECRET.toReversed(), 'forward')
    expect(await ask(await ourDoor(), { key })).toBe(false)
    expect(wrong()).toEqual(['signed two minutes ago', ...OPENED])
  })

  it('says of every question that nobody answered it', async () => {
    expect(await ask(`http://127.0.0.1:${await freePort()}`)).toBe(false)
    expect(wrong()).toEqual([...STRANGERS, ...BADLY_SIGNED, ...OPENED])
    expect(told[0]).toBe('NOT nobody signed /: no answer, TypeError')
  })
})

describe('the asker a release carries', () => {
  const here = path.dirname(fileURLToPath(import.meta.url))

  /** Runs the bundled file as the container would, beside the app's settings. */
  async function run(...args: string[]): Promise<{ code: unknown; said: string }> {
    const folder = mkdtempSync(path.join(tmpdir(), 'uwu-ask-'))
    const file = path.join(folder, 'ask-door.cjs')
    const settings = mkdtempSync(path.join(tmpdir(), 'uwu-settings-'))
    writeFileSync(
      path.join(settings, 'TOKEN_ENCRYPTION_KEY'),
      Buffer.from(SECRET).toString('base64'),
    )
    await bundle(path.join(here, 'ask-door-main.ts'), file)
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      UWU_SETTINGS_DIR: settings,
      DASHBOARD_URL: `https://${DASHBOARD}`,
    }
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [file, ...args], { env })
      return { code: 0, said: stdout }
    } catch (error) {
      const { code, stdout, stderr } = error as { code: unknown; stdout: string; stderr: string }
      return { code, said: stdout + stderr }
    } finally {
      for (const made of [folder, settings]) rmSync(made, { recursive: true, force: true })
    }
  }

  it('signs with the key the app was given, and ends by what it found', async () => {
    const well = await run(await ourDoor())
    expect(well).toEqual({
      code: 0,
      said: expect.stringContaining('ok  /login, 20 times: half within'),
    })
    const silent = await run(await ourDoor({ ...HEALTHY, databaseAnswers: false }))
    expect(silent).toEqual({ code: 1, said: expect.stringContaining('NOT signed, the health') })
    for (const { said } of [well, silent]) {
      expect(said).not.toContain(Buffer.from(SECRET).toString('base64'))
    }
  })

  it('asks nothing without a door’s address', async () => {
    for (const args of [[], ['origin.example.com']]) {
      expect(await run(...args)).toEqual({
        code: 2,
        said: 'usage: node ask-door.cjs https://<the door>\n',
      })
    }
  })
})
