// Run with `npm run deploy:test` (app/). What install.sh lets run, in which order it swaps, and what is left when a
// release is not good: with a stand-in for Docker. With the real one, under traffic: rehearse.sh.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import { INFRA, read, run, standIns } from './stand-ins.mjs'

const ONE = 'a1'.repeat(20)
const TWO = 'b2'.repeat(20)
const THREE = 'c3'.repeat(20)
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** The scripts in a folder of their own, as they lie on the server, with a Docker that holds nothing yet. */
function server(t) {
  const { work, env } = standIns(t)
  const home = join(work, 'app')
  cpSync(INFRA, home, { recursive: true, filter: (file) => !/\/(?:releases|tests)$/.test(file) })
  writeFileSync(join(home, 'settings.env'), 'DATABASE_PHASE=own\n')
  writeFileSync(join(work, 'stack.env'), 'ANON_KEY=a\nSERVICE_ROLE_KEY=b\nREDIS_PASSWORD=c\n')
  const world = join(work, 'docker.json')
  const set = (change) => writeFileSync(world, JSON.stringify({ containers: [], releases: {}, made: 0, ...(existsSync(world) ? JSON.parse(read(world)) : {}), ...change }))
  set({})
  const own = { ...env, DOCKER_WORLD: world, UWU_OPENED_DIR: join(work, 'run/settings'), UWU_STACK_SECRETS: join(work, 'stack.env'), TOKEN_ENCRYPTION_KEY: 'made up' }
  const journal = () => (existsSync(`${world}.journal`) ? read(`${world}.journal`).trim().split('\n') : [])
  return {
    work, home, set, journal,
    install: (argument, more = {}) => run(join(home, 'install.sh'), [argument], { ...own, ...more }),
    running: () => JSON.parse(read(world)).containers.map((one) => one.id),
    releases: () => readdirSync(join(home, 'releases')).map((name) => name.slice(0, 2)).sort(),
    folderOf: (commit) => join(home, 'releases', readdirSync(join(home, 'releases')).find((name) => name.startsWith(commit))),
  }
}

/** A release as `npm run release:pack` leaves it, with these files in it. */
function pack(work, commit, files = {}) {
  const laid = join(work, `laid-${commit.slice(0, 2)}`)
  const all = { 'server.js': 'the app', 'app.env': 'APP_URL=https://site.example\n', COMMIT: `${commit}\n`, [`.next/static/chunks/${commit.slice(0, 4)}.js`]: commit, ...files }
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(dirname(join(laid, file)), { recursive: true })
    writeFileSync(join(laid, file), content)
  }
  writeFileSync(join(laid, 'SHA256SUMS'), Object.keys(all).map((file) => `${digest(join(laid, file))}  ${file}\n`).join(''))
  return seal(work, laid, commit)
}

function seal(work, laid, commit) {
  const name = `uwu-app-${commit}.tar.gz`
  spawnSync('tar', ['-czf', join(work, name), '-C', laid, '.'])
  writeFileSync(join(work, `${name}.sha256`), `${digest(join(work, name))}  ${name}\n`)
  return join(work, name)
}

test('the first release is laid out, started and pointed at', (t) => {
  const at = server(t)
  const { status, said } = at.install(pack(at.work, ONE))
  assert.equal(status, 0, said)
  assert.match(said, new RegExp(`the app is ${ONE}`))
  assert.deepEqual(at.running(), ['c1'])
  assert.equal(read(at.home, 'release.env'), `UWU_RELEASE=${at.folderOf(ONE)}\n`)
  assert.match(at.install('--back').said, /there is no release before this one/)
})

test('the next one starts beside the one that runs, which is stopped only once the new one answers', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  assert.equal(at.install(pack(at.work, TWO)).status, 0)
  assert.deepEqual(at.journal(), ['up a1a1', 'up b2b2', 'stop c1', 'rm c1'])
  assert.deepEqual(at.running(), ['c2'])
})

test('a release that is not sound is taken away and the one that runs is never asked to stop', (t) => {
  for (const [behaviour, why] of [
    [{ state: 'running unhealthy 0' }, /it is running unhealthy/],
    [{ state: 'restarting unhealthy 3' }, /it is restarting/],
    [{ state: 'running healthy 1' }, /it is running healthy 1/],
    [{ commit: THREE }, /it does not say "commit"/],
    [{ servedBy: 'worker' }, /it does not say "servedBy":"ovh"/],
    [{ databaseAnswers: false }, /it does not say "databaseAnswers":true/],
  ]) {
    const at = server(t)
    at.install(pack(at.work, ONE))
    at.set({ releases: { [TWO]: behaviour } })
    const { status, said } = at.install(pack(at.work, TWO))
    assert.equal(status, 1, JSON.stringify(behaviour))
    assert.match(said, why)
    assert.match(said, /its last words/)
    assert.match(said, /runs on, untouched/)
    assert.deepEqual(at.running(), ['c1'])
    assert.ok(!at.journal().includes('stop c1'))
    assert.equal(read(at.home, 'release.env'), `UWU_RELEASE=${at.folderOf(ONE)}\n`, 'the machine starts the good one after a restart')
  }
})

test('when Docker makes no container the one that runs stays', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  at.set({ refuses: true })
  const { status, said } = at.install(pack(at.work, TWO))
  assert.equal(status, 1)
  assert.match(said, /no such network[\s\S]*no container was made/)
  assert.deepEqual(at.running(), ['c1'])
})

test('an archive that is not what was packed is never laid out', (t) => {
  const at = server(t)
  const changed = pack(at.work, ONE)
  appendFileSync(changed, 'x')
  assert.match(at.install(changed).said, /is not what was packed/)

  // sealed again after a file of it was changed: its own list still tells
  const laid = join(at.work, 'laid-b2')
  pack(at.work, TWO)
  writeFileSync(join(laid, 'server.js'), 'another app')
  const { status, said } = at.install(seal(at.work, laid, TWO))
  assert.equal(status, 1)
  assert.match(said, /server\.js: FAILED[\s\S]*the release is not whole/)

  const nameless = pack(at.work, THREE, { COMMIT: '../../etc\n' })
  assert.match(at.install(nameless).said, /names no commit/)
  assert.deepEqual(at.running(), [])
  assert.deepEqual(at.releases().filter((name) => name !== '.u'), [])
})

test('`--back` goes to the release before, and once more comes forward again', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  at.install(pack(at.work, TWO))
  assert.match(at.install('--back').said, new RegExp(`the app is ${ONE}`))
  assert.match(at.install('--back').said, new RegExp(`the app is ${TWO}`))
})

test('a release that was changed where it lies is not started again', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  at.install(pack(at.work, TWO))
  writeFileSync(join(at.folderOf(ONE), 'server.js'), 'another app')
  const { status, said } = at.install('--back')
  assert.equal(status, 1)
  assert.match(said, /is not whole: it is not started/)
  assert.deepEqual(at.running(), ['c2'])
})

test('`--again` swaps the same release for new settings, and `--back` still means the one before', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  at.install(pack(at.work, TWO))
  assert.equal(at.install('--again', { TOKEN_ENCRYPTION_KEY: 'another' }).status, 0)
  assert.deepEqual(at.running(), ['c3'])
  assert.equal(read(at.work, 'run/settings/TOKEN_ENCRYPTION_KEY'), 'another')
  assert.match(at.install('--back').said, new RegExp(`the app is ${ONE}`))
})

test('this release and the one before are kept, with that one’s page files beside the new ones, and older ones go', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  at.install(pack(at.work, TWO))
  assert.equal(read(at.folderOf(TWO), '.next/static/chunks/a1a1.js'), ONE, 'a page opened before the swap finds its files')
  at.install(pack(at.work, THREE))
  assert.deepEqual(at.releases(), ['b2', 'c3'])
  assert.deepEqual(readdirSync(join(at.folderOf(THREE), '.next/static/chunks')).sort(), ['b2b2.js', 'c3c3.js'])
})

test('a second install waits for nobody: it is refused while the first one runs', (t) => {
  const at = server(t)
  const archive = pack(at.work, ONE)
  const held = spawn('flock', [join(at.home, '.lock'), 'sh', '-c', 'echo held; sleep 30'], { detached: true })
  t.after(() => process.kill(-held.pid))
  return once(held.stdout, 'data').then(() => {
    const { status, said } = at.install(archive)
    assert.equal(status, 1)
    assert.match(said, /another install is running/)
    assert.deepEqual(at.running(), [])
  })
})

test('two builds of one commit are two releases', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  const { status, said } = at.install(pack(at.work, ONE, { 'server.js': 'built again' }))
  assert.equal(status, 0, said)
  assert.equal(read(read(at.home, 'release.env').trim().split('=')[1], 'server.js'), 'built again')
})
