// Run with `npm run deploy:test` (app/). The hand that turns the two settings that move the site: what it lets through,
// what it asks production before and after, and that the value never reaches a command line.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { CONFIG_FILES, readConfig } from './environments.mjs'
import { SETTINGS, putArguments, switchSetting } from './switch-setting.mjs'

const RUNNER = { GITHUB_ACTIONS: 'true' }
const phase = (databasePhase, extra = {}) => ({ databasePhase, databaseAnswers: true, ownDatabaseAnswers: true, servedBy: 'worker', ...extra })
const both = (site, dashboard = site) => ({ site, dashboard })

/**
 * A production that says `before` until the setting is put, then `after`: each entry of `after` once, the last one for
 * good. The clock is the sleeps.
 */
function world({ before, after = [before], putFails = false }) {
  const puts = []
  let clock = 0
  let asked = 0
  const edges = {
    ask: async () => (puts.length === 0 ? before : after[Math.min(asked++, after.length - 1)]),
    put: async (setting, value) => {
      puts.push([setting, value])
      return !putFails
    },
    sleep: async (milliseconds) => {
      clock += milliseconds
    },
    now: () => clock,
  }
  return { edges, puts, seconds: () => clock / 1000, asked: () => asked }
}
const turn = (setting, value, at, env = RUNNER) => switchSetting({ setting, value, env }, at.edges)
const said = (result) => result.lines.join('\n')

test('off a GitHub runner nothing is asked and nothing is set', async () => {
  for (const env of [{}, { GITHUB_ACTIONS: 'false' }]) {
    const at = world({ before: both(phase('supabase')) })
    at.edges.ask = async () => assert.fail('production was asked')
    const result = await turn('DATABASE_PHASE', 'moving', at, env)
    assert.equal(result.ok, false)
    assert.match(said(result), /only the Switch workflow/)
    assert.deepEqual(at.puts, [])
  }
})

test('only the allowed pairs pass; any other stops before anything runs', async () => {
  assert.deepEqual(SETTINGS, { DATABASE_PHASE: ['supabase', 'moving', 'settling', 'own'], API_HOME: ['worker', 'ovh'] })
  for (const [setting, value] of [['DATABASE_PHASE', 'ovh'], ['API_HOME', 'own'], ['TOKEN_ENCRYPTION_KEY', 'worker'], ['DATABASE_PHASE', ''], ['constructor', 'name']]) {
    const at = world({ before: both(phase('supabase')) })
    at.edges.ask = async () => assert.fail('production was asked')
    assert.equal((await turn(setting, value, at)).ok, false, `${setting}=${value}`)
    assert.deepEqual(at.puts, [])
  }
})

/** The two steps into our own database, each from the one before it alone. */
const STEPS_HOME = [['moving', 'settling'], ['settling', 'own']]

test('the database goes to its own a step at a time, and only while it answers', async () => {
  for (const [from, to] of STEPS_HOME) {
    const skipped = SETTINGS.DATABASE_PHASE.filter((one) => one !== from && one !== to)
    const cases = [
      ...skipped.map((one) => [phase(one), new RegExp(`goes to ${to} only from ${from}`)]),
      [phase(from, { databaseAnswers: false }), /does not answer/],
      [{ databasePhase: from, servedBy: 'worker' }, /does not answer/],
      [{ databaseAnswers: true }, /does not say/],
    ]
    for (const [health, words] of cases) {
      const at = world({ before: both(health) })
      const result = await turn('DATABASE_PHASE', to, at)
      assert.equal(result.ok, false)
      assert.match(said(result), words)
      assert.deepEqual(at.puts, [])
    }
    const at = world({ before: both(phase(from)), after: [both(phase(to))] })
    assert.equal((await turn('DATABASE_PHASE', to, at)).ok, true, to)
    assert.deepEqual(at.puts, [['DATABASE_PHASE', to]])
  }
})

test('back to supabase only from moving', async () => {
  for (const from of ['settling', 'own']) {
    const refused = world({ before: both(phase(from)) })
    assert.match(said(await turn('DATABASE_PHASE', 'supabase', refused)), /only from moving/)
    assert.deepEqual(refused.puts, [])
  }
  const allowed = world({ before: both(phase('moving')), after: [both(phase('supabase'))] })
  assert.equal((await turn('DATABASE_PHASE', 'supabase', allowed)).ok, true)
})

test('moving is reached from every side, but the database is not left while the API runs on our server', async () => {
  for (const from of ['supabase', 'settling', 'own']) {
    const at = world({ before: both(phase(from)), after: [both(phase('moving'))] })
    assert.equal((await turn('DATABASE_PHASE', 'moving', at)).ok, true, from)
  }
  for (const dashboard of [phase('own', { servedBy: 'ovh' }), {}]) {
    const at = world({ before: both(phase('own'), dashboard) })
    assert.match(said(await turn('DATABASE_PHASE', 'moving', at)), /API_HOME=worker/)
    assert.deepEqual(at.puts, [])
  }
})

test('the site is paused for the move only while our own database answers it, and for the way back whatever it says', async () => {
  for (const extra of [{ ownDatabaseAnswers: false }, { ownDatabaseAnswers: undefined }]) {
    const at = world({ before: both(phase('supabase', extra)) })
    assert.match(said(await turn('DATABASE_PHASE', 'moving', at)), /does not answer the site/)
    assert.deepEqual(at.puts, [])
    for (const from of ['settling', 'own']) {
      const back = world({ before: both(phase(from, { databaseAnswers: false, ...extra })), after: [both(phase('moving'))] })
      assert.equal((await turn('DATABASE_PHASE', 'moving', back)).ok, true, from)
    }
  }
})

test('the same value again is set and says so', async () => {
  const at = world({ before: both(phase('own', { databaseAnswers: true })) })
  const result = await turn('DATABASE_PHASE', 'own', at)
  assert.equal(result.ok, true)
  assert.match(said(result), /already/)
  assert.deepEqual(at.puts, [['DATABASE_PHASE', 'own']])
})

test('the API goes to our server only while the database is our own', async () => {
  for (const health of [phase('supabase'), phase('moving'), phase('settling'), {}]) {
    const at = world({ before: both(health) })
    assert.match(said(await turn('API_HOME', 'ovh', at)), /only while/)
    assert.deepEqual(at.puts, [])
  }
  const home = both(phase('own'), phase('own', { servedBy: 'ovh' }))
  const at = world({ before: both(phase('own')), after: [home] })
  assert.equal((await turn('API_HOME', 'ovh', at)).ok, true)
})

test('the API comes back to the Worker whatever production says, or when it says nothing', async () => {
  const at = world({ before: both({}), after: [both({ servedBy: 'worker' })] })
  assert.equal((await turn('API_HOME', 'worker', at)).ok, true)
  assert.deepEqual(at.puts, [['API_HOME', 'worker']])
})

test('success needs both hosts to say the new state several times in a row', async () => {
  const old = both(phase('supabase'))
  const half = both(phase('moving'), phase('supabase'))
  const moved = both(phase('moving'))
  const at = world({ before: old, after: [old, moved, moved, moved, half, moved, moved, moved, moved, moved] })
  assert.equal((await turn('DATABASE_PHASE', 'moving', at)).ok, true)
  assert.equal(at.asked(), 10)
})

test('after about four minutes without it, it fails loudly and says how to go back', async () => {
  const at = world({ before: both(phase('settling')), after: [both(phase('own'), {})] })
  const result = await turn('DATABASE_PHASE', 'own', at)
  assert.equal(result.ok, false)
  assert.ok(at.seconds() >= 230 && at.seconds() <= 250, `${at.seconds()} seconds`)
  assert.match(said(result), /Go back: run this workflow again with setting DATABASE_PHASE, value moving/)
})

test('the way back it names is a step the rules allow', async () => {
  const changes = [
    ['supabase', 'moving', 'supabase'],
    ['moving', 'settling', 'moving'],
    ['settling', 'own', 'moving'],
    ['own', 'moving', 'settling'],
    ['settling', 'moving', 'settling'],
    ['moving', 'supabase', 'moving'],
  ]
  for (const [from, to, back] of changes) {
    const failed = await turn('DATABASE_PHASE', to, world({ before: both(phase(from)), putFails: true }))
    assert.match(said(failed), new RegExp(`setting DATABASE_PHASE, value ${back},`), `${from} to ${to}`)
    const at = world({ before: both(phase(to)), after: [both(phase(back))] })
    assert.equal((await turn('DATABASE_PHASE', back, at)).ok, true, `${to} back to ${back}`)
  }
})

test('a new state is not taken on a host that lacks the field, or an own database that does not answer', async () => {
  for (const [from, to] of STEPS_HOME) {
    for (const after of [both(phase(to), { servedBy: 'worker' }), both(phase(to, { databaseAnswers: false }))]) {
      const at = world({ before: both(phase(from)), after: [after] })
      assert.equal((await turn('DATABASE_PHASE', to, at)).ok, false, to)
    }
  }
  const onOvh = (extra) => both(phase('own'), phase('own', { servedBy: 'ovh', ...extra }))
  for (const after of [onOvh({ databaseAnswers: false }), both(phase('own'))]) {
    const at = world({ before: both(phase('own')), after: [after] })
    const result = await turn('API_HOME', 'ovh', at)
    assert.equal(result.ok, false)
    assert.match(said(result), /setting API_HOME, value worker/)
  }
})

test('when wrangler does not confirm, nothing is claimed', async () => {
  const at = world({ before: both(phase('supabase')), putFails: true })
  const result = await turn('DATABASE_PHASE', 'moving', at)
  assert.equal(result.ok, false)
  assert.match(said(result), /did not confirm/)
  assert.equal(at.asked(), 0)
})

test('wrangler is told the setting’s name and the production file, never the value', () => {
  assert.deepEqual(putArguments('API_HOME'), ['--no', '--', 'wrangler', 'secret', 'put', 'API_HOME', '--config', 'wrangler.production.jsonc'])
})

test('neither setting is also a plain variable of the production file, which a deploy would set over the secret', () => {
  const production = readConfig(fileURLToPath(new URL(`../${CONFIG_FILES.production}`, import.meta.url)))
  for (const name of Object.keys(SETTINGS)) assert.equal(Object.hasOwn(production.vars ?? {}, name), false, name)
})
