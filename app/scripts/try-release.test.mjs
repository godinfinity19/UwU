// Run with `npm run deploy:test` (app/). The trial of a release: what it lets through, and what it stops, each on a
// release whose Next is a stand-in with one thing wrong.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { bundle } from '../origin/bundle.ts'
import { standInRelease } from '../origin/stand-in-release.ts'

import { tryRelease } from './try-release.mjs'

const COMMIT = 'c0'.repeat(20)

/** An app that does all the trial asks of it, but for what a test changes. */
const SOUND = {
  health: { status: 200, body: JSON.stringify({ servedBy: 'ovh', commit: COMMIT }) },
  home: { status: 302, location: '/overview' },
  page: { status: 200, body: '<!doctype html><html><body>drawn</body></html>' },
  close: 'async () => {}',
}

/** Next's stand-in with these answers, as the text `standInRelease` writes under it. */
const nextThat = ({ health, home, page, close }) => `
  const answers = ${JSON.stringify({ '/api/health': health, '/': home, page })}
  exports.getRequestHandlers = async () => ({
    async requestHandler(req, res) {
      const { status, body, location } = answers[req.url] ?? (req.url.startsWith('/design-preview/') ? answers.page : { status: 404 })
      res.writeHead(status, location ? { location: location.replace('HOST', req.headers.host) } : {}).end(body)
    },
    server: { close: ${close} },
  })`

/** A release with the front in it, whose Next is this text. */
async function releaseOf(t, next) {
  const release = standInRelease(next)
  t.after(() => rmSync(release, { recursive: true, force: true }))
  await bundle(fileURLToPath(new URL('../origin/main.ts', import.meta.url)), join(release, 'front.cjs'))
  writeFileSync(join(release, 'COMMIT'), `${COMMIT}\n`)
  return release
}

const releaseThat = (t, changed) => releaseOf(t, nextThat({ ...SOUND, ...changed }))
const trialOf = async (t, changed = {}) => tryRelease({ release: await releaseThat(t, changed) })

test('a release that starts, answers through its door and ends when told is let through', async (t) => {
  await trialOf(t)
  await trialOf(t, { home: { status: 302, location: 'https://HOST/overview' } })
})

test('one that is another build than it says is stopped', async (t) => {
  await assert.rejects(trialOf(t, { health: { status: 200, body: JSON.stringify({ servedBy: 'ovh', commit: 'd1'.repeat(20) }) } }), /commit/)
})

test('one that takes itself for the Worker is stopped', async (t) => {
  await assert.rejects(trialOf(t, { health: { status: 200, body: JSON.stringify({ servedBy: 'worker', commit: COMMIT }) } }), /servedBy/)
})

test('one that sends a visitor to its own address is stopped', async (t) => {
  await assert.rejects(trialOf(t, { home: { status: 302, location: 'https://localhost:3000/overview' } }), /localhost:3000/)
})

test('one that cannot draw a page is stopped', async (t) => {
  await assert.rejects(trialOf(t, { page: { status: 500, body: 'Internal Server Error' } }), /500/)
  await assert.rejects(trialOf(t, { page: { status: 200, body: '<!doctype html><html><body>cut' } }), /whole/)
})

test('one that does not end when it is told to is stopped, and nothing of it is left running', async (t) => {
  const release = await releaseThat(t, { close: '() => new Promise(() => setInterval(() => {}, 1000))' })
  await assert.rejects(tryRelease({ release, stopWithinMs: 1_000 }), /did not end/)
  // asked by its folder, which stands in the command it was started with; `pgrep` ends with 1 when it finds none
  assert.equal(spawnSync('pgrep', ['-f', release]).status, 1)
})

test('one that does not start is stopped with its own last words', async (t) => {
  const release = await releaseOf(t, 'exports.getRequestHandlers = async () => { throw new Error("no such page folder") }')
  await assert.rejects(tryRelease({ release }), /no such page folder/)
})
