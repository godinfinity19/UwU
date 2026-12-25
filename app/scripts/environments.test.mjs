// Run with `npm run deploy:test` (app/). The two deployments of this app, and what keeps them apart.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// OpenNext's own reader of .env files: the test asks it, not a copy of its rules
import { extractProjectEnvVars } from '../node_modules/@opennextjs/cloudflare/dist/cli/utils/extract-project-env-vars.js'

import {
  CONFIG_FILES,
  GATE_COMMANDS,
  PRODUCTION_DATABASE,
  bakedFiles,
  bakedModes,
  buildEnvironment,
  cleanEnvironment,
  databaseOf,
  deployedAddress,
  gateFor,
  hiddenFromStatus,
  ignoredInputs,
  installedTreeDrift,
  lockfileDrift,
  mayPublishProduction,
  readConfig,
  runtimeShape,
  shapeDifferences,
  sharedWithProduction,
} from './environments.mjs'

const at = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url))
const production = readConfig(at(CONFIG_FILES.production))
const development = readConfig(at(CONFIG_FILES.development))
const scripts = JSON.parse(readFileSync(at('package.json'), 'utf8')).scripts

/** What is refused once the development configuration has one thing changed: each guard is broken once. */
const refusal = (change, against = production) => sharedWithProduction({ ...development, ...change }, against).join('\n')
const withVars = (vars) => ({ vars: { ...development.vars, ...vars } })

test('the development configuration in the repository shares nothing with production', () => {
  assert.deepEqual(sharedWithProduction(development, production), [])
})

test('and it is the same Worker in everything that does not name a deployment', () => {
  assert.deepEqual(runtimeShape(development), runtimeShape(production))
})

test('the default file is development, and production has a name of its own', () => {
  assert.equal(CONFIG_FILES.development, 'wrangler.jsonc')
  assert.equal(development.name, 'uwumat9-app-dev')
  assert.equal(production.name, 'uwumat9-app')
})

test('a configuration is read with its comments, and a pattern that holds "/*" stays whole', () => {
  assert.equal(production.routes[0].pattern, 'uwumat9.com/*')
})

test("production's name is refused", () => {
  assert.match(refusal({ name: production.name }), /name/)
})

test('a route of any kind is refused: the development Worker answers on workers.dev only', () => {
  assert.match(refusal({ routes: [{ pattern: 'dev.example.net/*', zone_name: 'example.net' }] }), /route/)
  assert.match(refusal({ route: 'dev.example.net/*' }), /route/)
})

test('a configuration that does not ask for workers.dev is refused', () => {
  assert.match(refusal({ workers_dev: false }), /workers_dev/)
  assert.match(refusal({ workers_dev: undefined }), /workers_dev/)
})

test("production's queue is refused, as a producer, as a consumer and as a dead-letter queue", () => {
  const queue = production.queues.producers[0].queue
  const [consumer] = development.queues.consumers
  assert.match(refusal({ queues: { producers: [{ binding: 'ENGINE_HEALTH', queue }], consumers: [consumer] } }), /queue/)
  assert.match(refusal({ queues: { producers: development.queues.producers, consumers: [{ ...consumer, queue }] } }), /queue/)
  assert.match(refusal({ queues: { producers: development.queues.producers, consumers: [{ ...consumer, dead_letter_queue: queue }] } }), /queue/)
})

test("a dead-letter queue names a deployment, so the shape the two share leaves it out", () => {
  const withDeadLetters = (name) => ({ ...production, queues: { ...production.queues, consumers: [{ ...production.queues.consumers[0], dead_letter_queue: name }] } })
  assert.deepEqual(runtimeShape(withDeadLetters('one')), runtimeShape(withDeadLetters('another')))
})

test('the model Cloudflare runs for the Worker is bound in both files or in neither (BUG-67)', () => {
  const { ai, ...without } = production
  assert.deepEqual(ai, { binding: 'AI' })
  assert.deepEqual(shapeDifferences(without, production), ['ai'])
  assert.deepEqual(shapeDifferences(production, { ...production, ai: { binding: 'MODEL' } }), ['ai'])
  assert.deepEqual(shapeDifferences({ ...production, ai: { ...ai } }, production), [])
})

test("production's rate-limit counters are refused", () => {
  const shared = development.ratelimits.map((limit, index) => (index === 0 ? { ...limit, namespace_id: production.ratelimits[0].namespace_id } : limit))
  assert.match(refusal({ ratelimits: shared }), /rate-limit/)
})

test('rooms that belong to another Worker are refused', () => {
  assert.match(refusal({ durable_objects: { bindings: [{ name: 'LIVE_ROOM', class_name: 'Room', script_name: production.name }] } }), /LIVE_ROOM/)
})

test('a binding to the production Worker is refused', () => {
  assert.match(refusal({ services: [{ binding: 'PRODUCTION', service: production.name }] }), /PRODUCTION/)
})

test('an address of its own is refused: one host serves the environment, so the three stay empty', () => {
  for (const name of ['APP_URL', 'DASHBOARD_URL', 'COOKIE_DOMAIN']) {
    assert.match(refusal(withVars({ [name]: 'https://example.net' })), new RegExp(name), name)
  }
})

test('a secret written into the file is refused, whatever the value', () => {
  for (const name of ['SUPABASE_SERVICE_ROLE_KEY', 'OWN_DATABASE', 'DATABASE_PHASE', 'API_HOME', 'TOKEN_ENCRYPTION_KEY', 'TOKEN_ENCRYPTION_KEY_PREVIOUS', 'PLATFORM_ADMIN_USER_IDS', 'CONTABO_CLIENT_SECRET']) {
    assert.match(refusal(withVars({ [name]: 'x' })), new RegExp(`${name} is a secret`), name)
  }
})

test("production's database is refused wherever it is named, in any case", () => {
  assert.match(refusal(withVars({ NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_DATABASE}.supabase.co`, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k' })), /names production/)
  assert.match(refusal(withVars({ SOMETHING: PRODUCTION_DATABASE.toUpperCase() })), /names production/)
})

test("a value that names production's hosts is refused, wherever it sits and however it is written", () => {
  assert.match(refusal(withVars({ SOMETHING_NEW: 'https://Dashboard.UwUMat9.com/x' })), /vars\.SOMETHING_NEW names production/)
  assert.match(refusal({ assets: { ...development.assets, not_found_handling: 'https://uwumat9.com' } }), /assets\.not_found_handling names production/)
})

test('a host production answers on by a custom domain, with no zone, is still production', () => {
  const onCustomDomain = { ...production, routes: [{ pattern: 'uwumat9.com', custom_domain: true }] }
  assert.match(refusal(withVars({ SOMETHING_NEW: 'https://uwumat9.com/x' }), onCustomDomain), /names production/)
})

test('a key with no rule here is refused, and so is an env block', () => {
  for (const key of ['tail_consumers', 'workflows', 'hyperdrive', 'unsafe', 'dispatch_namespaces', 'secrets_store_secrets']) {
    assert.match(refusal({ [key]: [] }), new RegExp(`"${key}"`), key)
  }
  assert.match(refusal({ env: { other: { name: production.name } } }), /env block/)
})

test('a store that production also uses is refused', () => {
  const store = { kv_namespaces: [{ binding: 'CACHE', id: 'abc' }], r2_buckets: [{ binding: 'FILES', bucket_name: 'files' }], d1_databases: [{ binding: 'DB', database_id: 'd1' }] }
  const found = sharedWithProduction({ ...development, ...store }, { ...production, ...store }).join('\n')
  assert.match(found, /CACHE/)
  assert.match(found, /FILES/)
  assert.match(found, /DB/)
  assert.deepEqual(sharedWithProduction({ ...development, ...store }, production), [])
})

test('the .env files are named in any case, and nothing else is', () => {
  const names = ['.env', '.env.example', '.ENV.Example', '.env.local', '.ENV.local', '.env.production', '.env.development.local', '.env.test', '.dev.vars', '.envrc', 'package.json']
  assert.deepEqual(bakedFiles(names), ['.env', '.env.local', '.ENV.local', '.env.production', '.env.development.local', '.env.test'])
})

test('every .env file OpenNext copies into a bundle is one the deploy refuses', () => {
  const candidates = [
    '.env', '.env.local', '.env.example', '.env.production', '.env.production.local', '.env.development',
    '.env.development.local', '.env.test', '.env.test.local', '.env.staging', '.dev.vars', '.envrc', 'env',
  ]
  const folder = mkdtempSync(join(tmpdir(), 'opennext-env-'))
  try {
    candidates.forEach((name, index) => writeFileSync(join(folder, name), `MARK_${index}=1\n`))
    const read = new Set()
    for (const mode of ['production', 'development', 'test']) {
      for (const key of Object.keys(extractProjectEnvVars(mode, { monorepoRoot: folder, appPath: folder }))) {
        read.add(candidates[Number(key.slice('MARK_'.length))])
      }
    }
    assert.ok(read.size >= 7, `OpenNext read ${read.size} files: the oracle did not run`)
    assert.deepEqual([...read].filter((name) => !bakedFiles([name]).length), [])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('only a GitHub runner publishes production', () => {
  assert.equal(mayPublishProduction({ GITHUB_ACTIONS: 'true' }), true)
  assert.equal(mayPublishProduction({}), false)
  assert.equal(mayPublishProduction({ GITHUB_ACTIONS: 'false' }), false)
  assert.equal(mayPublishProduction({ CI: 'true' }), false)
})

test('every package script that deploys passes the guard and names production, or is the development deploy', () => {
  const deploying = Object.entries(scripts).filter(([, line]) => /(opennextjs-cloudflare|wrangler)\s+deploy/.test(line))
  assert.ok(deploying.length > 0)
  for (const [name, line] of deploying) {
    assert.ok(line.startsWith('node scripts/deploy-guard.mjs && '), `${name} does not start with the guard`)
    assert.ok(line.includes(`--config ${CONFIG_FILES.production}`), `${name} does not name ${CONFIG_FILES.production}`)
  }
  assert.equal(scripts['cf:deploy:dev'], 'node scripts/deploy-dev.mjs')
})

test('the build and the types the CI checks are production\'s', () => {
  for (const name of ['cf:build', 'typecheck:worker']) {
    assert.ok(scripts[name].includes(`--config ${CONFIG_FILES.production}`), `${name} does not name ${CONFIG_FILES.production}`)
  }
})

test('the shell hands the build and wrangler nothing that changes what is built or where it goes, and no secret', () => {
  const shell = {
    PATH: '/bin', HOME: '/home/someone', CLOUDFLARE_API_TOKEN: 'kept: it is how CI signs in',
    NEXT_PUBLIC_SUPABASE_URL: 'https://elsewhere.supabase.co', next_public_other: 'x', NEXT_PRIVATE_X: 'x', __NEXT_X: 'x',
    NEXTJS_ENV: 'development', OPEN_NEXT_X: 'x', SKIP_NEXT_APP_BUILD: '1', NODE_ENV: 'development', CLOUDFLARE_ENV: 'other',
    CLOUDFLARE_ACCOUNT_ID: 'other', WRANGLER_OUTPUT_FILE_PATH: '/x', SUPABASE_SERVICE_ROLE_KEY: 's', TOKEN_ENCRYPTION_KEY: 't',
    TOKEN_ENCRYPTION_KEY_PREVIOUS: 't', PLATFORM_ADMIN_USER_IDS: 'p', CONTABO_API_PASSWORD: 'c',
    WRANGLER_CI_OVERRIDE_NAME: 'uwumat9-app', wrangler_log: 'debug', CLOUDFLARE_API_BASE_URL: 'https://elsewhere', CLOUDFLARE_COMPLIANCE_REGION: 'x',
    NODE_OPTIONS: '--require ./x.js', BROWSERSLIST: 'ie 6', UWU_CHECKED_COMMIT: 'a stale one',
    CLOUDFLARE_API_KEY: 'kept: the old way to sign in', CLOUDFLARE_EMAIL: 'kept with it',
  }
  assert.deepEqual(Object.keys(cleanEnvironment(shell)).sort(), ['CLOUDFLARE_API_KEY', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_EMAIL', 'HOME', 'PATH'])
})

test('the build gets the database the development file names, none by default (ADR-102), the commit, and a key that is no one\'s', () => {
  const shell = { PATH: '/bin', NEXT_PUBLIC_SUPABASE_URL: 'https://elsewhere.supabase.co', TOKEN_ENCRYPTION_KEY: 'the shell key', SKIP_NEXT_APP_BUILD: '1', SUPABASE_SERVICE_ROLE_KEY: 's' }
  const built = buildEnvironment(shell, { url: 'https://dev.supabase.co', key: 'public' }, 'abc123')
  assert.equal(built.SKIP_NEXT_APP_BUILD, undefined)
  assert.equal(built.SUPABASE_SERVICE_ROLE_KEY, undefined)
  assert.equal(built.NEXT_PUBLIC_SUPABASE_URL, 'https://dev.supabase.co')
  assert.equal(built.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'public')
  assert.equal(built.NEXT_PUBLIC_BUILD_SHA, 'abc123')
  assert.equal(built.TOKEN_ENCRYPTION_KEY, Buffer.alloc(32).toString('base64'))
  assert.equal(built.PATH, '/bin')
  const none = buildEnvironment({}, null, 'abc123')
  assert.equal(none.NEXT_PUBLIC_SUPABASE_URL, '')
  assert.equal(none.NEXT_PUBLIC_SUPABASE_ANON_KEY, '')
})

test('the database is both public values or neither', () => {
  assert.deepEqual(databaseOf({ vars: { NEXT_PUBLIC_SUPABASE_URL: ' https://dev.supabase.co ', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k' } }), { url: 'https://dev.supabase.co', key: 'k' })
  assert.equal(databaseOf({ vars: { NEXT_PUBLIC_SUPABASE_URL: '', NEXT_PUBLIC_SUPABASE_ANON_KEY: '' } }), null)
  assert.equal(databaseOf({}), null)
  assert.throws(() => databaseOf({ vars: { NEXT_PUBLIC_SUPABASE_URL: 'https://dev.supabase.co' } }), /without the other/)
  assert.throws(() => databaseOf({ vars: { NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k' } }), /without the other/)
})

test("the address is read from wrangler's output file, for this Worker only", () => {
  const lines = [
    'not json',
    JSON.stringify({ type: 'wrangler-session', version: 1 }),
    JSON.stringify({ type: 'deploy', worker_name: 'uwumat9-app', targets: ['https://uwumat9-app.example.workers.dev'] }),
    JSON.stringify({ type: 'deploy', worker_name: 'uwumat9-app-dev', targets: ['schedule: */5 * * * *', 'https://uwumat9-app-dev.example.workers.dev'] }),
    JSON.stringify({ type: 'version-upload', worker_name: 'uwumat9-app-dev', targets: ['https://another.example.workers.dev'] }),
    '{"type":"deploy","worker_na',
  ].join('\n')
  assert.equal(deployedAddress(lines, 'uwumat9-app-dev'), 'https://uwumat9-app-dev.example.workers.dev')
  assert.equal(deployedAddress(lines, 'another'), null)
  assert.equal(deployedAddress(JSON.stringify({ type: 'deploy', worker_name: 'w', targets: ['https://w.example.workers.dev.evil.net'] }), 'w'), null)
  assert.equal(deployedAddress('', 'w'), null)
})

test('packages that are not the ones the lockfile pins are named', () => {
  const manifest = { dependencies: { next: '15.5.28' }, devDependencies: { wrangler: '^4.151.1' } }
  const lockfile = { packages: { 'node_modules/next': { version: '15.5.28' }, 'node_modules/wrangler': { version: '4.151.1' } } }
  assert.deepEqual(lockfileDrift(manifest, lockfile, (name) => ({ next: '15.5.28', wrangler: '4.151.1' })[name]), [])
  assert.deepEqual(lockfileDrift(manifest, lockfile, (name) => ({ next: '15.5.28', wrangler: '4.160.1' })[name]), ['wrangler: installed 4.160.1, lockfile 4.151.1'])
  assert.deepEqual(lockfileDrift(manifest, lockfile, (name) => ({ wrangler: '4.151.1' })[name]), ['next: installed nothing, lockfile 15.5.28'])
})

test('files git ignores among the build inputs are named, except the ones the build writes', () => {
  const porcelain = ['!! app/worker/worker-configuration.d.ts', '!! app/public/secret.key', '!! app/src/notes/', '?? app/src/new.ts', ''].join('\n')
  assert.deepEqual(ignoredInputs(porcelain), ['app/public/secret.key', 'app/src/notes/'])
})

test('files git is told not to look at are named', () => {
  const listing = ['H app/a.ts', 'h app/b.ts', 'S app/c.ts', 's app/d.ts', 'M app/e.ts', ''].join('\n')
  assert.deepEqual(hiddenFromStatus(listing), ['app/b.ts', 'app/c.ts', 'app/d.ts'])
})

test('each file has wrangler run its gate before it builds a Worker from it', () => {
  assert.deepEqual(development.build, { command: GATE_COMMANDS.development })
  assert.deepEqual(production.build, { command: GATE_COMMANDS.production })
})

test('a development file without its gate, or with another command, is refused', () => {
  assert.match(refusal({ build: undefined }), /build command/)
  assert.match(refusal({ build: { command: 'echo ok' } }), /build command/)
  assert.match(refusal({ build: { command: GATE_COMMANDS.production } }), /build command/)
  assert.match(refusal({ build: { command: GATE_COMMANDS.development, cwd: '..' } }), /build command/)
})

test('the production Worker named anywhere, by its exact name, is refused: a migration that would take its rooms', () => {
  const migrations = [...development.migrations, { tag: 'v2', transferred_classes: [{ from: 'Room', from_script: production.name, to: 'Room' }] }]
  assert.match(refusal({ migrations }), /migrations\[1\]\.transferred_classes\[0\]\.from_script names the production Worker/)
  assert.match(refusal({ observability: { note: production.name.toUpperCase() } }), /names the production Worker/)
  assert.deepEqual(sharedWithProduction(development, production).filter((line) => /production Worker/.test(line)), [])
})

test('a development file built unlike production is named key by key', () => {
  assert.deepEqual(shapeDifferences(development, production), [])
  assert.deepEqual(shapeDifferences({ ...development, migrations: [{ tag: 'v1', new_sqlite_classes: ['Room', 'Another'] }] }, production), ['migrations'])
  assert.deepEqual(shapeDifferences({ ...development, compatibility_flags: [] }, production), ['compatibility_flags'])
})

/** What the gate sees on the disk: the commit checked out, the bundle's fingerprint, the .env values it carries. */
const disk = ({ commit = 'c', bundle = 'b', baked = [] } = {}) => ({ checkedOut: () => commit, bundle: () => bundle, baked: () => baked })

test('the gate lets types through whatever the bundle holds, and a local run when the bundle carries no .env values', () => {
  for (const environment of ['development', 'production']) {
    assert.deepEqual(gateFor(environment, { WRANGLER_COMMAND: 'types' }, disk({ baked: ['production'] })), { ok: true }, `${environment} types`)
    assert.deepEqual(gateFor(environment, { WRANGLER_COMMAND: 'dev' }, disk()), { ok: true }, `${environment} dev`)
  }
})

test('the gate runs no bundle that carries .env values, for any command but types, on a GitHub runner too', () => {
  const runs = [
    ['development', { WRANGLER_COMMAND: 'dev' }],
    ['production', { WRANGLER_COMMAND: 'dev' }],
    ['production', { WRANGLER_COMMAND: 'deploy', GITHUB_ACTIONS: 'true' }],
    ['development', { WRANGLER_COMMAND: 'deploy', UWU_CHECKED_COMMIT: 'c', UWU_CHECKED_BUNDLE: 'b' }],
  ]
  for (const [environment, env] of runs) {
    const verdict = gateFor(environment, env, disk({ baked: ['production'] }))
    assert.equal(verdict.ok, false, `${environment} ${JSON.stringify(env)}`)
    assert.match(verdict.message, /carries values from \.env files \(production\)/)
  }
})

test('the gate lets production be published from a GitHub runner only', () => {
  assert.deepEqual(gateFor('production', { WRANGLER_COMMAND: 'deploy', GITHUB_ACTIONS: 'true' }, disk()), { ok: true })
  for (const env of [{ WRANGLER_COMMAND: 'deploy' }, { WRANGLER_COMMAND: 'versions upload', CI: 'true' }, {}, { WRANGLER_COMMAND: 'deploy', UWU_CHECKED_COMMIT: 'c', UWU_CHECKED_BUNDLE: 'b' }]) {
    assert.equal(gateFor('production', env, disk()).ok, false, JSON.stringify(env))
  }
})

test('the gate lets the development Worker be published only with the commit and the bundle cf:deploy:dev checked, both still on the disk', () => {
  const checked = { WRANGLER_COMMAND: 'deploy', UWU_CHECKED_COMMIT: 'c', UWU_CHECKED_BUNDLE: 'b' }
  assert.deepEqual(gateFor('development', checked, disk()), { ok: true })
  assert.equal(gateFor('development', checked, disk({ commit: 'another' })).ok, false, 'another commit checked out')
  assert.equal(gateFor('development', checked, disk({ bundle: 'rebuilt' })).ok, false, 'another bundle on the disk')
  assert.equal(gateFor('development', checked, disk({ bundle: null })).ok, false, 'no bundle on the disk')
  for (const env of [{ WRANGLER_COMMAND: 'deploy' }, { WRANGLER_COMMAND: 'deploy', UWU_CHECKED_COMMIT: 'c' }, { WRANGLER_COMMAND: 'deploy', UWU_CHECKED_BUNDLE: 'b' }, { WRANGLER_COMMAND: 'deploy', GITHUB_ACTIONS: 'true' }, {}]) {
    assert.equal(gateFor('development', env, disk()).ok, false, JSON.stringify(env))
  }
  assert.equal(gateFor('staging', { ...checked, GITHUB_ACTIONS: 'true' }, disk()).ok, false)
})

test('a name the deploy did not give is never a match, even against nothing on the disk', () => {
  const nothing = { checkedOut: () => undefined, bundle: () => undefined, baked: () => [] }
  assert.equal(gateFor('development', { WRANGLER_COMMAND: 'deploy' }, nothing).ok, false)
  assert.equal(gateFor('development', { WRANGLER_COMMAND: 'deploy', UWU_CHECKED_COMMIT: 'c' }, { ...nothing, checkedOut: () => 'c' }).ok, false)
  assert.equal(gateFor('development', { WRANGLER_COMMAND: 'deploy', UWU_CHECKED_COMMIT: '', UWU_CHECKED_BUNDLE: '' }, { ...nothing, checkedOut: () => '', bundle: () => '' }).ok, false)
})

test('the .env values a bundle carries are read from the module OpenNext writes, and anything it cannot read counts', () => {
  const empty = 'export const production = {};\nexport const development = {};\nexport const test = {};\n'
  assert.deepEqual(bakedModes(empty), [])
  assert.deepEqual(bakedModes(empty.replace('production = {}', 'production = {"KEY":"value"}')), ['production'])
  assert.deepEqual(bakedModes(`${empty}export default {"KEY":"value"};\n`), ['a line it cannot read'])
  assert.deepEqual(bakedModes('export const production = {not json};\n'), ['production'])
  assert.deepEqual(bakedModes(''), [])
})

test('the installed tree is held to the lockfile: versions, strangers, and what is missing unless optional', () => {
  const lockfile = { packages: { '': {}, 'node_modules/a': { version: '1.0.0' }, 'node_modules/@s/b': { version: '2.0.0' }, 'node_modules/c': { version: '1.0.0', optional: true } } }
  const installed = { packages: { '': {}, 'node_modules/a': { version: '1.0.0' }, 'node_modules/@s/b': { version: '2.0.0' } } }
  assert.deepEqual(installedTreeDrift(lockfile, installed), [])
  assert.deepEqual(installedTreeDrift(lockfile, { packages: { ...installed.packages, 'node_modules/a': { version: '1.0.1' } } }), ['node_modules/a: installed 1.0.1, lockfile 1.0.0'])
  assert.deepEqual(installedTreeDrift(lockfile, { packages: { ...installed.packages, 'node_modules/x': { version: '9.9.9' } } }), ['node_modules/x: installed, and not in the lockfile'])
  assert.deepEqual(installedTreeDrift(lockfile, { packages: { '': {}, 'node_modules/a': { version: '1.0.0' } } }), ['node_modules/@s/b: in the lockfile, and not installed'])
  assert.equal(installedTreeDrift(lockfile, null).length, 1)
})

test('the UI check runs the Worker that ships', () => {
  assert.match(readFileSync(at('scripts/ui-check-worker.sh'), 'utf8'), new RegExp(`wrangler dev [^\\n]*--config ${CONFIG_FILES.production.replaceAll('.', '\\.')}`))
})

test('the repository holds these two Wrangler files and no other, so no third one becomes the default', () => {
  const tracked = spawnSync('git', ['ls-files'], { cwd: at('..'), encoding: 'utf8' }).stdout.split('\n')
  const wranglerFiles = tracked.filter((path) => /(^|\/)wrangler[^/]*\.(json|jsonc|toml)$/.test(path)).sort()
  assert.deepEqual(wranglerFiles, [`app/${CONFIG_FILES.development}`, `app/${CONFIG_FILES.production}`])
})
