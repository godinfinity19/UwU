// Run with `npm run deploy:test` (app/). The hand that turns the setting that moves the site's API: what it lets through,
// what it asks production before and after, and that the value never reaches a command line.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { CONFIG_FILES, readConfig } from './environments.mjs'
import { HOMES, PUT_ARGUMENTS, SETTING, edges as liveEdges, switchHome } from './switch-setting.mjs'
import { FIT, ON_OURS, ON_WORKER, PROVEN, PUT_OVH_THEN_WORKER, RUNNER, both, by, said, world } from './switch-world.mjs'

const turn = (home, at, env = RUNNER) => switchHome({ home, env }, at.edges)

test('off a GitHub runner nothing is asked and nothing is set', async () => {
  for (const env of [{}, { GITHUB_ACTIONS: 'false' }]) {
    const at = world({ before: ON_WORKER })
    at.edges.ask = async () => assert.fail('production was asked')
    const result = await turn('ovh', at, env)
    assert.equal(result.ok, false)
    assert.match(said(result), /only the Switch workflow/)
    assert.deepEqual(at.puts, [])
  }
})

test('only its two homes pass; anything else stops before anything runs', async () => {
  assert.deepEqual(HOMES, ['worker', 'ovh'])
  for (const home of ['', 'own', 'constructor', 'worker ']) {
    const at = world({ before: ON_WORKER })
    at.edges.ask = async () => assert.fail('production was asked')
    assert.equal((await turn(home, at)).ok, false, home)
    assert.deepEqual(at.puts, [])
  }
})

test('the API goes to our server once that server is proven, and both hosts say so', async () => {
  const at = world({ before: ON_WORKER, after: [ON_OURS] })
  const result = await turn('ovh', at)
  assert.equal(result.ok, true)
  assert.match(said(result), /Both hosts say API_HOME=ovh\./)
  assert.deepEqual(at.puts, ['ovh'])
})

test('the same home again is set and says so', async () => {
  for (const [home, now] of [['worker', ON_WORKER], ['ovh', ON_OURS]]) {
    const at = world({ before: now })
    const result = await turn(home, at)
    assert.equal(result.ok, true, home)
    assert.match(said(result), /already/)
    assert.deepEqual(at.puts, [home])
  }
})

test('the API comes back to the Worker whatever production says, or when it says nothing', async () => {
  const at = world({ before: both({}), after: [both({ servedBy: 'worker' })] })
  assert.equal((await turn('worker', at)).ok, true)
  assert.deepEqual(at.puts, ['worker'])
})

test('success needs both hosts to say the new state several times in a row', async () => {
  const half = both({}, by('worker'))
  const at = world({ before: ON_OURS, after: [ON_OURS, ON_WORKER, ON_WORKER, ON_WORKER, half, ...Array(5).fill(ON_WORKER)] })
  assert.equal((await turn('worker', at)).ok, true)
  assert.equal(at.asked(), 10)
})

test('after about four minutes without it, it fails loudly and says how to go on', async () => {
  const at = world({ before: ON_OURS, after: [both(by('worker'), {})] })
  const result = await turn('worker', at)
  assert.equal(result.ok, false)
  assert.ok(at.seconds() >= 230 && at.seconds() <= 250, `${at.seconds()} seconds`)
  assert.match(said(result), /did not come to say so.*To finish the way back, run this workflow again with home worker/s)
})

test('our server is not taken for home where its database does not answer, or where the public site left the Worker', async () => {
  for (const after of [both(by('worker'), by('ovh', { databaseAnswers: false })), both(by('worker'), { servedBy: 'ovh' }), both(by('ovh'))]) {
    const at = world({ before: ON_WORKER, after: [...Array(48).fill(after), ON_WORKER] })
    assert.equal((await turn('ovh', at)).ok, false)
    assert.deepEqual(at.puts, PUT_OVH_THEN_WORKER)
  }
})

test('when wrangler does not confirm, nothing is claimed', async () => {
  const at = world({ before: ON_OURS, putFails: true })
  const result = await turn('worker', at)
  assert.equal(result.ok, false)
  assert.match(said(result), /did not confirm/)
  assert.equal(at.asked(), 0)
})

test('wrangler is told the setting’s name and the production file, never the value', () => {
  assert.deepEqual(PUT_ARGUMENTS, ['--no', '--', 'wrangler', 'secret', 'put', 'API_HOME', '--config', 'wrangler.production.jsonc'])
})

test('the setting is no plain variable of the production file too, which a deploy would set over the secret', () => {
  const production = readConfig(fileURLToPath(new URL(`../${CONFIG_FILES.production}`, import.meta.url)))
  assert.equal(Object.hasOwn(production.vars ?? {}, SETTING), false)
})

const lacking = (extra) => both({ ...PROVEN.site, ...extra })

test('the API is not sent to our server before the signed question proves it, and the sentence says what is missing', async () => {
  const cases = [
    [lacking({ servedBy: 'worker' }), /site host did not say servedBy: "ovh"\./],
    [both({ why: 'stale' }), /did not say servedBy: "ovh" \(stale\)/],
    [both({}), /did not say servedBy: "ovh"/],
    [both(PROVEN.site, { why: 'altered' }), /dashboard host did not say servedBy: "ovh" \(altered\)/],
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
    const at = world({ before: ON_WORKER, proof: [answer] })
    const result = await turn('ovh', at)
    assert.equal(result.ok, false)
    assert.match(said(result), words)
    assert.match(said(result), /Nothing was changed/)
    assert.deepEqual(at.puts, [])
  }
})

test('a switch to our server says which build each home runs, and that they differ when they do', async () => {
  const [ours, theirs] = ['a'.repeat(40), 'b'.repeat(40)]
  const before = both(by('worker', { commit: theirs }))
  for (const [commit, words] of [
    [ours, /The Worker runs bbbbbbbb and our server aaaaaaaa: not the same build\./],
    [theirs, /The Worker and our server both run bbbbbbbb\./],
    [undefined, /The Worker runs bbbbbbbb and our server an unnamed build: not the same build\./],
  ]) {
    const result = await turn('ovh', world({ before, after: [ON_OURS], proof: [lacking({ commit })] }))
    assert.equal(result.ok, true)
    assert.match(said(result), words)
  }
})

test('a build from before the body was asked for stops the switch, and both builds are named', async () => {
  const [theirs, ours] = ['b'.repeat(40), 'a'.repeat(40)]
  const at = world({ before: both(by('worker', { commit: theirs })), proof: [lacking({ commit: ours, sent: { status: 405 } })] })
  const result = await turn('ovh', at)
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
    const at = world({ before: both(by('worker', { commit: 'b'.repeat(40) })), proof: [lacking(extra)] })
    assert.doesNotMatch(said(await turn('ovh', at)), /build/)
  }
})

test('a server holding another vault key than the Worker is never sent the API', async () => {
  // what both hosts say when our server refuses the Worker's signature
  const at = world({ before: ON_WORKER, proof: [both({ why: 'altered' })] })
  const result = await turn('ovh', at)
  assert.equal(result.ok, false)
  assert.match(said(result), /\(altered\).*Nothing was changed/s)
  assert.deepEqual(at.puts, [])
})

test('the proof has to hold several times in a row', async () => {
  const at = world({ before: ON_WORKER, proof: [PROVEN, PROVEN, PROVEN, PROVEN, lacking({ edgeAnswers: false })] })
  assert.equal((await turn('ovh', at)).ok, false)
  assert.equal(at.proofs(), 5)
  assert.deepEqual(at.puts, [])
})

test('the way back to the Worker asks for no proof', async () => {
  const at = world({ before: ON_OURS, after: [ON_WORKER], proof: [both({})] })
  assert.equal((await turn('worker', at)).ok, true)
  assert.equal(at.proofs(), 0)
})

test('the way back does not wait on the file the proof takes its body from: a Node that cannot load it runs the script', () => {
  const script = new URL('./switch-setting.mjs', import.meta.url).href
  const run = spawnSync(process.execPath, ['--no-experimental-strip-types', '--input-type=module', '--eval', `await import(${JSON.stringify(script)})`], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
})

test('a switch that does not arrive is put back by the script, which waits until both hosts say so', async () => {
  const away = both(by('worker'), {})
  // eight minutes of the same answer, then the hosts come to say worker again
  const after = [...Array(48).fill(away), ON_WORKER]
  const at = world({ before: ON_WORKER, after })
  const result = await turn('ovh', at)
  assert.equal(result.ok, false)
  assert.deepEqual(at.puts, PUT_OVH_THEN_WORKER)
  assert.match(said(result), /did not come to say so.*put API_HOME=worker back, and both hosts say it/s)
  assert.ok(at.asked() >= 53)
})

test('when wrangler does not confirm the switch, the script puts worker back too', async () => {
  const at = world({ before: ON_WORKER, after: [ON_WORKER] })
  const put = at.edges.put
  at.edges.put = async (home) => (await put(home)) && home === 'worker'
  const result = await turn('ovh', at)
  assert.equal(result.ok, false)
  assert.deepEqual(at.puts, PUT_OVH_THEN_WORKER)
  assert.match(said(result), /did not confirm.*put API_HOME=worker back/s)
})

test('when putting worker back fails too, it says what to do', async () => {
  const stuck = both(by('worker'), by('ovh', { databaseAnswers: false }))
  for (const at of [world({ before: ON_WORKER, after: [stuck] }), world({ before: ON_WORKER, putFails: true })]) {
    const result = await turn('ovh', at)
    assert.equal(result.ok, false)
    assert.deepEqual(at.puts, PUT_OVH_THEN_WORKER)
    assert.match(said(result), /Putting worker back did not work.*home worker, and the word switch/s)
    assert.doesNotMatch(said(result), /both hosts say it/)
  }
})

test('a way back to the Worker that fails is tried again, never sent to our server', async () => {
  const at = world({ before: both({}), putFails: true })
  const result = await turn('worker', at)
  assert.match(said(result), /home worker, and the word switch/)
  assert.doesNotMatch(said(result), /home ovh/)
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

test('an answer from a home nobody knows says nothing of where it came from', async (context) => {
  hosts(context, { GET: () => Response.json({ servedBy: 'elsewhere', ...NOT_READ }) })
  assert.deepEqual(await liveEdges.ask(), { site: {}, dashboard: {} })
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
