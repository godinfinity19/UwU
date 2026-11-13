// Run with `npm run deploy:test` (app/). The bundle as the checks before a publish see it, on real folders.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { bundleBakedModes, bundleFingerprint } from './bundle.mjs'

/** A bundle folder with these files, given by path and content; removed when the test ends. */
function bundleOf(files, t) {
  const dir = mkdtempSync(join(tmpdir(), 'uwu-bundle-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, ...path.split('/').slice(0, -1)), { recursive: true })
    writeFileSync(join(dir, ...path.split('/')), content)
  }
  return dir
}

const EMPTY_ENV = 'export const production = {};\nexport const development = {};\nexport const test = {};\n'

test('the fingerprint is the same for the same files, and changes with any file\'s content, name or presence', (t) => {
  const files = { 'worker.js': 'export default {}', 'assets/a.css': 'a{}', 'cloudflare/next-env.mjs': EMPTY_ENV }
  const one = bundleOf(files, t)
  const fingerprint = bundleFingerprint(one)
  assert.match(fingerprint, /^[0-9a-f]{64}$/)
  assert.equal(bundleFingerprint(bundleOf(files, t)), fingerprint)

  writeFileSync(join(one, 'assets', 'a.css'), 'a{color:red}')
  assert.notEqual(bundleFingerprint(one), fingerprint)

  const renamed = bundleOf(files, t)
  renameSync(join(renamed, 'assets', 'a.css'), join(renamed, 'assets', 'b.css'))
  assert.notEqual(bundleFingerprint(renamed), fingerprint)

  const added = bundleOf({ ...files, 'extra.js': '' }, t)
  assert.notEqual(bundleFingerprint(added), fingerprint)
})

test('there is no fingerprint where there is no bundle', () => {
  assert.equal(bundleFingerprint(join(tmpdir(), 'uwu-no-such-bundle-folder')), null)
})

test('the .env values a bundle carries are read from its next-env module, and a bundle without one carries none', (t) => {
  assert.deepEqual(bundleBakedModes(bundleOf({ 'cloudflare/next-env.mjs': EMPTY_ENV }, t)), [])
  assert.deepEqual(bundleBakedModes(bundleOf({ 'cloudflare/next-env.mjs': EMPTY_ENV.replace('test = {}', 'test = {"A":"1"}') }, t)), ['test'])
  assert.deepEqual(bundleBakedModes(bundleOf({ 'worker.js': '' }, t)), [])
})
