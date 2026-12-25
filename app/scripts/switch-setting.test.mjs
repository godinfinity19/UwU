// Run with `npm run deploy:test` (app/). The hand that turns the two settings that move the site: what it lets through,
// what it asks production before and after, and that the value never reaches a command line.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { CONFIG_FILES, readConfig } from './environments.mjs'
import { SETTINGS, edges as liveEdges, putArguments, switchSetting } from './switch-setting.mjs'

const RUNNER = { GITHUB_ACTIONS: 'true' }
const phase = (databasePhase, extra = {}) => ({ databasePhase, databaseAnswers: true, ownDatabaseAnswers: true, servedBy: 'worker', ...extra })
const both = (site, dashboard = site) => ({ site, dashboard })
/** What both hosts say to the signed question while our server is fit to take the API, and of the body sent with it. */
const FIT = { servedBy: 'ovh', databasePhase: 'own', databaseAnswers: true, edgeAnswers: true, sealedOpens: true }
const PROVEN = both({ ...FIT, sent: { status: 200, bodyArrives: true } })

/**
 * A production that says `before` until the setting is put, then `after`: each entry of `after` once, the last one for
 * good. The clock is the sleeps.
 */
function world({ before, after = [before], putFails = false, proof = [PROVEN] }) {
  const puts = []
  let proofs = 0
  let clock = 0
  let asked = 0
  const edges = {
    ask: async () => (puts.length === 0 ? before : after[Math.min(asked++, after.length - 1)]),
    prove: async () => proof[Math.min(proofs++, proof.length - 1)],
    put: async (setting, value) => {
      puts.push([setting, value])
      return !putFails
    },
    sleep: async (milliseconds) => {
      clock += milliseconds
    },
    now: () => clock,
  }
  return { edges, puts, seconds: () => clock / 1000, asked: () => asked, proofs: () => proofs }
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
    assert.match(said(result), /API_HOME.*worker/)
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

const OWN_ON_WORKER = both(phase('own'))
const lacking = (extra) => both({ ...PROVEN.site, ...extra })

test('the API is not sent to our server before the signed question proves it, and the sentence says what is missing', async () => {
  const cases = [
    [lacking({ servedBy: 'worker' }), /site host did not say servedBy: "ovh"\./],
    [both({ why: 'stale' }), /did not say servedBy: "ovh" \(stale\)/],
    [both({}), /did not say servedBy: "ovh"/],
    [both(PROVEN.site, { why: 'altered' }), /dashboard host did not say servedBy: "ovh" \(altered\)/],
    // a phase it cannot read or was never given waits as `moving`, where nobody's session is renewed
    [lacking({ databasePhase: 'moving' }), /did not say databasePhase: own\./],
    [lacking({ databasePhase: 'supabase' }), /did not say databasePhase: own\./],
    [lacking({ databasePhase: undefined }), /did not say databasePhase: own\./],
    [lacking({ databaseAnswers: false }), /did not say databaseAnswers: true\./],
    [lacking({ edgeAnswers: undefined }), /did not say edgeAnswers: true\./],
    [lacking({ sealedOpens: false }), /did not say sealedOpens: true\./],
    [lacking({ sealedOpens: undefined }), /did not say sealedOpens: true\./],
    [lacking({ sent: { status: 411 } }), /a body sent to the site host reached our server without its length \(411\)\./],
    [both(PROVEN.site, { ...FIT, sent: { status: 411 } }), /a body sent to the dashboard host reached our server without its length/],
    [lacking({ sent: { status: 413 } }), /a body sent to the site host was longer than our server takes \(413\)\./],
    [lacking({ sent: { status: 200, bodyArrives: false } }), /a body sent to the site host did not arrive as it was sent\./],
    [lacking({ sent: { status: 503, why: 'away' } }), /a body sent to the site host was answered 503 \(away\)\./],
    [lacking({ sent: { status: 403 } }), /a body sent to the site host was answered 403\./],
    [lacking({ sent: {} }), /a body sent to the site host was not answered\./],
  ]
  for (const [answer, words] of cases) {
    const at = world({ before: OWN_ON_WORKER, proof: [answer] })
    const result = await turn('API_HOME', 'ovh', at)
    assert.equal(result.ok, false)
    assert.match(said(result), words)
    assert.match(said(result), /Nothing was changed/)
    assert.deepEqual(at.puts, [])
  }
})

test('a switch to our server says which build each home runs, and that they differ when they do', async () => {
  const [ours, theirs] = ['a'.repeat(40), 'b'.repeat(40)]
  const before = both(phase('own', { commit: theirs }))
  const after = [both(phase('own'), phase('own', { servedBy: 'ovh' }))]
  for (const [commit, words] of [
    [ours, /The Worker runs bbbbbbbb and our server aaaaaaaa: not the same build\./],
    [theirs, /The Worker and our server both run bbbbbbbb\./],
    [undefined, /The Worker runs bbbbbbbb and our server an unnamed build: not the same build\./],
  ]) {
    const result = await turn('API_HOME', 'ovh', world({ before, after, proof: [lacking({ commit })] }))
    assert.equal(result.ok, true)
    assert.match(said(result), words)
  }
})

test('a build from before the body was asked for stops the switch, and both builds are named', async () => {
  const [theirs, ours] = ['b'.repeat(40), 'a'.repeat(40)]
  const at = world({ before: both(phase('own', { commit: theirs })), proof: [lacking({ commit: ours, sent: { status: 405 } })] })
  const result = await turn('API_HOME', 'ovh', at)
  assert.deepEqual(result, {
    ok: false,
    lines: [
      'Our server is not proven: a body sent to the site host was not taken (405): the Worker or our server runs a build from before this question.',
      'The Worker runs bbbbbbbb and our server aaaaaaaa: not the same build.',
      'Nothing was changed.',
    ],
  })
  assert.deepEqual(at.puts, [])
})

test('a stop names no build of our server when the Worker gave the answer, or our server named none', async () => {
  for (const extra of [{ servedBy: 'worker', commit: 'a'.repeat(40) }, { edgeAnswers: false }]) {
    const at = world({ before: both(phase('own', { commit: 'b'.repeat(40) })), proof: [lacking(extra)] })
    assert.doesNotMatch(said(await turn('API_HOME', 'ovh', at)), /build/)
  }
})

test('a server holding another vault key than the Worker is never sent the API', async () => {
  // what both hosts say when our server refuses the Worker's signature
  const at = world({ before: OWN_ON_WORKER, proof: [both({ why: 'altered' })] })
  const result = await turn('API_HOME', 'ovh', at)
  assert.equal(result.ok, false)
  assert.match(said(result), /\(altered\).*Nothing was changed/s)
  assert.deepEqual(at.puts, [])
})

test('the proof has to hold several times in a row', async () => {
  const at = world({ before: OWN_ON_WORKER, proof: [PROVEN, PROVEN, PROVEN, PROVEN, lacking({ edgeAnswers: false })] })
  assert.equal((await turn('API_HOME', 'ovh', at)).ok, false)
  assert.equal(at.proofs(), 5)
  assert.deepEqual(at.puts, [])
})

test('the way back to the Worker, and the database, ask for no proof', async () => {
  for (const [setting, value, before, after] of [
    ['API_HOME', 'worker', both(phase('own'), phase('own', { servedBy: 'ovh' })), OWN_ON_WORKER],
    ['DATABASE_PHASE', 'moving', both(phase('supabase')), both(phase('moving'))],
  ]) {
    const at = world({ before, after: [after], proof: [both({})] })
    assert.equal((await turn(setting, value, at)).ok, true, setting)
    assert.equal(at.proofs(), 0)
  }
})

test('the way back does not wait on the file the proof takes its body from: a Node that cannot load it runs the script', () => {
  const script = new URL('./switch-setting.mjs', import.meta.url).href
  const run = spawnSync(process.execPath, ['--no-experimental-strip-types', '--input-type=module', '--eval', `await import(${JSON.stringify(script)})`], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
})

const PUT_OVH_THEN_WORKER = [['API_HOME', 'ovh'], ['API_HOME', 'worker']]

test('a switch that does not arrive is put back by the script, which waits until both hosts say so', async () => {
  const away = both(phase('own'), {})
  // eight minutes of the same answer, then the hosts come to say worker again
  const after = [...Array(48).fill(away), OWN_ON_WORKER]
  const at = world({ before: OWN_ON_WORKER, after })
  const result = await turn('API_HOME', 'ovh', at)
  assert.equal(result.ok, false)
  assert.deepEqual(at.puts, PUT_OVH_THEN_WORKER)
  assert.match(said(result), /did not come to say so.*put API_HOME=worker back, and both hosts say it/s)
  assert.ok(at.asked() >= 53)
})

test('when wrangler does not confirm the switch, the script puts worker back too', async () => {
  const at = world({ before: OWN_ON_WORKER, after: [OWN_ON_WORKER] })
  const put = at.edges.put
  at.edges.put = async (setting, value) => (await put(setting, value)) && value === 'worker'
  const result = await turn('API_HOME', 'ovh', at)
  assert.equal(result.ok, false)
  assert.deepEqual(at.puts, PUT_OVH_THEN_WORKER)
  assert.match(said(result), /did not confirm.*put API_HOME=worker back/s)
})

test('when putting worker back fails too, it says what to do', async () => {
  const stuck = both(phase('own'), phase('own', { servedBy: 'ovh', databaseAnswers: false }))
  for (const at of [world({ before: OWN_ON_WORKER, after: [stuck] }), world({ before: OWN_ON_WORKER, putFails: true })]) {
    const result = await turn('API_HOME', 'ovh', at)
    assert.equal(result.ok, false)
    assert.deepEqual(at.puts, PUT_OVH_THEN_WORKER)
    assert.match(said(result), /Putting worker back did not work.*setting API_HOME, value worker, and the word switch/s)
    assert.doesNotMatch(said(result), /both hosts say it/)
  }
})

test('a way back to the Worker that fails is tried again, never sent to our server', async () => {
  const at = world({ before: both({}), putFails: true })
  const result = await turn('API_HOME', 'worker', at)
  assert.match(said(result), /setting API_HOME, value worker, and the word switch/)
  assert.doesNotMatch(said(result), /value ovh/)
})

/** The two hosts as the live edges meet them: `answers` by method, to a question that follows no redirect and waits only so long. */
function hosts(context, answers) {
  const asked = []
  context.mock.method(globalThis, 'fetch', async (url, { method = 'GET', body, redirect, signal }) => {
    assert.equal(redirect, 'manual')
    assert.ok(signal instanceof AbortSignal)
    const { host, pathname, searchParams } = new URL(url)
    asked.push(`${method} ${host}${pathname} ${searchParams.get('home')}${body ? ` ${body.length}` : ''}`)
    return answers[method]()
  })
  return asked
}
const NOT_READ = { commit: 'not a commit', why: 'nonsense', extra: 1 }

test('the hosts are asked for their health, and for the proof by the signed question, with a body too', async (context) => {
  const asked = hosts(context, {
    GET: () => Response.json({ ...FIT, ...NOT_READ }),
    POST: () => Response.json({ bodyArrives: true, ...NOT_READ }),
  })
  assert.deepEqual(await liveEdges.prove(), PROVEN)
  assert.deepEqual(asked.splice(0).sort(), [
    'GET dashboard.uwumat9.com/api/health ovh',
    'GET uwumat9.com/api/health ovh',
    'POST dashboard.uwumat9.com/api/health ovh 70000',
    'POST uwumat9.com/api/health ovh 70000',
  ])
  await liveEdges.ask()
  assert.deepEqual(asked, ['GET uwumat9.com/api/health null', 'GET dashboard.uwumat9.com/api/health null'])
})

test('a refused body is known by its status, for the front refuses without a word, and an unanswered one by nothing', async (context) => {
  for (const [refusal, sent] of [
    [() => new Response(null, { status: 411 }), { status: 411 }],
    [() => Response.json({ status: 'unavailable', why: 'away' }, { status: 503 }), { status: 503, why: 'away' }],
    [() => Promise.reject(new TypeError('fetch failed')), {}],
  ]) {
    hosts(context, { GET: () => Response.json(FIT), POST: refusal })
    assert.deepEqual(await liveEdges.prove(), both({ ...FIT, sent }))
    context.mock.restoreAll()
  }
})
