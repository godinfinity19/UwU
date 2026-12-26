// Run with `npm run deploy:test` (app/). The way back from our server, tried on purpose: the script sends the API there while
// somebody takes the server away, and the run ends green only when that server was gone and the Worker came back by itself.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { SETTINGS, askedBy, switchSetting } from './switch-setting.mjs'
import { FIT, OWN_ON_WORKER, PROVEN, PUT_OVH_THEN_WORKER, RUNNER, both, phase, said, world } from './switch-world.mjs'

const drill = (at, setting = 'API_HOME', value = 'ovh') => switchSetting({ setting, value, drill: true, env: RUNNER }, at.edges)

const ON_OURS = both(phase('own'), phase('own', { servedBy: 'ovh' }))
/** Our server taken away: the public site answers, the dashboard says nothing. */
const GONE = both(phase('own'), {})
/** What four minutes of asking hear: the server for a moment, then nothing of it, and after that whatever `then` says. */
const cutThen = (then) => [ON_OURS, ON_OURS, ...Array(46).fill(GONE), ...then]

test('it passes when our server was gone and the script put the Worker back by itself', async () => {
  const at = world({ before: OWN_ON_WORKER, after: cutThen([OWN_ON_WORKER]) })
  const result = await drill(at)
  assert.equal(result.ok, true)
  assert.deepEqual(at.puts, PUT_OVH_THEN_WORKER)
  assert.match(said(result), /did not come to say so.*put API_HOME=worker back, and both hosts say it.*The drill passed/s)
})

test('it proves nothing unless our server was gone while the public site answered, and the Worker is put back all the same', async () => {
  for (const [heard, words] of [
    [[...Array(5).fill(ON_OURS), OWN_ON_WORKER], /API_HOME=ovh arrived/],
    [[OWN_ON_WORKER], /did not come to say so/],
    [[...Array(44).fill(OWN_ON_WORKER), ...Array(4).fill(GONE), OWN_ON_WORKER], /did not come to say so/],
    [[...Array(44).fill(GONE), ...Array(4).fill(ON_OURS), OWN_ON_WORKER], /did not come to say so/],
    [[...Array(48).fill(both({})), OWN_ON_WORKER], /did not come to say so/],
  ]) {
    const at = world({ before: OWN_ON_WORKER, after: heard })
    const result = await drill(at)
    assert.equal(result.ok, false)
    assert.deepEqual(at.puts, PUT_OVH_THEN_WORKER)
    assert.match(said(result), words)
    assert.match(said(result), /The drill proves nothing/)
  }
})

test('it fails when wrangler did not take the switch: nothing was tried', async () => {
  const at = world({ before: OWN_ON_WORKER, after: [OWN_ON_WORKER] })
  const put = at.edges.put
  at.edges.put = async (setting, value) => (await put(setting, value)) && value === 'worker'
  const result = await drill(at)
  assert.equal(result.ok, false)
  assert.match(said(result), /did not confirm.*put API_HOME=worker back.*The drill proves nothing/s)
})

test('it fails when the Worker did not come back, and says what to do', async () => {
  const result = await drill(world({ before: OWN_ON_WORKER, after: cutThen([GONE]) }))
  assert.equal(result.ok, false)
  assert.match(said(result), /Putting worker back did not work.*setting API_HOME, value worker, and the word switch.*The drill failed/s)
})

test('only the API’s way to our server is tried as a drill, and only from the Worker, where a drill ends', async () => {
  const pairs = Object.entries(SETTINGS).flatMap(([setting, values]) => values.map((value) => [setting, value]))
  for (const [setting, value] of pairs.filter(([, one]) => one !== 'ovh')) {
    const at = world({ before: OWN_ON_WORKER })
    const result = await drill(at, setting, value)
    assert.equal(result.ok, false, `${setting}=${value}`)
    assert.match(said(result), /Only API_HOME=ovh.*Nothing was changed/s)
    assert.deepEqual(at.puts, [])
  }
  for (const before of [ON_OURS, GONE]) {
    const at = world({ before })
    assert.match(said(await drill(at)), /only while the Worker answers.*Nothing was changed/s)
    assert.deepEqual(at.puts, [])
  }
})

test('it asks for the same proof first, and the same rules hold', async () => {
  const unproven = world({ before: OWN_ON_WORKER, proof: [both({ ...FIT, sealedOpens: false, sent: PROVEN.site.sent })] })
  assert.match(said(await drill(unproven)), /not proven.*Nothing was changed/s)
  const elsewhere = world({ before: both(phase('supabase')) })
  assert.match(said(await drill(elsewhere)), /only while the database is our own/)
  for (const at of [unproven, elsewhere]) assert.deepEqual(at.puts, [])
})

test('a run is a drill only when its input says true', () => {
  const env = { SWITCH_SETTING: 'API_HOME', SWITCH_VALUE: 'ovh' }
  assert.deepEqual(askedBy({ ...env, SWITCH_DRILL: 'true' }), { setting: 'API_HOME', value: 'ovh', drill: true, env: { ...env, SWITCH_DRILL: 'true' } })
  for (const word of ['false', '', undefined]) assert.equal(askedBy({ ...env, SWITCH_DRILL: word }).drill, false, String(word))
  assert.deepEqual({ ...askedBy({}), env: null }, { setting: '', value: '', drill: false, env: null })
})
