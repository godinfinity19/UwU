// Run with `npm run deploy:test` (app/). What `uwu-health` (health.sh) calls healthy, and when it ends an app that hangs:
// stand-ins for the app and its door on this machine, each a process of its own that may be ended.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { INFRA, read } from './stand-ins.mjs'

const ANSWERS = `(request, response) => response.end('{"status":"ok"}')`
const FAILS = `(request, response) => response.writeHead(500).end('no')`
const NEVER_ENDS = `(request, response) => response.write('{')`
const SAYS_NOTHING = `() => {}`
const HANGS_UP = `(request) => request.socket.destroy()`
/** Its loop never turns again once it listens: connections still queue up in the system. */
const NEVER_TURNS = `() => {}); server.on('listening', () => setTimeout(() => { for (;;); }, 100)`

const free = () => new Promise((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => resolve(port))
  })
})

/** An app that behaves so, with its number where the real one writes it, and a door beside it unless it is shut. */
async function app(t, behaves, { isDoorOpen = true } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'uwu-health-'))
  const [appPort, doorPort] = [await free(), await free()]
  const own = `
    const server = require('node:http').createServer(${behaves})
    server.listen(${appPort}, '127.0.0.1', () => process.send('ready'))
    process.on('message', () => server.close())`
  const child = spawn(process.execPath, ['-e', own], { stdio: ['ignore', 'ignore', openSync(join(work, 'log'), 'w'), 'ipc'] })
  await once(child, 'message')
  const door = createServer(() => {})
  if (isDoorOpen) await once(door.listen(doorPort, '127.0.0.1'), 'listening')
  const [pidFile, silent] = [join(work, 'pid'), join(work, 'pid.silent')]
  writeFileSync(pidFile, String(child.pid))
  t.after(() => {
    child.kill('SIGKILL')
    door.close()
    rmSync(work, { recursive: true, force: true })
  })
  const env = { PATH: process.env.PATH, UWU_APP_PORT: appPort, UWU_FRONT_PORT: doorPort, UWU_PID_FILE: pidFile, UWU_ANSWER_WITHIN: 0.3 }
  return {
    child,
    ask: (...args) => spawnSync('bash', [join(INFRA, 'health.sh'), ...args], { env, encoding: 'utf8' }),
    isSilent: () => existsSync(silent),
    /** As if the first of its misses in a row had been so many seconds ago. */
    silentFor: (seconds) => writeFileSync(silent, `${Math.floor(Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0])) - seconds}\n`),
    log: () => read(work, 'log'),
  }
}
/** Asked a moment later: that a process has ended is heard only once the loop turns. */
const isAlive = async ({ child }) => {
  await wait(50)
  return child.exitCode === null && child.signalCode === null
}

test('an app that answers is healthy, and says its answer when it is asked to', async (t) => {
  const one = await app(t, ANSWERS)
  assert.deepEqual([one.ask().status, one.ask().stdout], [0, ''])
  assert.equal(one.ask('--say').stdout, '{"status":"ok"}\n')
})

test('one that fails, one whose answer never ends, and one whose door is shut are unhealthy and left to themselves', async (t) => {
  for (const one of [await app(t, FAILS), await app(t, NEVER_ENDS), await app(t, ANSWERS, { isDoorOpen: false })]) {
    one.silentFor(600)
    assert.equal(one.ask().status, 1)
    assert.equal(one.isSilent(), false, 'it answered')
    assert.equal(await isAlive(one), true)
  }
})

for (const [how, behaves] of Object.entries({ SAYS_NOTHING, NEVER_TURNS, HANGS_UP })) {
  test(`an app that hangs (${how}) is ended after two minutes without an answer, and not before`, async (t) => {
    const one = await app(t, behaves)
    const ended = once(one.child, 'exit', { signal: AbortSignal.timeout(20_000) })
    for (const seconds of [0, 110]) {
      if (seconds > 0) one.silentFor(seconds)
      assert.equal(one.ask().status, 1)
      assert.equal(await isAlive(one), true)
      assert.equal(one.isSilent(), true)
    }
    one.silentFor(121)
    assert.equal(one.ask().status, 1)
    assert.deepEqual(await ended, [null, 'SIGKILL'])
    assert.match(one.log(), /^uwu-app: .*started again\n$/)
  })
}

test('one answer in between and the two minutes begin anew', async (t) => {
  const one = await app(t, ANSWERS)
  one.silentFor(119)
  assert.equal(one.ask().status, 0)
  assert.equal(one.isSilent(), false)
})

test('an app that takes no connection is starting or finishing what runs: it is never ended', async (t) => {
  const one = await app(t, ANSWERS)
  one.child.send('close')
  await wait(200)
  one.silentFor(600)
  assert.equal(one.ask().status, 1)
  assert.equal(await isAlive(one), true)
})
