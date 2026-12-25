// Run with `npm run deploy:test` (app/). A setting's way on the server: from the folder the site's hand-over was opened
// into, sealed to the machine, then open in memory for the app's own user.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { layOut, read, run, sealed, standIns } from './stand-ins.mjs'

const VAULT_KEY = 'made up, 32 bytes in base64 ='

function world(t, handed = { TOKEN_ENCRYPTION_KEY: VAULT_KEY, META_APP_SECRET: 'made-up $secret "quoted"' }) {
  const { work, env } = standIns(t)
  const at = { handed: join(work, 'handed'), sealed: join(work, 'sealed'), opened: join(work, 'run/settings'), stack: join(work, 'stack.env') }
  mkdirSync(at.handed)
  for (const [name, value] of Object.entries(handed)) writeFileSync(join(at.handed, name), value)
  writeFileSync(at.stack, 'POSTGRES_PASSWORD=not-the-app-s\nANON_KEY=a.b-c.d_e\nSERVICE_ROLE_KEY=f.g.h\nREDIS_PASSWORD=redis-word\n')
  const home = join(work, 'app')
  layOut(home, {
    UWU_PROJECT: 'uwu-app', UWU_DATA_NETWORK: 'data', UWU_DOOR_NETWORK: 'door', UWU_OUT_NETWORK: 'out', UWU_CGROUP_PARENT: '',
    UWU_SEALED_DIR: at.sealed, UWU_OPENED_DIR: at.opened, UWU_STACK_SECRETS: at.stack,
  })
  const script = (name, args) => (more = {}) => run(join(home, name), args, { ...env, ...more })
  return { at, keep: script('keep-settings.sh', [at.handed]), hand: script('hand-settings.sh', []), chowned: () => read(env.CHOWN_JOURNAL) }
}

test('the handed folder is sealed value by value and gone, and no value is said', (t) => {
  const { at, keep } = world(t)
  const { status, said } = keep()
  assert.equal(status, 0, said)
  assert.match(said, /sealed: META_APP_SECRET TOKEN_ENCRYPTION_KEY/)
  assert.doesNotMatch(said, /made.up/)
  assert.ok(!existsSync(at.handed))
  assert.deepEqual(readdirSync(at.sealed).sort(), ['META_APP_SECRET', 'TOKEN_ENCRYPTION_KEY'])
  assert.equal(statSync(at.sealed).mode & 0o777, 0o700)
  assert.equal(statSync(join(at.sealed, 'META_APP_SECRET')).mode & 0o777, 0o600)
})

test('a folder with anything that is no setting of the app’s is refused whole', (t) => {
  for (const spoil of [
    (at) => writeFileSync(join(at.handed, 'R2_SECRET_ACCESS_KEY'), 'another program’s'),
    (at) => writeFileSync(join(at.handed, '.hidden'), 'x'),
    (at) => writeFileSync(join(at.handed, 'X_CLIENT_ID'), ''),
    (at) => symlinkSync('/etc/hostname', join(at.handed, 'X_CLIENT_ID')),
    (at) => mkdirSync(join(at.handed, 'X_CLIENT_ID')),
  ]) {
    const { at, keep } = world(t)
    spoil(at)
    const { status, said } = keep()
    assert.equal(status, 1, String(spoil))
    assert.match(said, /nothing was taken/)
    assert.ok(!existsSync(at.sealed) && existsSync(join(at.handed, 'TOKEN_ENCRYPTION_KEY')), String(spoil))
  }
})

test('a value that does not come back as it was sealed leaves the folder where it is', (t) => {
  const { at, keep } = world(t)
  const { status, said } = keep({ SEAL_BREAKS: '1' })
  assert.equal(status, 1)
  assert.match(said, /did not come back/)
  assert.ok(existsSync(join(at.handed, 'TOKEN_ENCRYPTION_KEY')))
})

test('what an earlier hand-over left and this one does not hold is named', (t) => {
  const { at, keep } = world(t)
  keep()
  mkdirSync(at.handed)
  writeFileSync(join(at.handed, 'TOKEN_ENCRYPTION_KEY'), 'another')
  assert.match(keep().said, /kept from before: META_APP_SECRET/)
})

test('the app is handed its own values, each its exact bytes, with the database’s door and keys', (t) => {
  const { at, keep, hand, chowned } = world(t)
  keep()
  // another program's value in the same folder
  writeFileSync(join(at.sealed, 'BACKUP_KEY'), sealed('BACKUP_KEY', 'x'))
  // and one in the shell of whoever types, which the next start would not find again
  const { status, said } = hand({ X_CLIENT_ID: 'typed', META_APP_SECRET: 'typed' })
  assert.equal(status, 0, said)
  assert.equal(said, '')
  assert.deepEqual(readdirSync(at.opened).sort(), ['META_APP_SECRET', 'OWN_DATABASE', 'REDIS_PASSWORD', 'TOKEN_ENCRYPTION_KEY'])
  assert.equal(read(at.opened, 'META_APP_SECRET'), 'made-up $secret "quoted"')
  assert.equal(read(at.opened, 'REDIS_PASSWORD'), 'redis-word')
  assert.deepEqual(JSON.parse(read(at.opened, 'OWN_DATABASE')), { url: 'http://gateway:8000', anonKey: 'a.b-c.d_e', serviceKey: 'f.g.h' })
  assert.equal(statSync(at.opened).mode & 0o777, 0o700)
  assert.equal(statSync(join(at.opened, 'META_APP_SECRET')).mode & 0o777, 0o600)
  assert.match(chowned(), new RegExp(`^-R 10002:10002 ${at.opened}\\.new\\.\\w+\n$`))
})

test('a setting that is gone is not handed on from the time before', (t) => {
  const { at, keep, hand } = world(t)
  keep()
  writeFileSync(join(at.sealed, 'X_CLIENT_ID'), sealed('X_CLIENT_ID', 'old'))
  hand()
  assert.ok(existsSync(join(at.opened, 'X_CLIENT_ID')))
  writeFileSync(join(at.sealed, 'X_CLIENT_ID'), '')
  hand()
  assert.ok(!existsSync(join(at.opened, 'X_CLIENT_ID')))
})

test('nothing is handed over when a value cannot be opened, the vault’s key is missing or the stack has no keys', (t) => {
  for (const [spoil, why] of [
    [(at) => writeFileSync(join(at.sealed, 'X_CLIENT_ID'), sealed('ANOTHER', 'x')), /another name/],
    [(at) => writeFileSync(join(at.sealed, 'TOKEN_ENCRYPTION_KEY'), ''), /TOKEN_ENCRYPTION_KEY is not sealed/],
    [(at) => writeFileSync(at.stack, 'ANON_KEY=a.b.c\n'), /a key in .* is missing/],
    [(at) => writeFileSync(at.stack, 'ANON_KEY=a"b\nSERVICE_ROLE_KEY=c\n'), /a key in .* is missing or not one/],
  ]) {
    const { at, keep, hand } = world(t)
    keep()
    hand()
    spoil(at)
    const { status, said } = hand()
    assert.equal(status, 1, String(why))
    assert.match(said, why)
    assert.equal(read(at.opened, 'TOKEN_ENCRYPTION_KEY'), VAULT_KEY, 'what was open before stays')
    assert.deepEqual(readdirSync(join(at.opened, '..')), ['settings'], 'and nothing half open beside it')
  }
})

test('a folder that holds anything but settings is not taken for ours', (t) => {
  const { at, keep, hand } = world(t)
  keep()
  mkdirSync(at.opened, { recursive: true })
  writeFileSync(join(at.opened, 'notes'), 'of somebody')
  const { status, said } = hand()
  assert.equal(status, 1)
  assert.match(said, /holds notes, which is no setting/)
  assert.deepEqual(readdirSync(at.opened), ['notes'])
})

test('what arrives in the handed folder while it is being sealed stays there', (t) => {
  const { at, keep } = world(t)
  const { status } = keep({ SEAL_BRINGS: join(at.handed, 'X_CLIENT_ID') })
  assert.equal(status, 1)
  assert.deepEqual(readdirSync(at.handed), ['X_CLIENT_ID'])
})
