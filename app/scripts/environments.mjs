/**
 * The two deployments of this app, production and the development environment
 * (ADR-101), and what keeps them apart.
 *
 * Both are Workers on one Cloudflare account, and the login that publishes the
 * development Worker can also write production. What separates them is the
 * development configuration and the commands that use it, so both are checked
 * here: before every development deploy (`deploy-dev.mjs`) and on every push
 * (`environments.test.mjs`). Nothing here writes anything; `readConfig` reads
 * a file.
 *
 * WHICH FILE IS WHICH. `wrangler.jsonc` is the development Worker, because it
 * is the file every Wrangler and OpenNext command in app/ reads when it is not
 * told otherwise: a command typed in a hurry (`wrangler deploy`, `wrangler
 * secret put`) acts on development. Production is `wrangler.production.jsonc`,
 * and each command that means production names it.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

/** TypeScript is loaded when a file is read, not before: the gate wrangler runs on every build reads none. */
const require = createRequire(import.meta.url)

/** @typedef {Record<string, any>} WranglerConfig a Wrangler configuration file, as an object */

/** The two configuration files, relative to app/. */
export const CONFIG_FILES = Object.freeze({ development: 'wrangler.jsonc', production: 'wrangler.production.jsonc' })

/**
 * What each file has wrangler run before it builds a Worker from it
 * (`build.command`, with the wrangler command in `WRANGLER_COMMAND`): the gate
 * of `wrangler-gate.mjs`. It stops a publish that did not come the right way,
 * however it was typed. Wrangler runs it in its own working directory, so a
 * command for these files is run from app/.
 */
export const GATE_COMMANDS = Object.freeze({
  development: 'node scripts/wrangler-gate.mjs development',
  production: 'node scripts/wrangler-gate.mjs production',
})

/**
 * Production's Supabase project, by its public reference (`docs/OWNER_TASKS.md`
 * د-٧). A development Worker pointed at it would run unmerged code on
 * customers' data, and its health check would call their engines with their
 * keys, so no value of the development configuration may name it.
 */
export const PRODUCTION_DATABASE = 'tzdrfyzlnicpwawgdtxv'

/** The three addresses that stay empty where one host serves the site and the dashboard. */
const OWN_ADDRESSES = ['APP_URL', 'DASHBOARD_URL', 'COOKIE_DOMAIN']

/** Names whose values are secrets: a Worker secret of each Worker, never a line of a committed file. */
const SECRET_NAME = /^(?:SUPABASE_SERVICE_ROLE_KEY|OWN_DATABASE|DATABASE_PHASE|API_HOME|TOKEN_ENCRYPTION_KEY(?:_PREVIOUS)?|PLATFORM_ADMIN_USER_IDS|CONTABO_\w+)$/

/** Stores a Worker binds by an identifier: the same identifier in two configurations is the same data. */
const STORES = [
  { list: 'kv_namespaces', id: 'id' },
  { list: 'r2_buckets', id: 'bucket_name' },
  { list: 'd1_databases', id: 'database_id' },
]

/**
 * Every key a development configuration may hold. Each one has a rule below,
 * or cannot reach another Worker's data. Any other key (a tail consumer, a
 * Workflow, a Hyperdrive, a dispatch namespace, `unsafe`) could, so it is
 * refused until it is given a rule here.
 */
const KEYS_WITH_A_RULE = new Set([
  '$schema', 'name', 'account_id', 'main', 'compatibility_date', 'compatibility_flags', 'assets', 'build',
  'workers_dev', 'preview_urls', 'route', 'routes', 'env', 'ratelimits', 'durable_objects', 'migrations',
  'triggers', 'queues', 'vars', 'services', 'observability', 'ai', ...STORES.map((store) => store.list),
])

/**
 * Names in a shell that change what is built or where it goes, or that hold a
 * secret. A development deploy passes none of them on: the build and wrangler
 * get the configuration's values and nothing the shell happened to hold.
 */
const UNSAFE_ENVIRONMENT = [
  // what is built: Next and OpenNext switches, the build's targets, code loaded into node
  /^NEXT_/i, /^__NEXT/i, /^NEXTJS_/i, /^OPEN_NEXT/i, /^SKIP_NEXT_APP_BUILD$/i, /^NODE_ENV$/i, /^NODE_OPTIONS$/i, /^BROWSERSLIST/i,
  // where it goes: every wrangler switch (WRANGLER_CI_OVERRIDE_NAME renames the Worker a deploy writes) and every
  // Cloudflare one but the three that sign in
  /^WRANGLER_/i, /^CLOUDFLARE_(?!API_TOKEN$|API_KEY$|EMAIL$)/i,
  // this deploy's own marks, which only the deploy itself sets
  /^UWU_/i,
  // secrets
  /^SUPABASE_/i, /^TOKEN_ENCRYPTION_KEY/i, /^PLATFORM_ADMIN_USER_IDS$/i, /^CONTABO_/i,
]

/** Files the build writes itself, which git ignores although they sit among its inputs. */
const GENERATED_INPUTS = new Set(['app/worker/worker-configuration.d.ts'])

/**
 * A Wrangler configuration's text as an object. Parsed as JSON with comments, so
 * a route pattern such as `uwumat9.com/*` is not taken for the start of one.
 * @param {string} path where the text came from, for the message of a failure
 * @param {string} text
 * @returns {WranglerConfig}
 */
export function parseConfigText(path, text) {
  const ts = require('typescript')
  const { config, error } = ts.parseConfigFileTextToJson(path, text)
  if (error) throw new Error(`${path}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`)
  return config
}

/**
 * A Wrangler configuration file as an object.
 * @param {string} path
 * @returns {WranglerConfig}
 */
export function readConfig(path) {
  return parseConfigText(path, readFileSync(path, 'utf8'))
}

/** Every queue a configuration names: as a producer, as a consumer, and as a consumer's dead-letter queue. @param {WranglerConfig} config */
const queueNames = (config) =>
  [
    ...(config.queues?.producers ?? []).map((producer) => producer.queue),
    ...(config.queues?.consumers ?? []).flatMap((consumer) => [consumer.queue, consumer.dead_letter_queue]),
  ].filter(Boolean)

/**
 * The names production answers on, lower-cased: the zones of its routes and
 * the hosts in their patterns (a custom domain carries no zone), and its
 * database.
 * @param {WranglerConfig} production
 */
function productionNames(production) {
  const routes = [production.route, ...(production.routes ?? [])].filter(Boolean)
  const names = routes.flatMap((route) => {
    const pattern = typeof route === 'string' ? route : String(route.pattern ?? '')
    const host = pattern.split('/')[0].replace(/^\*\.?/, '')
    return typeof route === 'string' ? [host] : [route.zone_name, host]
  })
  return [...new Set([...names, PRODUCTION_DATABASE].filter(Boolean).map((name) => String(name).toLowerCase()))]
}

/** Every string a configuration holds, with where it is. @param {unknown} value @param {string} path @returns {Generator<[string, string]>} */
function* stringsIn(value, path = '') {
  if (typeof value === 'string') yield [path, value]
  else if (Array.isArray(value)) for (const [index, item] of value.entries()) yield* stringsIn(item, `${path}[${index}]`)
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) yield* stringsIn(item, path ? `${path}.${key}` : key)
  }
}

/**
 * Everything a development configuration shares with production although it
 * must not, one sentence each. Empty means a deploy with it cannot reach the
 * production Worker, its addresses, its queue, its rooms, its rate-limit
 * counters, its stores or its database.
 * @param {WranglerConfig} development
 * @param {WranglerConfig} production
 * @returns {string[]}
 */
export function sharedWithProduction(development, production) {
  const found = []

  for (const key of Object.keys(development)) {
    if (!KEYS_WITH_A_RULE.has(key)) found.push(`it uses "${key}", which has no rule in scripts/environments.mjs: give it one first`)
  }
  if (development.env !== undefined) found.push('it holds an env block: a second configuration, chosen by a variable of the shell')
  if (development.build?.command !== GATE_COMMANDS.development || development.build?.cwd !== undefined) {
    found.push(`its build command is not the development gate (${GATE_COMMANDS.development}), so a deploy typed by hand would not be stopped`)
  }

  if (development.name === production.name) found.push(`its name is production's (${production.name})`)
  if (development.route !== undefined || (development.routes ?? []).length > 0) {
    found.push('it has a route: the development Worker answers on workers.dev only')
  }
  if (development.workers_dev !== true) found.push('workers_dev is not true, so it would have no address of its own')

  const productionQueues = new Set(queueNames(production))
  for (const queue of new Set(queueNames(development))) {
    if (productionQueues.has(queue)) found.push(`it uses production's queue (${queue})`)
  }

  const productionCounters = new Set((production.ratelimits ?? []).map((limit) => limit.namespace_id))
  for (const limit of development.ratelimits ?? []) {
    if (productionCounters.has(limit.namespace_id)) {
      found.push(`${limit.name} counts in production's rate-limit namespace (${limit.namespace_id})`)
    }
  }

  for (const binding of development.durable_objects?.bindings ?? []) {
    if (binding.script_name) found.push(`${binding.name}: its rooms belong to another Worker (${binding.script_name})`)
  }
  for (const service of development.services ?? []) {
    if (service.service === production.name) found.push(`${service.binding} is bound to the production Worker`)
  }

  const vars = development.vars ?? {}
  for (const name of OWN_ADDRESSES) {
    if (vars[name]) found.push(`${name} is set: one host serves this environment, so it stays empty`)
  }
  for (const name of Object.keys(vars)) {
    if (SECRET_NAME.test(name)) found.push(`${name} is a secret: it is a Worker secret, never a line of a file`)
  }

  const names = productionNames(production)
  for (const [path, text] of stringsIn(development)) {
    const named = names.find((name) => text.toLowerCase().includes(name))
    if (named) found.push(`${path} names production (${named})`)
    // the Worker by its exact name: a migration's `from_script`, a binding's `script_name` or `service`, anywhere
    if (path !== 'name' && text.toLowerCase() === String(production.name).toLowerCase()) found.push(`${path} names the production Worker`)
  }

  for (const { list, id } of STORES) {
    const inProduction = new Set((production[list] ?? []).map((entry) => entry[id]))
    for (const entry of development[list] ?? []) {
      if (inProduction.has(entry[id])) found.push(`${entry.binding} is production's ${list} entry (${entry[id]})`)
    }
  }

  return found
}

/**
 * A configuration with everything that names a deployment taken out. What is
 * left decides how the code runs, and must be the same in both: work tried on
 * a Worker that is built differently has not been tried.
 * @param {WranglerConfig} config
 */
export function runtimeShape(config) {
  return {
    main: config.main,
    compatibility_date: config.compatibility_date,
    compatibility_flags: config.compatibility_flags,
    assets: config.assets,
    durable_objects: config.durable_objects,
    migrations: config.migrations,
    ratelimits: (config.ratelimits ?? []).map(({ name, simple }) => ({ name, simple })),
    // the account's models, never another Worker's data (ADR-173)
    ai: config.ai,
    queues: {
      producers: (config.queues?.producers ?? []).map(({ binding }) => binding),
      consumers: (config.queues?.consumers ?? []).map(({ queue: _queue, dead_letter_queue: _deadLetters, ...settings }) => settings),
    },
  }
}

/**
 * Of a directory's file names, the ones OpenNext copies into a bundle whatever
 * they hold (ISSUES `SEC-48`): every `.env` file but the example, in any case,
 * because Windows finds `.ENV.local` when OpenNext asks for `.env.local`.
 * @param {readonly string[]} names
 * @returns {string[]}
 */
export function bakedFiles(names) {
  return names.filter((name) => /^\.env(\..+)?$/i.test(name) && name.toLowerCase() !== '.env.example')
}

/**
 * Whether this process may publish production: only a GitHub runner does
 * (ADR-059, ADR-095). A slip on a computer whose login reaches the account is
 * what this stops; it is not a lock against someone who means to.
 * @param {Record<string, string | undefined>} env
 */
export function mayPublishProduction(env) {
  return env.GITHUB_ACTIONS === 'true'
}

/**
 * A shell's environment without the names that change what is built or where
 * it goes, and without secrets.
 * @param {Record<string, string | undefined>} env
 * @returns {Record<string, string | undefined>}
 */
export function cleanEnvironment(env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !UNSAFE_ENVIRONMENT.some((rule) => rule.test(name))))
}

/**
 * A database's public values for a development build, as the development file
 * names them: both, or neither. The development environment has no database
 * (ADR-102): its file leaves both empty, so this answers null and the build
 * gets none.
 * @param {WranglerConfig} development
 * @returns {{ url: string, key: string } | null}
 */
export function databaseOf(development) {
  const url = String(development.vars?.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
  const key = String(development.vars?.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim()
  if (Boolean(url) !== Boolean(key)) {
    throw new Error('names one of NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY without the other')
  }
  return url ? { url, key } : null
}

/**
 * The build's environment: the shell's, cleaned, with the database's public
 * values `databaseOf` read (Next writes them into the bundle; empty, as the
 * development environment has no database, ADR-102) and the commit
 * (`/api/health` reports it).
 * @param {Record<string, string | undefined>} env
 * @param {{ url: string, key: string } | null} database
 * @param {string} commit
 */
export function buildEnvironment(env, database, commit) {
  return {
    ...cleanEnvironment(env),
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: database?.url ?? '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: database?.key ?? '',
    NEXT_PUBLIC_BUILD_SHA: commit,
    // build-time only: satisfies the 32-byte check while pages are generated; the Worker's key is its own secret
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  }
}

/**
 * The workers.dev address a deploy of `workerName` published, from wrangler's
 * output file (one JSON object a line, `WRANGLER_OUTPUT_FILE_PATH`). Null when
 * the file names none.
 * @param {string} outputFile
 * @param {string} workerName
 * @returns {string | null}
 */
export function deployedAddress(outputFile, workerName) {
  for (const line of outputFile.split('\n').filter(Boolean).reverse()) {
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    if (entry?.type !== 'deploy' || entry.worker_name !== workerName) continue
    const address = (entry.targets ?? []).find((target) => /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.workers\.dev$/.test(target))
    if (address) return address
  }
  return null
}

/**
 * Packages the app names whose installed version is not the lockfile's: what
 * would be built is then not what the repository pins.
 * @param {{ dependencies?: Record<string, string>, devDependencies?: Record<string, string> }} manifest
 * @param {{ packages?: Record<string, { version?: string }> }} lockfile
 * @param {(name: string) => string | undefined} installedVersion
 * @returns {string[]}
 */
export function lockfileDrift(manifest, lockfile, installedVersion) {
  return Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).flatMap((name) => {
    const pinned = lockfile.packages?.[`node_modules/${name}`]?.version
    const installed = installedVersion(name)
    return pinned === installed ? [] : [`${name}: installed ${installed ?? 'nothing'}, lockfile ${pinned ?? 'nothing'}`]
  })
}

/**
 * Of `git status --porcelain --ignored` over the build's inputs, the files git
 * ignores that the build would still read, except the ones it writes itself.
 * @param {string} porcelain
 * @returns {string[]}
 */
export function ignoredInputs(porcelain) {
  return porcelain
    .split('\n')
    .filter((line) => line.startsWith('!! '))
    .map((line) => line.slice(3).trim())
    .filter((path) => !GENERATED_INPUTS.has(path))
}

/**
 * Of `git ls-files -v`, the files git is told not to look at (assume-unchanged
 * is a lower-case tag, skip-worktree an `S`): a clean status says nothing
 * about them.
 * @param {string} listing
 * @returns {string[]}
 */
export function hiddenFromStatus(listing) {
  return listing
    .split('\n')
    .filter((line) => /^(?:[a-z]|S) /.test(line))
    .map((line) => line.slice(2))
}

/**
 * Where the development Worker is not built like production's, one key each
 * (`runtimeShape`). A migration that differs is how a deploy could take
 * production's Durable Objects (`transferred_classes`), so the deploy stops on
 * any difference, not only CI.
 * @param {WranglerConfig} development
 * @param {WranglerConfig} production
 * @returns {string[]}
 */
export function shapeDifferences(development, production) {
  const mine = runtimeShape(development)
  const theirs = runtimeShape(production)
  return Object.keys(theirs).filter((key) => JSON.stringify(mine[key]) !== JSON.stringify(theirs[key]))
}

/**
 * Of the module OpenNext writes with the values of the `.env` files it found
 * (`.open-next/cloudflare/next-env.mjs`, one `export const <mode> = {…};` line
 * a mode), the modes that carry any value. Read as text, never run. Fails
 * closed: a line that is not an object it can read counts as carrying values.
 * @param {string} text
 * @returns {string[]}
 */
export function bakedModes(text) {
  const modes = []
  for (const line of text.split('\n').map((each) => each.trim()).filter(Boolean)) {
    const match = /^export const (\w+) = (\{.*\});$/.exec(line)
    if (!match) {
      modes.push('a line it cannot read')
      continue
    }
    let values
    try {
      values = JSON.parse(match[2])
    } catch {
      values = null
    }
    if (!values || Object.keys(values).length > 0) modes.push(match[1])
  }
  return modes
}

/**
 * Whether wrangler may go on building a Worker from one environment's file
 * (`build.command`, `wrangler-gate.mjs`). Wrangler runs it for four commands
 * (read in wrangler 4.151.1: every call of `getEntry`, which runs the custom
 * build): `types` writes types and goes through; `dev`, local or remote, runs
 * the bundle; `deploy` and `versions upload` publish it.
 *
 * A bundle that carries values from `.env` files runs nowhere (ISSUES
 * `SEC-48`): `wrangler dev --remote` would upload it too. Production is
 * published from a GitHub runner only (ADR-059); the development Worker only
 * by `cf:deploy:dev`, which names the commit it checked and the bundle it
 * built, and only while both are still the ones on the disk. Anything else,
 * `wrangler deploy` typed by hand included, stops before a byte is uploaded.
 * @param {string} environment `development` or `production`
 * @param {Record<string, string | undefined>} env wrangler's environment, with `WRANGLER_COMMAND`
 * @param {{ checkedOut: () => string, bundle: () => string | null, baked: () => string[] }} look what is on the disk
 * @returns {{ ok: true } | { ok: false, message: string }}
 */
export function gateFor(environment, env, look) {
  const command = env.WRANGLER_COMMAND ?? ''
  if (command === 'types') return { ok: true }
  const baked = look.baked()
  if (baked.length > 0) {
    return { ok: false, message: `The bundle in .open-next carries values from .env files (${baked.join(', ')}), production's keys perhaps (ISSUES SEC-48). A bundle like that runs nowhere: build it again from a checkout with no .env files.` }
  }
  if (command === 'dev') return { ok: true }
  if (environment === 'production') {
    return mayPublishProduction(env)
      ? { ok: true }
      : { ok: false, message: 'Production is published by the Deploy workflow on GitHub, from main, at the owner\'s word. Not from here.' }
  }
  if (environment === 'development') {
    const checked = Boolean(env.UWU_CHECKED_COMMIT) && env.UWU_CHECKED_COMMIT === look.checkedOut()
    const built = Boolean(env.UWU_CHECKED_BUNDLE) && env.UWU_CHECKED_BUNDLE === look.bundle()
    return checked && built
      ? { ok: true }
      : { ok: false, message: 'The development Worker is published by `npm run cf:deploy:dev` only: it checks the commit, builds it and deploys that build. A wrangler or OpenNext deploy by hand would ship whatever bundle is on the disk.' }
  }
  return { ok: false, message: `There is no environment called "${environment}".` }
}

/**
 * The installed tree against the lockfile, from npm's own record of what it
 * installed (`node_modules/.package-lock.json`): a package at another version,
 * one the lockfile does not name, or one it needs that is missing. An optional
 * package (a binary for another system) may be missing.
 * @param {{ packages?: Record<string, { version?: string, optional?: boolean }> }} lockfile
 * @param {{ packages?: Record<string, { version?: string }> } | null} installed
 * @returns {string[]}
 */
export function installedTreeDrift(lockfile, installed) {
  if (!installed?.packages) return ['node_modules/.package-lock.json is missing, so what is installed cannot be told']
  const pinned = lockfile.packages ?? {}
  const found = []
  for (const [path, entry] of Object.entries(installed.packages)) {
    if (!path) continue
    if (!pinned[path]) found.push(`${path}: installed, and not in the lockfile`)
    else if (pinned[path].version !== entry.version) found.push(`${path}: installed ${entry.version}, lockfile ${pinned[path].version}`)
  }
  for (const [path, entry] of Object.entries(pinned)) {
    if (path && !entry.optional && !(path in installed.packages)) found.push(`${path}: in the lockfile, and not installed`)
  }
  return found
}
