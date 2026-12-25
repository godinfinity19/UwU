// Run with `npm run deploy:test` (app/). What install.sh lets run, in which order it swaps, and what is left when a
// release is not good: with a stand-in for Docker. With the real one, under traffic: rehearse.sh.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { archive, pack, server } from './stand-in-server.mjs'
import { read } from './stand-ins.mjs'

const ONE = 'a1'.repeat(20)
const TWO = 'b2'.repeat(20)
const THREE = 'c3'.repeat(20)

test('the first release is laid out, started and pointed at', (t) => {
  const at = server(t)
  const { status, said } = at.install(pack(at.work, ONE))
  assert.equal(status, 0, said)
  assert.match(said, new RegExp(`the app is ${ONE}`))
  assert.deepEqual(at.running(), ['c1'])
  assert.equal(read(at.home, 'release.env'), `UWU_RELEASE=${at.folderOf(ONE)}\n`)
  assert.match(at.install('--back').said, /there is no release before this one/)
})

test('the next one starts beside the one that runs, and stands at the door only once it answers as itself', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  assert.equal(at.install(pack(at.work, TWO)).status, 0)
  assert.deepEqual(at.journal(), ['up a1a1', 'door c1', 'up b2b2', 'door c2', 'stop c1'])
  assert.deepEqual(at.running(), ['c2'])
})

test('the door is a network without a way out, where it goes by the name the tunnel asks for and by its own', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  assert.deepEqual(at.containers().map(({ doors }) => doors), [[{ network: 'app_door', aliases: ['uwu-app', 'uwu-app-front'] }]])
  assert.deepEqual(at.networks(), { app_door: { internal: true } })

  at.set({ networks: { app_door: { internal: false } } })
  const { status, said } = at.install(pack(at.work, TWO))
  assert.equal(status, 1)
  assert.match(said, /app_door has a way out/)
  assert.deepEqual(at.running(), ['c1'])
})

test('one that cannot be put at the door is taken away, and one that cannot be stopped is named', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  const next = pack(at.work, TWO)
  at.set({ refuses: { 'network connect': 'the network is gone' } })
  const { status, said } = at.install(next)
  assert.equal(status, 1)
  assert.match(said, /the network is gone[\s\S]*could not be put at the door/)
  assert.deepEqual([at.running(), read(at.home, 'release.env')], [['c1'], `UWU_RELEASE=${at.folderOf(ONE)}\n`])

  at.set({ refuses: { stop: 'Docker is busy' } })
  const both = at.install(next)
  assert.equal(both.status, 1)
  assert.match(both.said, /Docker is busy[\s\S]*docker stop c1/)
  assert.deepEqual([at.running(), read(at.home, 'release.env')], [['c1', 'c3'], `UWU_RELEASE=${at.folderOf(TWO)}\n`])
})

test('the one that was swapped out is kept as it stopped, for its log, until the next swap', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  at.install(pack(at.work, TWO))
  assert.deepEqual(at.containers().map(({ id, running }) => [id, running]), [['c1', false], ['c2', true]])
  at.install('--again')
  assert.deepEqual(at.containers().map(({ id, running }) => [id, running]), [['c2', false], ['c3', true]])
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
    writeFileSync(join(at.home, 'refused.log'), 'one refused before', { mode: 0o644 })
    const { status, said } = at.install(pack(at.work, TWO))
    assert.equal(status, 1, JSON.stringify(behaviour))
    assert.match(said, why)
    assert.match(said, /its last words/)
    assert.equal(read(at.home, 'refused.log'), 'its last words\n', 'its container is gone, and its log is not')
    assert.equal(statSync(join(at.home, 'refused.log')).mode & 0o777, 0o600, 'a log is for whoever installs')
    assert.match(said, /runs on, untouched/)
    assert.deepEqual(at.running(), ['c1'])
    assert.deepEqual(at.journal().slice(2), ['up b2b2', 'rm c2'], 'it never stood at the door, and the other was never asked to stop')
    assert.equal(read(at.home, 'release.env'), `UWU_RELEASE=${at.folderOf(ONE)}\n`, 'the machine starts the good one after a restart')
  }
})

test('when Docker makes no container the one that runs stays', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  at.set({ refuses: { 'compose up': 'no such network' } })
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
  const { status, said } = at.install(archive(at.work, laid, TWO))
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
  at.seal('TOKEN_ENCRYPTION_KEY', 'another')
  assert.equal(at.install('--again').status, 0)
  assert.deepEqual(at.running(), ['c3'])
  assert.equal(read(at.names.UWU_OPENED_DIR, 'TOKEN_ENCRYPTION_KEY'), 'another')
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

test('nothing in the folder of the releases goes but a release', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  for (const kept of ['notes', `${ONE}-of-mine`]) mkdirSync(join(at.home, 'releases', kept))
  at.install(pack(at.work, TWO))
  at.install(pack(at.work, THREE))
  assert.deepEqual(readdirSync(join(at.home, 'releases')).map((name) => name.replace(/-[0-9a-f]{8}$/, '')).sort(), [`${ONE}-of-mine`, TWO, THREE, 'notes'].sort())
})

test('a machine that would start without the settings after a restart is told so', (t) => {
  const at = server(t)
  const unit = `uwu-app-settings@${at.home.slice(1).replaceAll('-', '\\x2d').replaceAll('/', '-')}.service`
  assert.match(at.install(pack(at.work, ONE)).said, /NOT READY FOR A RESTART/)
  assert.ok(at.install('--again').said.includes(`systemctl enable '${unit}'`), at.install('--again').said)
  at.set({ enabled: [unit] })
  assert.doesNotMatch(at.install('--again').said, /RESTART/)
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
