// Run with `npm run deploy:test` (app/). Two installs of the app on one server: what each goes by is written beside its
// own scripts, so no run of one ever finds the other's containers, networks or folders.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { pack, server } from './stand-in-server.mjs'
import { INFRA, read } from './stand-ins.mjs'

const ONE = 'a1'.repeat(20)
const TWO = 'b2'.repeat(20)
/** What every install goes by; the last one may be empty. */
const NAMED = ['UWU_PROJECT', 'UWU_DATA_NETWORK', 'UWU_DOOR_NETWORK', 'UWU_OUT_NETWORK', 'UWU_SEALED_DIR', 'UWU_OPENED_DIR', 'UWU_STACK_SECRETS', 'UWU_CGROUP_PARENT']
/** Those compose.yaml asks for, which have to be handed on to it. */
const COMPOSED = NAMED.filter((name) => read(INFRA, 'compose.yaml').includes(`{${name}`))

test('each goes forward, once more and back by itself, whatever names are in the shell of whoever types', (t) => {
  const first = server(t)
  const second = first.beside('trial')
  const archives = [pack(first.work, ONE), pack(first.work, TWO)]
  for (const one of [first, second]) for (const archive of archives) assert.equal(one.install(archive).status, 0)

  for (const [one, other] of [[first, second], [second, first]]) {
    const untouched = other.stands()
    for (const way of ['--again', '--back', '--back']) {
      const { status, said } = one.install(way, other.names)
      assert.equal(status, 0, said)
      assert.equal(one.running().length, 1)
      assert.deepEqual(other.stands(), untouched, `${one.names.UWU_PROJECT} ${way}`)
    }
    const { names } = one.containers().at(-1)
    for (const name of COMPOSED) assert.equal(names[name], one.names[name], name)
  }
})

/** What the scripts go by in a folder that holds this names.env, or none. */
function goesBy(t, names, shell = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'uwu-names-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(INFRA, 'lib.sh'), join(folder, 'lib.sh'))
  if (names !== undefined) writeFileSync(join(folder, 'names.env'), names)
  const say = `. "$1/lib.sh"; for name in ${NAMED.join(' ')}; do echo "\${!name}"; done`
  const { status, stdout, stderr } = spawnSync('bash', ['-euo', 'pipefail', '-c', say, '-', folder], { env: { PATH: process.env.PATH, ...shell }, encoding: 'utf8' })
  return { status, said: stderr, names: stdout.split('\n').slice(0, NAMED.length) }
}

const FIRST = ['uwu-app', 'uwu_data', 'uwu_app_door', 'uwu_app_out', '/etc/uwu-secrets', '/run/uwu-app/settings', '/opt/uwu/data/secrets.env', '']
const EXAMPLE = read(INFRA, 'names.env.example')

test('an install without a names.env is the first one', (t) => {
  assert.deepEqual(goesBy(t).names, FIRST)
  assert.deepEqual(goesBy(t, undefined, Object.fromEntries(NAMED.map((name) => [name, 'typed']))).names, FIRST)
})

test('the example is another install in every name', (t) => {
  const { status, said, names } = goesBy(t, EXAMPLE)
  assert.equal(status, 0, said)
  names.forEach((name, at) => assert.ok(name !== '' && name !== FIRST[at], NAMED[at]))
})

test('a names.env that leaves a name out or holds anything else is refused: the first install’s would be taken', (t) => {
  for (const [spoil, why] of [
    [(text) => text.replace(/^UWU_DATA_NETWORK=.*\n/m, ''), /leaves out UWU_DATA_NETWORK/],
    [(text) => text.replace(/^UWU_CGROUP_PARENT=.*\n/m, ''), /leaves out UWU_CGROUP_PARENT/],
    [(text) => text.replace(/^(UWU_PROJECT=).*$/m, '$1'), /leaves out UWU_PROJECT/],
    [(text) => text.replace('UWU_OUT_NETWORK', 'UWU_OUT_NETWROK'), /UWU_OUT_NETWROK/],
    [(text) => text.replace(/^(UWU_OUT_NETWORK=).*$/m, '$1$(id)'), /\$\(id\)/],
    [(text) => `${text}touch here\n`, /touch here/],
  ]) {
    const { status, said } = goesBy(t, spoil(EXAMPLE))
    assert.equal(status, 1, String(why))
    assert.match(said, why)
  }
  assert.equal(goesBy(t, EXAMPLE.replace(/^(UWU_CGROUP_PARENT=).*$/m, '$1')).status, 0, 'a ceiling is a choice')
})

test('the settings unit is one for each folder', () => {
  const unit = read(INFRA, 'units/uwu-app-settings@.service')
  assert.match(unit, /^ExecStart=%f\/hand-settings\.sh$/m)
  assert.doesNotMatch(unit.replace(/^#.*$/gm, ''), /\/opt\//)
})
