// Run with `npm run deploy:test` (app/). The two deployments of this app, and what keeps them apart.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { bakedFiles, mayPublishProduction, readConfig, runtimeShape, sharedWithProduction } from './environments.mjs'

const at = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url))
const production = readConfig(at('wrangler.jsonc'))
const development = readConfig(at('wrangler.dev.jsonc'))

/** The development configuration with one thing changed: each guard is broken once. */
const withChange = (change) => sharedWithProduction({ ...development, ...change }, production)

test('the development configuration in the repository shares nothing with production', () => {
  assert.deepEqual(sharedWithProduction(development, production), [])
})

test('and it is the same Worker in everything that does not name a deployment', () => {
  assert.deepEqual(runtimeShape(development), runtimeShape(production))
})

test('a configuration is read with its comments, and a pattern that holds "/*" stays whole', () => {
  assert.equal(production.name, 'uwumat9-app')
  assert.equal(production.routes[0].pattern, 'uwumat9.com/*')
  assert.equal(development.name, 'uwumat9-app-dev')
})

test("production's name is refused", () => {
  assert.match(withChange({ name: production.name }).join('\n'), /name/)
})

test('a route of any kind is refused: the development Worker answers on workers.dev only', () => {
  assert.match(withChange({ routes: [{ pattern: 'dev.example.net/*', zone_name: 'example.net' }] }).join('\n'), /route/)
  assert.match(withChange({ route: 'dev.example.net/*' }).join('\n'), /route/)
})

test('a configuration that does not ask for workers.dev is refused', () => {
  assert.match(withChange({ workers_dev: false }).join('\n'), /workers_dev/)
  assert.match(withChange({ workers_dev: undefined }).join('\n'), /workers_dev/)
})

test("production's queue is refused, as a producer and as a consumer", () => {
  const queue = production.queues.producers[0].queue
  const asProducer = { producers: [{ binding: 'ENGINE_HEALTH', queue }], consumers: development.queues.consumers }
  const asConsumer = { producers: development.queues.producers, consumers: [{ queue }] }
  assert.match(withChange({ queues: asProducer }).join('\n'), /queue/)
  assert.match(withChange({ queues: asConsumer }).join('\n'), /queue/)
})

test("production's rate-limit counters are refused", () => {
  const shared = development.ratelimits.map((limit, index) => (index === 0 ? { ...limit, namespace_id: production.ratelimits[0].namespace_id } : limit))
  assert.match(withChange({ ratelimits: shared }).join('\n'), /rate-limit/)
})

test('rooms that belong to another Worker are refused', () => {
  const borrowed = { bindings: [{ name: 'LIVE_ROOM', class_name: 'Room', script_name: production.name }] }
  assert.match(withChange({ durable_objects: borrowed }).join('\n'), /LIVE_ROOM/)
})

test('a binding to the production Worker is refused', () => {
  assert.match(withChange({ services: [{ binding: 'PRODUCTION', service: production.name }] }).join('\n'), /PRODUCTION/)
})

test('an address of its own is refused: one host serves the environment, so the three stay empty', () => {
  for (const name of ['APP_URL', 'DASHBOARD_URL', 'COOKIE_DOMAIN']) {
    const found = withChange({ vars: { ...development.vars, [name]: 'https://example.net' } }).join('\n')
    assert.match(found, new RegExp(name), name)
  }
})

test("a value that names production's zone is refused, whatever it is called", () => {
  assert.match(withChange({ vars: { ...development.vars, SOMETHING_NEW: 'https://Dashboard.UwUMat9.com/x' } }).join('\n'), /SOMETHING_NEW/)
})

test('a store that production also uses is refused', () => {
  const store = { kv_namespaces: [{ binding: 'CACHE', id: 'abc' }], r2_buckets: [{ binding: 'FILES', bucket_name: 'files' }], d1_databases: [{ binding: 'DB', database_id: 'd1' }] }
  const found = sharedWithProduction({ ...development, ...store }, { ...production, ...store }).join('\n')
  assert.match(found, /CACHE/)
  assert.match(found, /FILES/)
  assert.match(found, /DB/)
  assert.deepEqual(sharedWithProduction({ ...development, ...store }, production), [])
})

test('the files OpenNext copies into a bundle are named, and nothing else is', () => {
  const names = ['.env', '.env.example', '.env.local', '.env.production', '.env.development.local', '.env.test', '.dev.vars', '.envrc', 'package.json']
  assert.deepEqual(bakedFiles(names), ['.env', '.env.local', '.env.production', '.env.development.local', '.env.test'])
})

test('only a GitHub runner publishes production', () => {
  assert.equal(mayPublishProduction({ GITHUB_ACTIONS: 'true' }), true)
  assert.equal(mayPublishProduction({}), false)
  assert.equal(mayPublishProduction({ GITHUB_ACTIONS: 'false' }), false)
  assert.equal(mayPublishProduction({ CI: 'true' }), false)
})
