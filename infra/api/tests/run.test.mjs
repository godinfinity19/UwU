// Run with `npm run deploy:test` (app/). What `uwu-run` (run.sh) does as the container's first process: a stop is passed
// on, the app's end is its own, and an app that dies says why. That the kernel's count of what it ended for its memory
// is there to be read is shown on a container (rehearsal/dies.part.mjs).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { INFRA } from './stand-ins.mjs'

/** An app of a few lines under uwu-run, with the kernel's count of what it ended for its memory as `counted` says. */
function start(t, program, counted = {}) {
  const group = mkdtempSync(join(tmpdir(), 'uwu-run-'))
  mkdirSync(join(group, 'memory'))
  for (const [file, says] of Object.entries(counted)) writeFileSync(join(group, file), says)
  const env = { PATH: process.env.PATH, UWU_CGROUP_DIR: group }
  const child = spawn('sh', [join(INFRA, 'run.sh'), process.execPath, '-e', program], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => {
    child.kill('SIGKILL')
    rmSync(group, { recursive: true, force: true })
  })
  const said = { out: '', err: '' }
  child.stdout.on('data', (piece) => (said.out += piece))
  child.stderr.on('data', (piece) => (said.err += piece))
  return { child, said, ended: once(child, 'close', { signal: AbortSignal.timeout(20_000) }) }
}
const lastLine = (text) => text.trim().split('\n').at(-1)

test('an app that ends because it was done has nothing added to its log', async (t) => {
  const { said, ended } = start(t, `console.log('done')`)
  assert.deepEqual(await ended, [0, null])
  assert.deepEqual(said, { out: 'done\n', err: '' })
})

test('a stop reaches the app each time it is asked for, and the app ends when it has finished', async (t) => {
  const { child, said, ended } = start(t, `
    process.on('SIGTERM', () => console.log('heard'))
    setTimeout(() => console.log('finished'), 1200)
    console.log('up')`)
  await once(child.stdout, 'data')
  for (const signal of ['SIGTERM', 'SIGINT']) {
    child.kill(signal)
    await wait(200)
  }
  assert.deepEqual(await ended, [0, null])
  assert.deepEqual(said, { out: 'up\nheard\nheard\nfinished\n', err: '' })
})

const KILLED = `process.kill(process.pid, 'SIGKILL')`
for (const [name, program, code, says, counted] of [
  ['of an error nobody caught', `throw new Error('mine')`, 1, /lines above/],
  ['of a full heap, as V8 ends it', `process.abort()`, 134, /heap/],
  ['by somebody’s hand', KILLED, 137, /not for its memory/, { 'memory.events': 'oom 0\noom_kill 0\n' }],
  ['by the system for its memory', KILLED, 137, /reached its memory limit/, { 'memory.events': 'oom 1\noom_kill 1\n' }],
  ['the same on an older kernel’s count', KILLED, 137, /reached its memory limit/, { 'memory/memory.oom_control': 'oom_kill_disable 0\nunder_oom 0\noom_kill 2\n' }],
]) {
  test(`an app that dies ${name} says so in one line, and its code is passed on`, async (t) => {
    const { said, ended } = start(t, program, counted)
    assert.deepEqual(await ended, [code, null])
    assert.match(lastLine(said.err), says)
    assert.equal(said.err.match(/^uwu-app: /gm).length, 1)
  })
}
