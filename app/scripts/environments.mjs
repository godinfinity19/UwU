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

import ts from 'typescript'

/** @typedef {Record<string, any>} WranglerConfig a Wrangler configuration file, as an object */

/** The two configuration files, relative to app/. */
export const CONFIG_FILES = Object.freeze({ development: 'wrangler.jsonc', production: 'wrangler.production.jsonc' })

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
const SECRET_NAME = /^(?:SUPABASE_SERVICE_ROLE_KEY|TOKEN_ENCRYPTION_KEY(?:_PREVIOUS)?|PLATFORM_ADMIN_USER_IDS|CONTABO_\w+)$/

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
  '$schema', 'name', 'account_id', 'main', 'compatibility_date', 'compatibility_flags', 'assets',
  'workers_dev', 'preview_urls', 'route', 'routes', 'env', 'ratelimits', 'durable_objects', 'migrations',
  'triggers', 'queues', 'vars', 'services', 'observability', ...STORES.map((store) => store.list),
])

/**
 * Names in a shell that change what is built or where it goes, or that hold a
 * secret. A development deploy passes none of them on: the build and wrangler
 * get the configuration's values and nothing the shell happened to hold.
 */
const UNSAFE_ENVIRONMENT = [
  /^NEXT_/i, /^__NEXT/i, /^NEXTJS_/i, /^OPEN_NEXT/i, /^SKIP_NEXT_APP_BUILD$/i, /^NODE_ENV$/i,
  /^CLOUDFLARE_ENV$/i, /^CLOUDFLARE_ACCOUNT_ID$/i, /^WRANGLER_OUTPUT_FILE_/i,
  /^SUPABASE_/i, /^TOKEN_ENCRYPTION_KEY/i, /^PLATFORM_ADMIN_USER_IDS$/i, /^CONTABO_/i,
]

/** Files the build writes itself, which git ignores although they sit among its inputs. */
const GENERATED_INPUTS = new Set(['app/worker/worker-configuration.d.ts'])

/**
 * A Wrangler configuration file as an object. Parsed as JSON with comments, so
 * a route pattern such as `uwumat9.com/*` is not taken for the start of one.
 * @param {string} path
 * @returns {WranglerConfig}
 */
export function readConfig(path) {
  const { config, error } = ts.parseConfigFileTextToJson(path, readFileSync(path, 'utf8'))
  if (error) throw new Error(`${path}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`)
  return config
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
 * The development database a build is given: both public values, or neither.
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
 * The build's environment: the shell's, cleaned, with the development
 * database's public values (Next writes them into the bundle) and the commit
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
