/**
 * The two deployments of this app, production and the development environment
 * (ADR-101), and what keeps them apart.
 *
 * Both are Workers on one Cloudflare account, and the login that publishes the
 * development Worker can also write production. What separates them is the
 * development configuration itself, so it is checked here: before every
 * development deploy (`deploy-dev.mjs`) and on every push
 * (`environments.test.mjs`). Reads a file when asked and changes nothing.
 */
import { readFileSync } from 'node:fs'

import ts from 'typescript'

/** @typedef {Record<string, any>} WranglerConfig a Wrangler configuration file, as an object */

/** The three addresses that stay empty where one host serves both the site and the dashboard. */
const OWN_ADDRESSES = ['APP_URL', 'DASHBOARD_URL', 'COOKIE_DOMAIN']

/** Stores a Worker binds by an identifier: the same identifier in two configurations is the same data. */
const STORES = [
  { list: 'kv_namespaces', id: 'id' },
  { list: 'r2_buckets', id: 'bucket_name' },
  { list: 'd1_databases', id: 'database_id' },
]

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

/** @param {WranglerConfig} config */
const queueNames = (config) =>
  [...(config.queues?.producers ?? []), ...(config.queues?.consumers ?? [])].map((entry) => entry.queue)

/** The zones a configuration's routes are on, lower-cased: production's is `uwumat9.com`. @param {WranglerConfig} config */
const zonesOf = (config) =>
  [...new Set((config.routes ?? []).map((route) => String(route.zone_name ?? '').toLowerCase()).filter(Boolean))]

/**
 * Everything a development configuration shares with production although it
 * must not, one sentence each. Empty means a deploy with it cannot reach the
 * production Worker, its addresses, its queue, its rooms, its rate-limit
 * counters or its stores.
 * @param {WranglerConfig} development
 * @param {WranglerConfig} production
 * @returns {string[]}
 */
export function sharedWithProduction(development, production) {
  const found = []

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
  const zones = zonesOf(production)
  for (const [name, value] of Object.entries(vars)) {
    if (typeof value === 'string' && zones.some((zone) => value.toLowerCase().includes(zone))) {
      found.push(`${name} names production's zone (${value})`)
    }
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
      consumers: (config.queues?.consumers ?? []).map(({ queue: _queue, ...settings }) => settings),
    },
  }
}

/**
 * Of a directory's file names, the ones OpenNext copies into a bundle whatever
 * they hold (ISSUES `SEC-48`): every `.env` file but the example.
 * @param {readonly string[]} names
 * @returns {string[]}
 */
export function bakedFiles(names) {
  return names.filter((name) => /^\.env(\..+)?$/.test(name) && name !== '.env.example')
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
