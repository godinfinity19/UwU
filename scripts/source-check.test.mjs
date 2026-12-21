import { test } from 'node:test'
import assert from 'node:assert/strict'

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { RUSTFMT_ARGS, checksFor, judgeRust, judgeTypes, withCommitted } from './source-check.mjs'
import { throwawayRepo } from './throwaway-repo.mjs'

/** A branch as `readBranch` reads it: one entry a commit, with the paths it touched. */
const branchOf = (...touched) => ({
  commits: touched.map((files, i) => ({ hash: `abc123${i}`, date: '2026-12-21T08:00:00Z', message: 'x', files })),
})

/**
 * The tree's own `app/node_modules`, one file to find through the copy's link; ignored as the repository ignores it,
 * so a later commit never takes it in.
 */
function installModules(dir) {
  writeFileSync(join(dir, '.gitignore'), 'node_modules/\n')
  mkdirSync(join(dir, 'app/node_modules/typescript'), { recursive: true })
  writeFileSync(join(dir, 'app/node_modules/typescript/marker'), 'installed\n')
}

/** A checker that fails on any copy whose `src/a.ts` says broken, and keeps what it read. */
function typecheckReading(seen) {
  return (app) => {
    const text = readFileSync(join(app, 'src/a.ts'), 'utf8')
    seen.push(text)
    return text.includes('broken') ? { ok: false, why: 'src/a.ts: TS2322' } : { ok: true }
  }
}

test('a branch that changed a TypeScript file in app/ needs the TypeScript check, and only that', () => {
  assert.deepEqual(checksFor(branchOf(['app/src/lib/a.ts'], ['ISSUES.md'])), { rust: false, types: true })
})

test('what the TypeScript check reads besides .ts and .tsx needs it too: a declaration, JSON, a config', () => {
  for (const path of [
    'app/src/a.tsx',
    'app/src/types/b.d.ts',
    'app/scripts/c.mts',
    'app/package-lock.json',
    'app/src/lib/templates/content-repost/n8n-workflow.json',
    'app/wrangler.production.jsonc',
    'app/worker/tsconfig.json',
  ]) {
    assert.deepEqual(checksFor(branchOf([path])), { rust: false, types: true }, path)
  }
})

test('a branch that changed runtime/ needs rustfmt, and one that changed both needs both', () => {
  assert.deepEqual(checksFor(branchOf(['runtime/ops/src/plan.rs'])), { rust: true, types: false })
  assert.deepEqual(checksFor(branchOf(['runtime/Cargo.lock'], ['app/src/a.ts'])), { rust: true, types: true })
})

test('pictures, styles, docs and paths that only begin with the words need neither check', () => {
  const others = ['app/public/a.webp', 'app/src/a.css', 'docs/api.md', 'apps/a.ts', 'app.ts', 'docs/app/a.ts', 'runtime-notes.md']
  assert.deepEqual(checksFor(branchOf(others, ['ISSUES.md'])), { rust: false, types: false })
  assert.deepEqual(checksFor(branchOf()), { rust: false, types: false })
})

test('a branch git could not read stops the push with the reason and the fix, never a skip (W-226)', () => {
  const unread = { unread: 'origin/main is not known in this clone', fix: 'git fetch origin main' }
  assert.deepEqual(checksFor(unread), unread)
})

test('rustfmt checks the workspace it is handed, every crate in it, and changes nothing', () => {
  assert.deepEqual(RUSTFMT_ARGS('/tmp/x/runtime'), [
    'fmt',
    '--manifest-path',
    '/tmp/x/runtime/Cargo.toml',
    '--all',
    '--check',
  ])
})

test('the copy finds the tree’s node_modules through a link, and leaving takes the link, never what it points to', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): an app', { 'app/src/a.ts': 'export const a = 1\n' })
    installModules(repo.dir)
    let copy
    const marker = withCommitted(repo.dir, 'app', (app) => {
      copy = app
      return readFileSync(join(app, 'node_modules/typescript/marker'), 'utf8')
    })
    assert.equal(marker, 'installed\n')
    assert.equal(existsSync(copy), false)
    assert.equal(readFileSync(join(repo.dir, 'app/node_modules/typescript/marker'), 'utf8'), 'installed\n')
  } finally {
    repo.done()
  }
})

test('a check that throws inside the copy still leaves the tree’s node_modules whole', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): an app', { 'app/src/a.ts': 'export const a = 1\n' })
    installModules(repo.dir)
    let copy
    const fallOver = (app) => {
      copy = app
      throw new Error('the checker fell over')
    }
    assert.throws(() => withCommitted(repo.dir, 'app', fallOver), /fell over/)
    assert.equal(existsSync(copy), false)
    assert.equal(readFileSync(join(repo.dir, 'app/node_modules/typescript/marker'), 'utf8'), 'installed\n')
  } finally {
    repo.done()
  }
})

test('the TypeScript check reads app/ as the commit holds it, so an error fixed only in the tree stops the push', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): an app', { 'app/src/a.ts': 'broken\n', 'app/untouched.ts': '1\n' })
    installModules(repo.dir)
    writeFileSync(join(repo.dir, 'app/src/a.ts'), 'fixed, not committed\n')
    const seen = []
    const verdict = judgeTypes(repo.dir, { run: repo.run, typecheck: typecheckReading(seen) })
    assert.deepEqual(seen, ['broken\n'])
    assert.match(verdict.refused ?? 'passed', /TypeScript check failed on app\/ as HEAD holds it/)
    assert.match(verdict.detail, /TS2322/)
  } finally {
    repo.done()
  }
})

test('a tree that passed is not checked again, and a tree that changed is', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): an app', { 'app/src/a.ts': 'fine\n' })
    installModules(repo.dir)
    const seen = []
    const judge = () => judgeTypes(repo.dir, { run: repo.run, typecheck: typecheckReading(seen) })
    assert.match(judge().passed ?? 'refused', /TypeScript check passed/)
    assert.match(judge().passed ?? 'refused', /already passed/)
    assert.equal(seen.length, 1)
    repo.commit('docs(x): a note', { 'ISSUES.md': 'a row\n' })
    assert.match(judge().passed ?? 'refused', /already passed/)
    assert.equal(seen.length, 1)
    repo.commit('feat(x): another', { 'app/src/a.ts': 'fine again\n' })
    assert.match(judge().passed ?? 'refused', /TypeScript check passed/)
    assert.deepEqual(seen, ['fine\n', 'fine again\n'])
  } finally {
    repo.done()
  }
})

test('a tree that failed is checked again on the next push, never remembered as passed', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): an app', { 'app/src/a.ts': 'fine\n' })
    installModules(repo.dir)
    let answers = [{ ok: false, why: 'the checker could not finish' }, { ok: true }]
    let calls = 0
    const typecheck = () => answers[calls++]
    assert.ok(judgeTypes(repo.dir, { run: repo.run, typecheck }).refused)
    assert.ok(judgeTypes(repo.dir, { run: repo.run, typecheck }).passed)
    assert.equal(calls, 2)
  } finally {
    repo.done()
  }
})

test('without app/node_modules the TypeScript check stops the push and names the install, rather than passing', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): an app', { 'app/src/a.ts': 'fine\n' })
    let calls = 0
    const verdict = judgeTypes(repo.dir, { run: repo.run, typecheck: () => (calls++, { ok: true }) })
    assert.match(verdict.refused ?? 'passed', /node_modules/)
    assert.match(verdict.detail, /npm --prefix app ci/)
    assert.equal(calls, 0)
  } finally {
    repo.done()
  }
})

test('a commit without app/ is refused in git’s words, not read as a tree that passed', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): no app', { 'runtime/Cargo.toml': '[workspace]\n' })
    installModules(repo.dir)
    const verdict = judgeTypes(repo.dir, { run: repo.run, typecheck: () => ({ ok: true }) })
    assert.match(verdict.refused ?? 'passed', /app\/ could not be read as HEAD holds it/)
    assert.match(verdict.detail, /git: fatal/)
  } finally {
    repo.done()
  }
})

test('rustfmt reads runtime/ as the commit holds it, so a line formatted only in the tree stops the push', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): a crate', { 'runtime/Cargo.toml': '[workspace]\n', 'runtime/a.rs': 'pub enum   A {}\n' })
    writeFileSync(join(repo.dir, 'runtime/a.rs'), 'pub enum A {}\n')
    const seen = []
    const format = (workspace) => {
      const text = readFileSync(join(workspace, 'a.rs'), 'utf8')
      seen.push(text)
      return text.includes('enum   A') ? { ok: false, why: 'cargo fmt --check exited 1' } : { ok: true }
    }
    const verdict = judgeRust(repo.dir, { format })
    assert.deepEqual(seen, ['pub enum   A {}\n'])
    assert.match(verdict.refused ?? 'passed', /rustfmt refused runtime\/ as HEAD holds it/)
    assert.match(verdict.detail, /cargo fmt --manifest-path runtime\/Cargo\.toml --all/)
  } finally {
    repo.done()
  }
})

test('runtime/ formatted as the commit holds it passes, whatever the tree has unformatted', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): a crate', { 'runtime/Cargo.toml': '[workspace]\n', 'runtime/a.rs': 'pub enum A {}\n' })
    writeFileSync(join(repo.dir, 'runtime/a.rs'), 'pub enum   A {}\n')
    const format = (workspace) =>
      readFileSync(join(workspace, 'a.rs'), 'utf8').includes('enum   A') ? { ok: false, why: 'diff' } : { ok: true }
    assert.match(judgeRust(repo.dir, { format }).passed ?? 'refused', /rustfmt passed/)
  } finally {
    repo.done()
  }
})

test('a commit without runtime/ is refused in git’s words, not read as a formatted workspace', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): no crate', { 'app/src/a.ts': 'fine\n' })
    let calls = 0
    const verdict = judgeRust(repo.dir, { format: () => (calls++, { ok: true }) })
    assert.match(verdict.refused ?? 'passed', /runtime\/ could not be read as HEAD holds it/)
    assert.match(verdict.detail, /runtime/)
    assert.equal(calls, 0)
  } finally {
    repo.done()
  }
})

test('the gate stops the push when git cannot read the branch, rather than checking nothing (W-226)', () => {
  const gate = spawnSync(process.execPath, [fileURLToPath(new URL('./source-check.mjs', import.meta.url))], {
    encoding: 'utf8',
    env: { ...process.env, GIT_DIR: join(tmpdir(), 'no-repository-here') },
  })
  assert.equal(gate.status, 1)
  assert.match(gate.stderr, /the branch could not be read/)
})
