// Run with `npm run deploy:test` (app/). The development deploy's steps, in order, on a computer that is told what to answer.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { ANSWER_TRIES, Stopped, deployDevelopment } from './deploy-development.mjs'
import { CONFIG_FILES, readConfig } from './environments.mjs'

const at = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url))
const DEVELOPMENT = readConfig(at(CONFIG_FILES.development))
const PRODUCTION = readConfig(at(CONFIG_FILES.production))
const COMMIT = 'a'.repeat(40)
const ANOTHER_COMMIT = 'b'.repeat(40)
const ADDRESS = 'https://uwumat9-app-dev.example.workers.dev'
const LOCKFILE = { packages: { '': {}, 'node_modules/next': { version: '15.5.28' } } }

/** The next answer of a list: one per call, the last one for every call after. */
const nextOf = (answers) => (answers.length > 1 ? answers.shift() : answers[0])

/**
 * A computer where everything is as it should be, that writes down what the
 * deploy does; `change` breaks one thing.
 */
function computer(change = {}) {
  const state = {
    shell: { PATH: '/bin', NEXT_PUBLIC_SUPABASE_URL: 'https://elsewhere.supabase.co', WRANGLER_CI_OVERRIDE_NAME: PRODUCTION.name, CLOUDFLARE_API_TOKEN: 'sign-in' },
    statuses: [''],
    ignored: ['!! app/worker/worker-configuration.d.ts\n'],
    listing: 'H app/src/a.ts\n',
    heads: [COMMIT],
    files: { app: ['package.json', 'wrangler.jsonc', 'wrangler.production.jsonc'], repository: ['app', 'package.json'] },
    json: { 'package.json': { dependencies: { next: '15.5.28' } }, 'package-lock.json': LOCKFILE, 'node_modules/.package-lock.json': LOCKFILE },
    installed: { next: '15.5.28' },
    configs: { [CONFIG_FILES.development]: DEVELOPMENT, [CONFIG_FILES.production]: PRODUCTION },
    address: ADDRESS,
    health: { status: 'ok', commit: COMMIT, supabaseConfigured: false },
    robotsTag: 'noindex, nofollow',
    robots: 'User-Agent: *\nDisallow: /\n',
    bundle: 'the bundle just built',
    baked: [],
    // a copy: the answers are used up call by call, and a test may build two computers from one change
    ...structuredClone(change),
  }
  const done = []
  const io = {
    shell: state.shell,
    git(args) {
      done.push(`git ${args[0]}`)
      if (args[0] === 'rev-parse') return `${nextOf(state.heads)}\n`
      if (args[0] === 'ls-files') return state.listing
      return args.includes('--ignored') ? nextOf(state.ignored) : nextOf(state.statuses)
    },
    list: (where) => state.files[where],
    readJson: (path) => state.json[path] ?? null,
    installedVersion: (name) => state.installed[name],
    readConfig: (file) => state.configs[file],
    build(env) {
      done.push('build')
      state.built = env
    },
    bundleFingerprint: () => state.bundle,
    bakedModes: () => state.baked,
    deploy(env, workerName) {
      done.push('deploy')
      state.deployed = { env, workerName }
      return state.address
    },
    async fetch(url) {
      const { pathname } = new URL(url)
      done.push(`ask ${pathname}`)
      if (pathname === '/api/health') return Response.json(state.health)
      if (pathname === '/robots.txt') return new Response(state.robots)
      return new Response('', { headers: state.robotsTag ? { 'x-robots-tag': state.robotsTag } : {} })
    },
    pause: async () => {},
    say: () => {},
  }
  return { io, done, state }
}

/** The deploy on a computer with one thing changed: what it stopped on, and what it had done by then. */
async function stoppedOn(change) {
  const { io, done } = computer(change)
  const error = await deployDevelopment(io).then(() => null, (caught) => caught)
  assert.ok(error instanceof Stopped, `expected the deploy to stop, and it ${error ? `threw ${error}` : 'went through'}`)
  return { message: error.message, done }
}

test('a deploy checks, builds, checks again, deploys and asks, in that order', async () => {
  const { io, done } = computer()
  const result = await deployDevelopment(io)
  assert.deepEqual(result, { address: ADDRESS, commit: COMMIT, database: false })
  const order = done.filter((step) => ['build', 'deploy', 'git rev-parse'].includes(step) || step.startsWith('ask'))
  assert.deepEqual(order, ['git rev-parse', 'build', 'git rev-parse', 'deploy', 'ask /api/health', 'ask /', 'ask /robots.txt'])
})

test('the build gets the development database and the commit, and none of the shell\'s switches', async () => {
  const { io, state } = computer()
  await deployDevelopment(io)
  assert.equal(state.built.NEXT_PUBLIC_SUPABASE_URL, '')
  assert.equal(state.built.NEXT_PUBLIC_BUILD_SHA, COMMIT)
  assert.equal(state.built.WRANGLER_CI_OVERRIDE_NAME, undefined)
})

test('wrangler gets the commit the gate checks, the development name, the sign-in, and nothing that renames the Worker', async () => {
  const { io, state } = computer()
  await deployDevelopment(io)
  assert.equal(state.deployed.env.UWU_CHECKED_COMMIT, COMMIT)
  assert.equal(state.deployed.env.UWU_CHECKED_BUNDLE, 'the bundle just built')
  assert.equal(state.deployed.workerName, DEVELOPMENT.name)
  assert.equal(state.deployed.env.CLOUDFLARE_API_TOKEN, 'sign-in')
  assert.equal(state.deployed.env.WRANGLER_CI_OVERRIDE_NAME, undefined)
  assert.equal(state.deployed.env.NEXT_PUBLIC_SUPABASE_URL, undefined)
})

test('a change in no commit stops it before the build', async () => {
  const { message, done } = await stoppedOn({ statuses: ['?? app/src/new.ts'] })
  assert.match(message, /in no commit/)
  assert.ok(!done.includes('build'))
})

test('a file git ignores among the inputs stops it before the build', async () => {
  const { message, done } = await stoppedOn({ ignored: ['!! app/public/secret.key\n'] })
  assert.match(message, /git ignores/)
  assert.ok(!done.includes('build'))
})

test('a file git is told not to look at stops it before the build', async () => {
  const { message, done } = await stoppedOn({ listing: 'h app/src/a.ts\n' })
  assert.match(message, /not to look at/)
  assert.ok(!done.includes('build'))
})

test('an .env file in app/ or at the root stops it before the build', async () => {
  for (const files of [{ app: ['.env.local'], repository: [] }, { app: [], repository: ['.ENV'] }]) {
    const { message, done } = await stoppedOn({ files })
    assert.match(message, /OpenNext copies every \.env file/)
    assert.ok(!done.includes('build'))
  }
})

test('packages that are not the lockfile\'s stop it before the build, the app\'s own and every one installed', async () => {
  const another = { packages: { '': {}, 'node_modules/next': { version: '15.5.29' } } }
  for (const change of [{ installed: { next: '15.5.29' } }, { json: { ...computer().state.json, 'node_modules/.package-lock.json': another } }, { json: { ...computer().state.json, 'node_modules/.package-lock.json': null } }]) {
    const { message, done } = await stoppedOn(change)
    assert.match(message, /lockfile/)
    assert.ok(!done.includes('build'))
  }
})

test('a development file that shares anything with production stops it before the build', async () => {
  const { message, done } = await stoppedOn({ configs: { [CONFIG_FILES.development]: { ...DEVELOPMENT, name: PRODUCTION.name }, [CONFIG_FILES.production]: PRODUCTION } })
  assert.match(message, /not apart from production/)
  assert.ok(!done.includes('build'))
})

test('a development file built unlike production stops it before the build', async () => {
  const migrations = [{ tag: 'v1', new_sqlite_classes: ['Room', 'Another'] }]
  const { message, done } = await stoppedOn({ configs: { [CONFIG_FILES.development]: { ...DEVELOPMENT, migrations }, [CONFIG_FILES.production]: PRODUCTION } })
  assert.match(message, /not built like production \(migrations\)/)
  assert.ok(!done.includes('build'))
})

test('a build that leaves no bundle, or one that carries .env values, stops it before the deploy', async () => {
  for (const [change, reason] of [[{ bundle: null }, /no bundle/], [{ baked: ['production'] }, /carries values from \.env files \(production\)/]]) {
    const { message, done } = await stoppedOn(change)
    assert.match(message, reason)
    assert.ok(done.includes('build'))
    assert.ok(!done.includes('deploy'))
  }
})

test('a change during the build stops it before the deploy', async () => {
  for (const change of [{ statuses: ['', ' M app/src/a.ts'] }, { heads: [COMMIT, ANOTHER_COMMIT] }]) {
    const { message, done } = await stoppedOn(change)
    assert.match(message, /in no commit|changed during the build/)
    assert.ok(done.includes('build'))
    assert.ok(!done.includes('deploy'))
  }
})

test('a deploy wrangler names no address for stops before it asks', async () => {
  const { message, done } = await stoppedOn({ address: null })
  assert.match(message, /no workers\.dev address|did not report/)
  assert.ok(!done.some((step) => step.startsWith('ask')))
})

test('a version that never answers with the commit stops it, after asking as many times as it may', async () => {
  const { message, done } = await stoppedOn({ health: { status: 'ok', commit: ANOTHER_COMMIT, supabaseConfigured: false } })
  assert.match(message, /never answered with commit/)
  assert.equal(done.filter((step) => step === 'ask /api/health').length, ANSWER_TRIES)
})

test('a version built with no database that says it has one stops it', async () => {
  const { message } = await stoppedOn({ health: { status: 'ok', commit: COMMIT, supabaseConfigured: true } })
  assert.match(message, /supabaseConfigured/)
})

test('a version open to search engines stops it', async () => {
  assert.match((await stoppedOn({ robotsTag: null })).message, /X-Robots-Tag/)
  assert.match((await stoppedOn({ robots: 'User-Agent: *\nAllow: /\n' })).message, /robots\.txt/)
})
