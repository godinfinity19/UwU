// Run with `npm run deploy:test` (app/). What install.sh says of the machine it stands on, before the site is sent there:
// a clock that is off shuts everybody out at the door, and a setting nobody handed over is missed only when it is used.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pack, server } from './stand-in-server.mjs'

const ONE = 'a1'.repeat(20)
const TWO = 'b2'.repeat(20)

test('a machine whose clock is not in step takes no release, and the one that runs stays', (t) => {
  const at = server(t)
  at.install(pack(at.work, ONE))
  at.set({ clock: 'no' })
  for (const what of [pack(at.work, TWO), '--again']) {
    const { status, said } = at.install(what)
    assert.equal(status, 1)
    assert.match(said, /clock is not in step.*timedatectl set-ntp true/)
  }
  assert.deepEqual(at.journal(), ['up a1a1', 'door c1'])
})

test('the way back is not barred by the clock, and says what is wrong with it', (t) => {
  const at = server(t)
  for (const commit of [ONE, TWO]) at.install(pack(at.work, commit))
  at.set({ clock: 'no' })
  const { status, said } = at.install('--back')
  assert.equal(status, 0, said)
  assert.match(said, /clock/)
  assert.match(said, new RegExp(`the app is ${ONE}`))
})

test('a machine that cannot say how its clock stands is told of it, and one in step hears nothing', (t) => {
  const at = server(t)
  at.set({ clock: 'unknown' })
  const { status, said } = at.install(pack(at.work, ONE))
  assert.equal(status, 0, said)
  assert.match(said, /clock/)
  at.set({ clock: 'yes' })
  assert.doesNotMatch(at.install('--again').said, /clock/)
})

test('the settings nobody handed over are named, and no value of the others is said', (t) => {
  const at = server(t)
  at.seal('X_CLIENT_ID', 'made up too')
  const { said } = at.install(pack(at.work, ONE))
  const line = said.split('\n').find((one) => one.includes('META_APP_SECRET')) ?? ''
  assert.match(line, /VIMEO_CLIENT_SECRET/)
  assert.doesNotMatch(line, /TOKEN_ENCRYPTION_KEY\b|X_CLIENT_ID/)
  assert.doesNotMatch(said, /made up/)
})

test('a server that was handed every one of them hears nothing of it', (t) => {
  const at = server(t)
  for (const name of at.settings()) at.seal(name, 'made up')
  assert.doesNotMatch(at.install(pack(at.work, ONE)).said, /META_APP_SECRET/)
})
