import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import { breakGuards, verdictOf } from './break-guards.mjs'
import { throwawayRepo } from './throwaway-repo.mjs'

/** A tree with two guards, and a runner that reads the copy it is handed as vitest would: red when a guard is gone. */
let repo
let root
const SOURCE = 'if (!mine) return no\nif (late) return no\n'
const FIRST = { name: 'whose it is', file: 'app/door.ts', find: 'if (!mine) return no', replace: '', tests: ['door.test.ts'] }
const SECOND = { name: 'its time', file: 'app/door.ts', find: 'if (late) return no', replace: '', tests: ['door.test.ts'] }

beforeEach(() => {
  repo = throwawayRepo('guards')
  root = repo.dir
  repo.commit('feat: a door', { 'app/door.ts': SOURCE })
})
afterEach(() => repo.done())

/** Answers red when a line the tests look at is gone from the copy, and keeps what it was asked. */
const runner = (watched, asked = []) => async (copy, tests) => {
  const text = readFileSync(join(copy, 'app/door.ts'), 'utf8')
  asked.push({ copy, tests, text })
  const failed = watched.filter((line) => !text.includes(line)).length
  return { exit: failed ? 1 : 0, failed, total: 2 }
}

test('a run is red only when a test failed: a file that would not load has judged nothing', () => {
  assert.equal(verdictOf({ exit: 1, failed: 2, total: 9 }), 'red')
  assert.equal(verdictOf({ exit: 0, failed: 0, total: 9 }), 'green')
  assert.equal(verdictOf({ exit: 1, failed: 0, total: 0 }), 'unread')
  assert.equal(verdictOf({ exit: 0, failed: 0, total: 0 }), 'unread')
})

test('each guard is broken alone, in a copy, and named with what its tests said', async () => {
  const asked = []
  const answer = await breakGuards([FIRST, SECOND], { root, folders: ['app'], lanes: 2, runTests: runner([FIRST.find, SECOND.find], asked) })
  assert.deepEqual(answer, { results: [{ name: 'whose it is', verdict: 'red' }, { name: 'its time', verdict: 'red' }] })
  // the tree unbroken first, then one guard at a time, the other still standing
  assert.deepEqual(asked.map(({ text }) => text).sort(), [SOURCE, '\nif (late) return no\n', 'if (!mine) return no\n\n'].sort())
  assert.equal(readFileSync(join(root, 'app/door.ts'), 'utf8'), SOURCE)
  assert.ok(asked.every(({ copy }) => copy !== root))
})

test('a copy holds the server scripts a test of the app reads', async () => {
  const COPIES = 'infra/database/stack/copies.py'
  repo.commit('feat: the copies', { [COPIES]: 'KEPT = 5\n' })
  const seen = []
  await breakGuards([FIRST], { root, lanes: 1, runTests: async (copy) => (seen.push(existsSync(join(copy, COPIES))), { exit: 0, failed: 0, total: 1 }) })
  assert.deepEqual([...new Set(seen)], [true])
})

test('a guard whose tests stay green is told', async () => {
  const answer = await breakGuards([FIRST, SECOND], { root, folders: ['app'], lanes: 1, runTests: runner([FIRST.find]) })
  assert.deepEqual(answer.results[1], { name: 'its time', verdict: 'green' })
})

test('nothing is judged when the tests fail before anything is broken', async () => {
  const answer = await breakGuards([FIRST, SECOND], { root, folders: ['app'], lanes: 1, runTests: runner(['a line nobody wrote']) })
  assert.match(answer.stopped, /before anything was broken/)
})

test('nothing after the first is judged when the first, known to turn red, does not', async () => {
  const asked = []
  const answer = await breakGuards([FIRST, SECOND], { root, folders: ['app'], lanes: 1, runTests: runner([SECOND.find], asked) })
  assert.match(answer.stopped, /«whose it is»/)
  assert.equal(asked.length, 2)
})

test('a guard whose words are not in its file exactly once stops everything before a test runs', async () => {
  const asked = []
  for (const find of ['return no', 'nowhere']) {
    const answer = await breakGuards([FIRST, { ...SECOND, find }], { root, folders: ['app'], lanes: 1, runTests: runner([], asked) })
    assert.match(answer.stopped, /«its time»/)
  }
  assert.equal(asked.length, 0)
})
