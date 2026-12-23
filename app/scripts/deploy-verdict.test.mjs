// Run with `npm run deploy:test` (app/). The Deploy step's verdict: the one refusal that is tolerated (ISSUES
// `INF-19`), and every other failure, which stays red.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { deployVerdict, routesOf } from './deploy-verdict.mjs'
import { CONFIG_FILES } from './environments.mjs'

const APEX = { pattern: 'example.com/*', zone_name: 'example.com' }
const DASHBOARD = { pattern: 'dashboard.example.com/*', zone_name: 'example.com' }
const WWW = { pattern: 'www.example.com/*', zone_name: 'example.com' }
const ROUTES = routesOf({ routes: [APEX, DASHBOARD, WWW] })

// A Deploy log as run 76 printed it, built here: colours, indentation, blank lines and CRLF, and no real account.
const WORKER = 'uwumat9-app'
const ACCOUNT = '0'.repeat(32)
const ESC = '\u001b['
const UPLOADED = `Uploaded ${WORKER} (12.28 sec)`
const WRAPPER = `${ESC}31mERROR${ESC}39m Wrangler deploy command failed:`
const LOGS_WRITTEN = '🪵  Logs were written to "/home/runner/.config/.wrangler/logs/wrangler.log"'
const DUPLICATE_KEY = [
  `${ESC}33m▲ ${ESC}43;33m[${ESC}43;30mWARNING${ESC}43;33m]${ESC}0m ${ESC}1mDuplicate key "options" in object literal${ESC}0m`,
  '',
  '    .open-next/server-functions/default/handler.mjs:12:40:',
  '      12 │ const answer = { options: first, options: "Error: the request failed" }',
  '         ╵                                  ~~~~~~~',
  '',
]

/** Wrangler's refusal of one trigger write, as it prints it; `extra` adds lines inside the block. */
const refusal = ({
  worker = WORKER,
  account = ACCOUNT,
  trigger = 'routes',
  reason = 'No access to the specified resource.',
  extra = [],
} = {}) => [
  '',
  `${ESC}31m✘ ${ESC}41;31m[${ESC}41;97mERROR${ESC}41;31m]${ESC}0m ${ESC}1mTrigger configuration for "${worker}" was only partially updated:${ESC}0m`,
  '',
  '  Routes:',
  `    - A request to the Cloudflare API (/accounts/${account}/workers/scripts/${worker}/${trigger}) failed.`,
  `    - ${reason}`,
  ...extra,
  '',
  '  Successful trigger changes were not rolled back.',
  '',
]

/** The line Node ends every crash with, whatever was thrown. */
const CRASH_FOOTER = 'Node.js v24.18.0'

const logOf = (...parts) => parts.flat().join('\r\n')
const RUN_76 = logOf(UPLOADED, refusal(), LOGS_WRITTEN, WRAPPER, DUPLICATE_KEY, DUPLICATE_KEY, refusal())

/** The verdict of an exit 1 whose routes are unchanged: what the log alone decides. */
const judged = (log, worker = WORKER) => deployVerdict(1, log, worker, ROUTES, ROUTES)

const assertFailed = (cases, reason) => {
  for (const [name, log] of Object.entries(cases)) {
    const result = judged(log)
    assert.equal(result.verdict, 'failed', name)
    assert.match(result.reason, reason, name)
  }
}

test('a deploy that exits 0 is clean, with an empty log and no base too', () => {
  assert.equal(deployVerdict(0, '', WORKER, null, null).verdict, 'clean')
  assert.equal(deployVerdict(0, RUN_76, WORKER, ROUTES, null).verdict, 'clean')
})

test('tolerates run 76, the refusal printed once or repeated, and routes listed in another order', () => {
  const reordered = routesOf({ routes: [WWW, APEX, DASHBOARD] })
  for (const log of [
    RUN_76,
    logOf(UPLOADED, refusal()),
    logOf(UPLOADED, WRAPPER, refusal()),
    logOf(UPLOADED, refusal(), refusal(), refusal()),
    logOf(UPLOADED, 'Node.js v24.18.0 runs this build', `Built with ${CRASH_FOOTER}`, refusal()),
  ]) {
    assert.equal(judged(log).verdict, 'tolerated', judged(log).reason)
    assert.equal(deployVerdict(1, log, WORKER, reordered, ROUTES).verdict, 'tolerated')
  }
})

test('requires worker upload', () => {
  assertFailed(
    {
      'no upload line': logOf(refusal()),
      'assets only': logOf('Uploaded 62 of 62 assets', '✨ Success! Uploaded 62 files (1.40 sec)', refusal()),
      'another Worker': logOf(`Uploaded ${WORKER}-dev (12.28 sec)`, refusal()),
      'uploaded after the refusal': logOf(refusal(), UPLOADED),
      'a failed upload': logOf(`✘ [ERROR] A request to the Cloudflare API (/accounts/${ACCOUNT}/workers/scripts/${WORKER}/versions) failed.`, refusal()),
      'an empty log': '',
    },
    /upload/,
  )
  // passed straight through: `judged` would take `undefined` for its own default
  assert.equal(deployVerdict(1, RUN_76, undefined, ROUTES, ROUTES).verdict, 'failed', 'a configuration with no name')
})

/** A second trigger's refusal inside the same block, as wrangler lists them. */
const beside = (title, trigger) =>
  refusal({
    extra: [
      '',
      `  ${title}:`,
      `    - A request to the Cloudflare API (/accounts/${ACCOUNT}/workers/scripts/${WORKER}/${trigger}) failed.`,
      '    - No access to the specified resource.',
    ],
  })

test('rejects a second trigger', () => {
  const own = (trigger) => `✘ [ERROR] A request to the Cloudflare API (/accounts/${ACCOUNT}/workers/scripts/${WORKER}/${trigger}) failed.`
  assertFailed(
    {
      'cron beside routes': logOf(UPLOADED, beside('Schedules', 'schedules')),
      'queue beside routes': logOf(UPLOADED, beside('Queue consumers', 'queues')),
      'domain beside routes': logOf(UPLOADED, beside('Custom domains', 'domains')),
      'a cron error of its own': logOf(RUN_76, own('schedules')),
      'a queue error of its own': logOf(RUN_76, own('queues')),
      'a domain error of its own': logOf(RUN_76, own('domains')),
    },
    /refusal|error/,
  )
})

test('rejects another refusal, or any other error beside one', () => {
  assertFailed(
    {
      'another reason': logOf(UPLOADED, refusal({ reason: 'The route is already assigned to another Worker.' })),
      'another endpoint': logOf(UPLOADED, refusal({ trigger: 'schedules' })),
      'an account that is not 32 hex digits': logOf(UPLOADED, refusal({ account: 'abc' })),
      'another Worker': logOf(UPLOADED, refusal({ worker: `${WORKER}-dev` })),
      'another Worker in the call only': logOf(UPLOADED, refusal()).replace(`scripts/${WORKER}/routes`, 'scripts/another/routes'),
      'a block cut off after its reason': logOf(RUN_76, refusal().slice(0, 6)),
      'no refusal at all': logOf(UPLOADED),
      'the wrapper alone': logOf(UPLOADED, WRAPPER),
      'a trailing TypeError': logOf(RUN_76, 'TypeError: fetch failed'),
      'a trailing Error': logOf(RUN_76, 'Error: socket hang up'),
      'a TypeError with a code': logOf(RUN_76, 'TypeError [ERR_INVALID_ARG_TYPE]: The first argument must be of type string'),
      'a RangeError with a code': logOf(RUN_76, 'RangeError [ERR_OUT_OF_RANGE]: The value of "size" is out of range'),
      'a DOMException': logOf(RUN_76, 'DOMException [TimeoutError]: The operation was aborted due to timeout'),
      'an Error without a message': logOf(RUN_76, 'Error', '    at deploy (file:///deploy.mjs:1:7)'),
      'an Error without a stack': logOf(RUN_76, '[TypeError: fetch failed]'),
      'node out of memory': logOf(RUN_76, 'FATAL ERROR: Reached heap limit Allocation failed'),
      'a fatal git error': logOf(RUN_76, 'fatal: not a git repository'),
      'an error after a bare CR': logOf(RUN_76, 'Uploading 10%\r✘ [ERROR] Something else'),
      // the three as Node printed them: nothing in their own words says error the way the lines above do
      'an uncaught exception in words of its own': logOf(RUN_76, 'file:///deploy.mjs:1', 'throw failure', '^', '', 'the deploy gave up', '', CRASH_FOOTER),
      'a rejected string': logOf(
        RUN_76,
        'node:internal/process/promises:392',
        '      new UnhandledPromiseRejection(reason);',
        '      ^',
        '',
        'UnhandledPromiseRejection: This error originated either by throwing inside of an async function without a catch block',
        '    at throwUnhandledRejectionsMode (node:internal/process/promises:392:7) {',
        "  code: 'ERR_UNHANDLED_REJECTION'",
        '}',
        '',
        CRASH_FOOTER,
      ),
      'a thrown object': logOf(RUN_76, 'file:///deploy.mjs:1', 'throw { code: 1 }', '^', '', '{ code: 1 }', '', CRASH_FOOTER),
      'a wrangler error': logOf(RUN_76, `${ESC}31m✘ ${ESC}41;31m[${ESC}41;97mERROR${ESC}41;31m]${ESC}0m Something else`),
      'a wrangler error without unicode': logOf(RUN_76, 'X [ERROR] Something else'),
      'a second OpenNext error': logOf(RUN_76, 'ERROR Populating the cache failed'),
      'an npm error': logOf(RUN_76, 'npm error code 1'),
      'an old npm error': logOf(RUN_76, 'npm ERR! code ELIFECYCLE'),
    },
    /refusal|error/,
  )
})

test('rejects a route change', () => {
  const changes = {
    'a route added': [APEX, DASHBOARD, WWW, { pattern: 'new.example.com/*', zone_name: 'example.com' }],
    'a route removed': [APEX, DASHBOARD],
    'a pattern changed': [APEX, DASHBOARD, { ...WWW, pattern: 'www.example.com/app/*' }],
    'a zone changed': [APEX, DASHBOARD, { ...WWW, zone_name: 'example.org' }],
    'a custom domain made': [APEX, DASHBOARD, { ...WWW, custom_domain: true }],
    'a route listed twice': [APEX, DASHBOARD, WWW, WWW],
  }
  for (const [name, list] of Object.entries(changes)) {
    const result = deployVerdict(1, RUN_76, WORKER, routesOf({ routes: list }), ROUTES)
    assert.equal(result.verdict, 'failed', name)
    // why it matters: the uploaded commit can be the next deploy's base although its routes were never written
    assert.match(result.reason, /next base/, name)
    assert.match(result.reason, /check and repair/, name)
  }
  for (const [name, routes, base] of [
    ['no base', ROUTES, null],
    ['unreadable routes', null, ROUTES],
    ['neither readable', null, null],
  ]) {
    assert.equal(deployVerdict(1, RUN_76, WORKER, routes, base).verdict, 'failed', name)
  }
})

test('never tolerates an exit other than 1', () => {
  for (const code of [2, 130, Number.NaN]) assert.equal(deployVerdict(code, RUN_76, WORKER, ROUTES, ROUTES).verdict, 'failed', String(code))
})

// The command itself, in a repository of its own: two commits whose routes differ, the second one checked out.
const CLI = fileURLToPath(new URL('./deploy-verdict.mjs', import.meta.url))
const FIXTURE = fileURLToPath(new URL('../.deploy-verdict-fixture-', import.meta.url))
// a hook (pre-push) sets these, and they would point every git call below at the project's own repository
const GIT_OVERRIDES = /^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY)$/i

const configText = (routes) => `// a synthetic production configuration
{
  "name": "${WORKER}",
  /* a pattern holds the two characters that close a block comment */
  "routes": ${JSON.stringify(routes)},
}
`

function inFixtureRepository(run) {
  const root = mkdtempSync(FIXTURE)
  try {
    const app = join(root, 'app')
    mkdirSync(app)
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_OVERRIDES.test(name)))
    const identity = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false']
    const git = (...args) => execFileSync('git', [...identity, ...args], { cwd: root, env, encoding: 'utf8', stdio: 'pipe' }).trim()
    git('init', '--quiet')
    const commit = (routes) => {
      writeFileSync(join(app, CONFIG_FILES.production), configText(routes))
      git('add', '--', 'app')
      git('commit', '--quiet', '-m', 'configuration')
      return git('rev-parse', 'HEAD')
    }
    const a = commit([APEX])
    const b = commit([APEX, DASHBOARD])
    const log = join(root, 'deploy.log')
    writeFileSync(log, RUN_76)
    const cliWith = (credential, ...args) =>
      spawnSync(process.execPath, [CLI, ...args], { cwd: app, env: { ...env, CLOUDFLARE_API_TOKEN: credential }, encoding: 'utf8' })
    const cli = (...args) => cliWith('', ...args)
    run({ root, app, a, b, log, cli, cliWith })
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
}

const ERROR_TITLE = '::error title=wrangler deploy failed::'

/** A failed run: exit 1, one annotation and nothing else, no stack trace. Returns the message, unescaped. */
function errorMessage({ status, stdout, stderr }, name) {
  assert.equal(status, 1, name)
  assert.equal(stderr, '', name)
  assert.ok(stdout.startsWith(ERROR_TITLE), `${name}: ${stdout}`)
  assert.equal(stdout.trimEnd().split('\n').length, 1, name)
  assert.doesNotMatch(stdout, /%0A\s+at /, name)
  assert.doesNotMatch(stdout, /\r|%(?!25|0D|0A)/, `${name}: a CR or a % the runner would misread`)
  return stdout.slice(ERROR_TITLE.length).trimEnd().replaceAll('%0D', '\r').replaceAll('%0A', '\n').replaceAll('%25', '%')
}

test('the command tolerates the refusal over a base with the same routes, and not over one with others', () => {
  inFixtureRepository(({ a, b, log, cli }) => {
    const same = cli('1', log, b)
    assert.equal(same.status, 0, same.stdout + same.stderr)
    assert.equal(same.stderr, '')
    const lines = same.stdout.trimEnd().split('\n')
    assert.equal(lines.length, 1)
    assert.match(lines[0], /^::warning title=INF-19::.*routes.*Zone, Workers Routes, Edit, on uwumat9\.com/)

    assert.match(errorMessage(cli('1', log, a), 'routes changed'), /^the routes differ .*next base/)
  })
})

test('the command says nothing about a deploy that exits 0, and reads nothing for it', () => {
  inFixtureRepository(({ root, log, cli }) => {
    for (const run of [cli('0', log, ''), cli('0', join(root, 'no-such.log'), 'not a commit')]) {
      assert.deepEqual([run.status, run.stdout, run.stderr], [0, '', ''])
    }
  })
})

test('the command fails safely on a base, a log or a configuration it cannot use', () => {
  inFixtureRepository(({ root, app, b, log, cli }) => {
    assert.match(errorMessage(cli('1', log, ''), 'empty base'), /could not both be read/)
    assert.match(errorMessage(cli('1', log, 'f'.repeat(40)), 'unknown base'), /could not both be read/)
    assert.match(errorMessage(cli('1', log, b.slice(0, 7)), 'short base'), /could not both be read/)
    assert.match(errorMessage(cli('1', log, `${b.toUpperCase()}`), 'upper-case base'), /could not both be read/)
    assert.match(errorMessage(cli('1', join(root, 'no-such.log'), b), 'no log'), /log could not be read/)
    assert.match(errorMessage(cli('', log, b), 'no exit code'), /exit code could not be read/)
    writeFileSync(join(app, CONFIG_FILES.production), '{ "name": ')
    assert.match(errorMessage(cli('1', log, b), 'broken configuration'), /configuration could not be read/)
    unlinkSync(join(app, CONFIG_FILES.production))
    assert.match(errorMessage(cli('1', log, b), 'no configuration'), /configuration could not be read/)
  })
})

test('the error shows the end of the log without colours, account or server address, escaped on one line', () => {
  inFixtureRepository(({ log, b, cli }) => {
    const id = 'a1'.repeat(16)
    const address = '203.0.113.7'
    const sha = 'abcdef1234'.repeat(4)
    const end = `/accounts/${id}/workers/scripts/${WORKER}/routes at ${address}. 100% of ${sha}`
    writeFileSync(log, `${logOf('✘ padding '.repeat(500), RUN_76, `${ESC}31m${end}${ESC}39m`)}\n`)
    const message = errorMessage(cli('2', log, b), 'long log')
    const tail = message.slice(message.indexOf('\n') + 1)
    assert.match(message, /ended with code 2/)
    assert.ok(Buffer.byteLength(tail) <= 3500, String(Buffer.byteLength(tail)))
    assert.ok(Buffer.byteLength(tail) > 3400, 'the end of the log, not a line of it')
    assert.ok(tail.endsWith(`/accounts/${ACCOUNT}/workers/scripts/${WORKER}/routes at 0.0.0.0. 100% of ${sha}\n`), tail.slice(-200))
    for (const hidden of [id, address, '\u001b', '�']) assert.ok(!message.includes(hidden), JSON.stringify(hidden))

    // the account is hidden before the cut, so a cut through it leaves no half of it behind
    writeFileSync(log, `${id}${'x'.repeat(3484)}`)
    assert.ok(!errorMessage(cli('2', log, b), 'cut through the account').includes('a1a1'))
  })
})

test("the error hides the deploy's credential, whole or cut, and every IPv6 address", () => {
  inFixtureRepository(({ log, cliWith }) => {
    const fake = 'k3y-'.repeat(10)
    const shown = (text) => {
      writeFileSync(log, text)
      return errorMessage(cliWith(fake, '2', log, ''), text.slice(0, 60))
    }
    assert.ok(shown(`sent with ${fake} to Cloudflare`).endsWith('sent with *** to Cloudflare'))
    // the cut falls inside the credential: its last 17 characters would be left, which no mask of the whole finds
    assert.ok(!shown(`${fake}${'x'.repeat(3483)}`).includes('k3y-'))

    const addresses = ['2001:db8::7', '2001:db8::7:443', '[2001:db8::7]:443', 'host:2001:db8::7.', '2001:db8:0:1:2:3:4:7', '2001:db8:0:1:2:3:4:7:443', '::ffff:203.0.113.7']
    assert.doesNotMatch(shown(addresses.join(' refused\n')), /2001|db8|ffff|203/i)
    // six groups and a dotted IPv4; in the last, the cut falls after the first group and would leave the other five
    const mixed = '2001:db8:0:1:2:3:203.0.113.7'
    for (const text of [mixed, `host:${mixed} refused`, `[${mixed}]:443`, `${mixed}${'x'.repeat(3477)}`]) {
      assert.doesNotMatch(shown(text), /2001|db8|0:1:2:3|203/i)
    }
    const kept = `at 12:34:56 in handler.mjs:12:40: a::before of ${'abcdef1234'.repeat(4)}, 12:34:56:0.0.0.0 and a.mjs:12:40:0.0.0.0`
    assert.ok(shown(kept).endsWith(kept))
  })
})

test('reads route, routes or both, sorted by pattern, with every route kept whole', () => {
  assert.deepEqual(routesOf({ route: 'b.example.com/*' }), ['b.example.com/*'])
  assert.deepEqual(routesOf({ routes: [WWW, APEX, DASHBOARD] }), [DASHBOARD, APEX, WWW])
  assert.deepEqual(routesOf({ route: WWW, routes: [APEX, DASHBOARD] }), [DASHBOARD, APEX, WWW])
  assert.deepEqual(routesOf({ route: APEX, routes: [APEX] }), [APEX, APEX])
  assert.deepEqual(routesOf({ name: 'no-routes' }), [])
  const routes = [WWW, APEX]
  routesOf({ routes })
  assert.deepEqual(routes, [WWW, APEX])
})

test('answers the same whatever order routes are listed in, equal patterns included', () => {
  const custom = { pattern: 'example.com/*', custom_domain: true }
  const listed = [APEX, custom, 'example.com/*', DASHBOARD]
  assert.deepEqual(routesOf({ routes: listed }), routesOf({ routes: [...listed].reverse() }))
})

test('tells a changed pattern, zone_name or custom_domain apart', () => {
  const before = routesOf({ routes: [{ ...APEX, custom_domain: false }, WWW] })
  for (const change of [{ pattern: 'example.org/*' }, { zone_name: 'example.org' }, { custom_domain: true }]) {
    const after = routesOf({ routes: [{ ...APEX, custom_domain: false, ...change }, WWW] })
    assert.notDeepEqual(after, before, JSON.stringify(change))
  }
})

test('answers null for anything it cannot read as routes', () => {
  const malformed = [
    null,
    undefined,
    'example.com/*',
    [APEX],
    { routes: 'example.com/*' },
    { routes: null },
    { route: '' },
    { route: null },
    { route: 5 },
    { routes: [APEX, ''] },
    { routes: [{}] },
    { routes: [{ pattern: '' }] },
    { routes: [{ pattern: 3 }] },
    { routes: [null] },
    { routes: [['example.com/*']] },
  ]
  for (const config of malformed) assert.equal(routesOf(config), null, JSON.stringify(config))
})
