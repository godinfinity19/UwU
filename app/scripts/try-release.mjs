/**
 * A release started once, as the container on our server starts it, before it is handed on. It has to answer through
 * its door as the app of its own commit, send a visitor to the address they asked, draw a page, let nobody in without
 * a passage, and end when it is told. It is asked through the Worker's own gate (`src/lib/origin/gate.ts`), so the two
 * halves that must understand each other are the two that are tried.
 *
 * Nobody outside this machine is asked anything: the app runs as a design preview, which has no database, with a key
 * made here and no error tracker.
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { bundle } from '../origin/bundle.ts'

const GATE = fileURLToPath(new URL('../src/lib/origin/gate.ts', import.meta.url))
const SITE = 'https://site.example'
const DASHBOARD = 'https://dashboard.site.example'
const A_PAGE = '/design-preview/overview?state=active&locale=ar'
const START_WITHIN_MS = 60_000
const STOP_WITHIN_MS = 10_000

/** @typedef {(path: string) => Promise<Response>} Ask asks the dashboard's host for `path`, as a visitor of the site */

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
  server.close()
  await once(server, 'close')
  return port
}

/** The release as a process of its own, with what it says. @param {{ release: string; settings: string; ports: number[] }} options */
function start({ release, settings, ports: [front, app] }) {
  const child = spawn(process.execPath, [join(release, 'front.cjs')], {
    cwd: release,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PATH: process.env.PATH,
      UWU_SETTINGS_DIR: settings,
      UWU_FRONT_PORT: String(front),
      UWU_APP_PORT: String(app),
      UWU_PID_FILE: `${settings}.pid`,
      UWU_SERVED_BY: 'ovh',
      UWU_DESIGN_PREVIEW: '1',
      NEXT_TELEMETRY_DISABLED: '1',
      APP_URL: SITE,
      DASHBOARD_URL: DASHBOARD,
    },
  })
  const running = { child, said: '', exit: once(child, 'exit') }
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (piece) => (running.said += piece))
  return running
}

/** @typedef {ReturnType<typeof start>} Running */

const hasEnded = (/** @type {Running} */ { child }) => child.exitCode !== null || child.signalCode !== null

async function untilReady(/** @type {Running} */ running) {
  const deadline = Date.now() + START_WITHIN_MS
  while (!running.said.includes('uwu-app: ready')) {
    if (hasEnded(running)) throw new Error(`it did not start: ${running.said.trim()}`)
    if (Date.now() > deadline) throw new Error(`it was not ready after ${START_WITHIN_MS / 1000} s: ${running.said.trim()}`)
    await delay(50)
  }
}

/** What a visitor's request goes through on the Worker, here in front of `port`. @returns {Promise<Ask>} */
async function visitorOf(/** @type {string} */ work, /** @type {number} */ port, /** @type {string} */ key) {
  await bundle(GATE, join(work, 'gate.cjs'))
  const { answerFromOrigin } = createRequire(import.meta.url)(join(work, 'gate.cjs'))
  const env = { API_HOME: 'ovh', API_ORIGIN_URL: `http://127.0.0.1:${port}`, TOKEN_ENCRYPTION_KEY: key }
  const tell = (/** @type {string} */ line) => console.warn(`the gate: ${line}`)
  return (path) => answerFromOrigin(new Request(`${DASHBOARD}${path}`, { redirect: 'manual' }), { env, tell })
}

async function checkHealth(/** @type {Ask} */ ask, /** @type {string} */ commit) {
  const response = await ask('/api/health')
  const said = response.ok ? await response.json() : { status: response.status }
  if (said.servedBy !== 'ovh') throw new Error(`its health answer has no servedBy "ovh": ${JSON.stringify(said)}`)
  if (said.commit !== commit) throw new Error(`it is named after commit ${commit} and says it is ${said.commit}`)
}

/** Next once wrote its own address here, `https://localhost:3000`, and a visitor would have been sent to it. */
async function checkRedirect(/** @type {Ask} */ ask) {
  const response = await ask('/')
  const location = response.headers.get('location') ?? ''
  const leadsTo = new URL(location, DASHBOARD).href
  if (response.status !== 302 || leadsTo !== `${DASHBOARD}/overview`) throw new Error(`a visitor of the dashboard was answered ${response.status} and sent to "${location}"`)
}

async function checkPage(/** @type {Ask} */ ask) {
  const response = await ask(A_PAGE)
  const page = await response.text()
  if (response.status !== 200) throw new Error(`a page was answered ${response.status}`)
  if (!page.includes('</html>')) throw new Error('a page did not come whole')
}

async function checkDoor(/** @type {number} */ port) {
  const { status } = await fetch(`http://127.0.0.1:${port}/api/health`)
  if (status !== 403) throw new Error(`a request without a passage was answered ${status}`)
}

async function checkEnd(/** @type {Running} */ running, /** @type {number} */ withinMs) {
  running.child.kill('SIGTERM')
  const ended = await Promise.race([running.exit, delay(withinMs, null, { ref: false })])
  if (!ended) throw new Error(`it did not end within ${withinMs / 1000} s of being told to`)
  if (ended[0] !== 0) throw new Error(`it ended with ${ended[0] ?? ended[1]}: ${running.said.trim()}`)
}

/**
 * Tries the release laid out in `release`, and throws with the reason when it must not be handed on.
 * @param {{ release: string; stopWithinMs?: number }} options
 */
export async function tryRelease({ release, stopWithinMs = STOP_WITHIN_MS }) {
  const work = mkdtempSync(join(tmpdir(), 'uwu-trial-'))
  const settings = join(work, 'settings')
  const key = randomBytes(32).toString('base64')
  mkdirSync(settings, { mode: 0o700 })
  writeFileSync(join(settings, 'TOKEN_ENCRYPTION_KEY'), key, { mode: 0o400 })
  const ports = [await freePort(), await freePort()]
  const running = start({ release, settings, ports })
  try {
    await untilReady(running)
    const ask = await visitorOf(work, ports[0], key)
    await checkHealth(ask, readFileSync(join(release, 'COMMIT'), 'utf8').trim())
    await checkRedirect(ask)
    await checkPage(ask)
    await checkDoor(ports[0])
    await checkEnd(running, stopWithinMs)
  } finally {
    running.child.kill('SIGKILL')
    rmSync(work, { recursive: true, force: true })
  }
}
