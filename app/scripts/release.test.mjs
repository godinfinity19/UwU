// Run with `npm run deploy:test` (app/). A release of the app for our own server: what it holds, what it refuses, and
// that the server can check it with the tools it has.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'

import { layOutRelease, packRelease } from './release.mjs'

const COMMIT = 'c0'.repeat(20)
const SETTINGS = { APP_URL: 'https://site.example', SENTRY_DSN: 'https://a1b2@errors.example/7' }

/** What a build leaves behind, as far as a release looks at it. */
const BUILT = {
  '.next/standalone/server.js': 'started by hand only',
  '.next/standalone/node_modules/next/package.json': '{}',
  '.next/standalone/.next/server/app/api/clips/[run]/[name]/route.js': 'exports.GET = 1',
  '.next/standalone/.next/server/app/api/clips/[run]/[name]/route.js.map': '{"sources":[]}',
  '.next/static/chunks/a1.js': 'self.a = 1',
  '.next/static/chunks/a1.js.map': '{"sources":[]}',
  'public/brand/logo.png': 'a picture',
  'public/brand/kit.js.map': '{"sources":[]}',
}

const tidy = (t, folder) => (t.after(() => rmSync(folder, { recursive: true, force: true })), folder)

/** An app's folder with these files, and an empty one beside it to work in; both go when the test ends. */
function builtApp(t, files = BUILT) {
  const app = tidy(t, mkdtempSync(join(tmpdir(), 'uwu-built-')))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(app, dirname(path)), { recursive: true })
    writeFileSync(join(app, path), content)
  }
  return { app, folder: tidy(t, mkdtempSync(join(tmpdir(), 'uwu-out-'))) }
}

async function laidOut(t, { files, commit = COMMIT, settings = SETTINGS } = {}) {
  const { app, folder } = builtApp(t, files)
  const release = join(folder, 'release')
  await layOutRelease({ app, release, commit, settings })
  return release
}

const check = (cwd, list) => spawnSync('sha256sum', ['--check', '--strict', '--quiet', list], { cwd, encoding: 'utf8' })
const filesIn = (folder) => execFileSync('find', ['.', '-type', 'f'], { cwd: folder, encoding: 'utf8' }).trim().split('\n').sort()

test('a release is the standalone build with its static files, the public folder and the front, without the source maps', async (t) => {
  const release = await laidOut(t)
  assert.deepEqual(filesIn(release), [
    './.next/server/app/api/clips/[run]/[name]/route.js',
    './.next/static/chunks/a1.js',
    './COMMIT',
    './SHA256SUMS',
    './app.env',
    './ask-door.cjs',
    './front.cjs',
    './measure-summary.cjs',
    './node_modules/next/package.json',
    './public/brand/logo.png',
    './server.js',
  ])
  assert.equal(readFileSync(join(release, 'COMMIT'), 'utf8'), `${COMMIT}\n`)
  assert.match(readFileSync(join(release, 'front.cjs'), 'utf8'), /UWU_SETTINGS_DIR/)
})

test('it carries production’s plain settings, a line for each', async (t) => {
  const release = await laidOut(t)
  assert.equal(readFileSync(join(release, 'app.env'), 'utf8'), 'APP_URL=https://site.example\nSENTRY_DSN=https://a1b2@errors.example/7\n')
})

test('a setting that would be read as something else is refused by its name, never with its value', async (t) => {
  for (const value of ['two\nLINES=1', 'is ${HOME}', "it's", 'a #comment', 7]) {
    await assert.rejects(laidOut(t, { settings: { ODD: value } }), (error) => /\bODD\b/.test(error.message) && !error.message.includes(String(value)))
  }
})

test('its list names every file but itself, and a file that changed is found by it', async (t) => {
  const release = await laidOut(t)
  const listed = readFileSync(join(release, 'SHA256SUMS'), 'utf8').trim().split('\n').map((line) => `./${line.slice(66)}`)
  assert.deepEqual(listed, filesIn(release).filter((file) => file !== './SHA256SUMS'))
  assert.equal(check(release, 'SHA256SUMS').status, 0)
  writeFileSync(join(release, 'front.cjs'), 'something else')
  assert.match(check(release, 'SHA256SUMS').stdout, /^front\.cjs: FAILED$/m)
})

test('a build that holds .env files is refused: whatever is in them would travel', async (t) => {
  const files = { ...BUILT, '.next/standalone/.env.production': 'KEY=a-secret-value' }
  await assert.rejects(laidOut(t, { files }), (error) => /\.env\.production/.test(error.message) && !/a-secret-value/.test(error.message))
})

test('without a standalone build, or without the commit it was built from, there is no release', async (t) => {
  const { '.next/standalone/server.js': _server, ...withoutIt } = BUILT
  await assert.rejects(laidOut(t, { files: withoutIt }), /npm run cf:build/)
  for (const commit of ['', null, 'main', 'C0'.repeat(20)]) await assert.rejects(laidOut(t, { commit }), /commit/)
})

test('what an earlier run left in the folder is not in the next release', async (t) => {
  const { app, folder } = builtApp(t)
  const release = join(folder, 'release')
  const made = { app, release, commit: COMMIT, settings: SETTINGS }
  await layOutRelease(made)
  writeFileSync(join(release, 'left-behind.js'), '')
  await layOutRelease(made)
  assert.equal(existsSync(join(release, 'left-behind.js')), false)
})

test('the archive unpacks to the same files, all root’s and readable by any user, with its digest beside it', async (t) => {
  const release = await laidOut(t)
  const { archive, digest } = packRelease({ release, folder: dirname(release) })
  assert.equal(basename(archive), `uwu-app-${COMMIT}.tar.gz`)
  assert.equal(readFileSync(`${archive}.sha256`, 'utf8'), `${digest}  ${basename(archive)}\n`)
  assert.equal(check(dirname(archive), `${basename(archive)}.sha256`).status, 0)

  const unpacked = tidy(t, mkdtempSync(join(tmpdir(), 'uwu-unpacked-')))
  execFileSync('tar', ['-xzf', archive, '-C', unpacked])
  assert.deepEqual(filesIn(unpacked), filesIn(release))
  assert.equal(check(unpacked, 'SHA256SUMS').status, 0)

  const lines = execFileSync('tar', ['-tvzf', archive, '--numeric-owner'], { encoding: 'utf8' }).trim().split('\n')
  for (const line of lines) assert.match(line, /^(?:drwxr-xr-x|-rw-r--r--|-rwxr-xr-x) 0\/0 /)
})
