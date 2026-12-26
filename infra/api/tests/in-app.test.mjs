// Run with `npm run deploy:test` (app/). The programs a release carries for whoever stands at the server, each behind a
// script that runs it where the app runs, in the release that runs now.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pack, server } from './stand-in-server.mjs'

const DOOR = 'https://door.example'
const SCRIPTS = [
  { name: 'ask-door.sh', args: [DOOR], runs: `node ask-door.cjs ${DOOR}`, wrong: [[], [DOOR, 'more']] },
  { name: 'measure-summary.sh', args: ['500'], runs: 'env STATUS_CACHE_URL=redis://uwu@redis:6379 node measure-summary.cjs 500', wrong: [['1', '2']] },
]

for (const { name, args, runs, wrong } of SCRIPTS) {
  test(`${name} runs in the container of the release that runs, and says so when there is none`, (t) => {
    const at = server(t)
    assert.deepEqual(at.script(name, ...args), { status: 1, said: 'there is no release here yet\n' })
    assert.deepEqual(at.journal(), [])

    for (const commit of ['a1', 'b2']) assert.equal(at.install(pack(at.work, commit.repeat(20))).status, 0)
    assert.equal(at.script(name, ...args).status, 0)
    assert.equal(at.journal().at(-1), `in b2b2: ${runs}`)
  })

  test(`${name} says how it is used, and asks Docker for nothing`, (t) => {
    const at = server(t)
    at.install(pack(at.work, 'a1'.repeat(20)))
    const before = at.journal()
    for (const odd of wrong) {
      const { status, said } = at.script(name, ...odd)
      assert.equal(status, 2)
      assert.match(said, new RegExp(`^usage: \\./${name} `))
    }
    assert.deepEqual(at.journal(), before)
  })
}
