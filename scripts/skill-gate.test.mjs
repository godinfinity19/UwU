import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

import { SKILL_GATE_SINCE, readBranch, judgeBranch, skillProblems, skillsNamedIn } from './skill-gate.mjs'
import { throwawayRepo } from './throwaway-repo.mjs'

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

/** A repository whose `origin/main` is its first commit, as a clone of the real one knows it. */
function branchOffMain() {
  const r = throwawayRepo('skill-gate')
  r.commit('base', { 'README.md': 'a' })
  r.git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  return r
}

test('the branch is read as its commits after main, each with its hash, date, whole message and paths', () => {
  const r = branchOffMain()
  try {
    r.commit('feat(ops): plan a step\n\nSkills: tdd', { 'runtime/ops/src/plan.rs': '1', 'app/a.ts': '1' })
    const read = readBranch(r.run).commits.map(({ hash, date, message, files }) => ({
      hash: /^[0-9a-f]{7,}$/.test(hash),
      dated: Number.isFinite(Date.parse(date)),
      message,
      files,
    }))
    assert.deepEqual(read, [
      {
        hash: true,
        dated: true,
        message: 'feat(ops): plan a step\n\nSkills: tdd',
        files: ['app/a.ts', 'runtime/ops/src/plan.rs'],
      },
    ])
  } finally {
    r.done()
  }
})

test('a clone that does not know origin/main is not read as a branch with no commits (W-226)', () => {
  const r = branchOffMain()
  r.git('checkout', '-q', '-b', 'feature')
  r.commit('feat(x): a change with no trailer', { 'app/a.ts': '1' })
  const clone = r.cloneOnly('feature')
  try {
    assert.match(readBranch(clone.run).unread ?? 'read as a branch', /origin\/main is not known/)
  } finally {
    clone.done()
    r.done()
  }
})

test('a file moved is read under both its names, the one it left and the one it took', () => {
  const r = branchOffMain()
  try {
    r.git('mv', 'README.md', 'ABOUT.md')
    r.commit('docs: a better name', {})
    assert.deepEqual(readBranch(r.run).commits.map(({ files }) => files), [['ABOUT.md', 'README.md']])
  } finally {
    r.done()
  }
})

test('the fetch the gate names gives a single-branch clone its main, and the branch is read after it (W-226)', () => {
  const r = branchOffMain()
  r.git('checkout', '-q', '-b', 'feature')
  r.commit('feat(x): a change with no trailer', { 'app/a.ts': '1' })
  const clone = r.cloneOnly('feature')
  try {
    const [command, ...args] = (readBranch(clone.run).fix ?? 'no fix named').split(' ')
    assert.equal(command, 'git')
    clone.run(args)
    assert.equal(readBranch(clone.run).commits?.length, 1)
  } finally {
    clone.done()
    r.done()
  }
})

test('git that cannot look for main at all says so in its own words, never that main is unknown (W-242)', () => {
  const r = throwawayRepo('skill-gate')
  try {
    // git pointed at a directory that holds no repository: every read fails with exit 128 and git's own line
    const run = (args) =>
      execFileSync('git', args, { cwd: r.dir, env: { ...process.env, GIT_DIR: join(r.dir, 'missing') }, encoding: 'utf8', stdio: 'pipe' })
    const branch = readBranch(run)
    assert.match(branch.unread ?? 'read as a branch', /^git could not look for origin\/main: fatal: not a git repository/)
  } finally {
    r.done()
  }
})

test('a git that is not there says so, never that main is unknown (W-242)', () => {
  const missing = Object.assign(new Error('spawnSync git ENOENT'), { code: 'ENOENT', status: null })
  const branch = readBranch(() => {
    throw missing
  })
  assert.match(branch.unread ?? 'read as a branch', /^git could not look for origin\/main: ENOENT$/)
})

/** A runner that knows main and fails on `git log` the way `failure` says. */
const failingLog = (failure) => (args) => {
  if (args[0] === 'log') throw Object.assign(new Error(`Command failed: git ${args.join(' ')}`), failure)
  return '0123abc'
}

test('a log too long for the runner to hand over is a failure that says so, never an empty branch (W-226)', () => {
  const branch = readBranch(failingLog({ code: 'ENOBUFS', stderr: '' }))
  assert.match(branch.unread ?? 'read as a branch', /git log failed: ENOBUFS/)
})

test('a log git itself refused is a failure in the words git used (W-226)', () => {
  const branch = readBranch(failingLog({ status: 128, stderr: 'fatal: bad object HEAD\n' }))
  assert.match(branch.unread ?? 'read as a branch', /git log failed: fatal: bad object HEAD$/)
})

test('a branch the gate could not read fails it, with the reason and the fix: a gate that read nothing checked nothing (W-226)', () => {
  const finding = judgeBranch({ unread: 'origin/main is not known in this clone', fix: 'git fetch' }, KNOWN)
  assert.deepEqual({ level: finding?.level, fix: finding?.fix }, { level: 'FAIL', fix: 'git fetch' })
  assert.match(finding.detail, /origin\/main is not known in this clone/)
})

test('a commit that does not name its skills fails the gate, by its hash and what it lacks', () => {
  const finding = judgeBranch({ commits: [commit('feat(ops): plan a step')] }, KNOWN)
  assert.equal(finding?.level, 'FAIL')
  assert.match(finding.detail, /^abc1234 feat\(ops\): plan a step\n\s+no `Skills:` trailer/)
})

test('a branch whose commits all name their skills passes the gate', () => {
  assert.equal(judgeBranch({ commits: [commit('feat(ops): plan a step\n\nSkills: tdd')] }, KNOWN), null)
})
