import { test } from 'node:test'
import assert from 'node:assert/strict'

import { SKILL_GATE_SINCE, skillProblems, skillsNamedIn } from './skill-gate.mjs'

const KNOWN = new Set(['tdd', 'diagnosing-bugs', 'codebase-design', 'rust-best-practices', 'uwu-project-memory'])
const AFTER = '2026-12-21T10:00:00Z'

/** A commit as memory-check reads it: hash, author date, whole message, paths it touched. */
const commit = (message, files = ['app/src/lib/a.ts'], date = AFTER) => ({ hash: 'abc1234', date, message, files })

test('a commit with no Skills trailer is named, with the line it needs', () => {
  const problems = skillProblems([commit('feat(ops): plan a step')], KNOWN)
  assert.equal(problems.length, 1)
  assert.match(problems[0].problem, /Skills:/)
})

test('a skill name the repository does not hold is named: a typo is not a skill', () => {
  const problems = skillProblems([commit('docs(memory): note it\n\nSkills: uwu-project-memroy')], KNOWN)
  assert.equal(problems.length, 1)
  assert.match(problems[0].problem, /uwu-project-memroy/)
})

test('a feature that names tdd passes', () => {
  assert.deepEqual(skillProblems([commit('feat(ops): plan a step\n\nSkills: tdd')], KNOWN), [])
})

test('a feature without tdd is refused even when it names other skills', () => {
  const problems = skillProblems([commit('feat(ops): plan a step\n\nSkills: codebase-design')], KNOWN)
  assert.equal(problems.length, 1)
  assert.match(problems[0].problem, /tdd/)
})

test('a fix needs the failure reproduced as well as the test first', () => {
  const problems = skillProblems([commit('fix(ops): stop a double send\n\nSkills: tdd')], KNOWN)
  assert.equal(problems.length, 1)
  assert.match(problems[0].problem, /diagnosing-bugs/)
  assert.deepEqual(skillProblems([commit('fix(ops): stop a double send\n\nSkills: tdd, diagnosing-bugs')], KNOWN), [])
})

test('a commit that touches Rust names the Rust skill, whatever its type', () => {
  const rust = commit('docs(ops): say why\n\nSkills: uwu-project-memory', ['runtime/ops/src/plan.rs'])
  const problems = skillProblems([rust], KNOWN)
  assert.equal(problems.length, 1)
  assert.match(problems[0].problem, /rust-best-practices/)
})

test('commits made before the gate existed are not judged by it', () => {
  assert.deepEqual(skillProblems([commit('feat(ops): old work', ['a.ts'], '2026-12-19T10:00:00Z')], KNOWN), [])
  assert.ok(Date.parse(SKILL_GATE_SINCE) > Date.parse('2026-12-20T08:13:48Z'), 'the last commit of PR 130 stays outside the gate')
})

test('a revert git wrote is not judged: it undoes a commit that was', () => {
  assert.deepEqual(skillProblems([commit('Revert "feat(ops): plan a step"\n\nThis reverts commit abc.')], KNOWN), [])
})

test('the trailer is read on its own line, any case, names split by commas or spaces', () => {
  assert.deepEqual(skillsNamedIn('fix: x\n\nbody\n\nskills:  tdd,diagnosing-bugs  rust-best-practices\nCo-Authored-By: a'), [
    'tdd',
    'diagnosing-bugs',
    'rust-best-practices',
  ])
  assert.deepEqual(skillsNamedIn('feat: Skills: tdd in the subject is not a trailer'), [])
})
