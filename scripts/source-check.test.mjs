import { test } from 'node:test'
import assert from 'node:assert/strict'

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, globSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  CLIPPY_ARGS,
  RUSTFMT_ARGS,
  RUST_TEST_ARGS,
  cargoOptions,
  checksFor,
  judgeDeploy,
  judgeRust,
  judgeTypes,
  withCommitted,
} from './source-check.mjs'
import { readBranch } from './skill-gate.mjs'
import { throwawayRepo } from './throwaway-repo.mjs'

/** This repository's top directory. */
const ROOT = fileURLToPath(new URL('..', import.meta.url))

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

/** A Rust check that passes, counting its calls. */
function passing(calls) {
  return () => (calls.push(1), { ok: true })
}

/** The Rust checks as `judgeRust` takes them, each passing unless the test hands its own. */
function rustChecks({ format = () => ({ ok: true }), lint = () => ({ ok: true }), test = () => ({ ok: true }) } = {}) {
  return { format, lint, test }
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
  assert.deepEqual(checksFor(branchOf(['app/src/lib/a.ts'], ['ISSUES.md'])), { rust: false, types: true, deploy: false })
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
    assert.equal(checksFor(branchOf([path])).types, true, path)
  }
})

test('a branch that changed runtime/ needs rustfmt, and one that changed both needs both', () => {
  assert.deepEqual(checksFor(branchOf(['runtime/ops/src/plan.rs'])), { rust: true, types: false, deploy: false })
  assert.deepEqual(checksFor(branchOf(['runtime/ops/Cargo.toml'], ['app/src/a.ts'])), { rust: true, types: true, deploy: false })
})

test('a file outside runtime/ that a crate is built from asks the Rust checks again', () => {
  const sources = execFileSync('git', ['ls-files', 'runtime/*.rs'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')
  const taken = /(?:include(?:_str|_bytes)?!\(|#\[path = )\s*"([^"]+)"/g
  const outside = sources
    .flatMap((source) =>
      [...readFileSync(join(ROOT, source), 'utf8').matchAll(taken)].map(([, named]) => posix.join(posix.dirname(source), named)),
    )
    .filter((path) => !path.startsWith('runtime/'))
  assert.ok(outside.length > 0)
  for (const path of outside) assert.equal(checksFor(branchOf([path])).rust, true, path)
})

test('pictures, styles, docs and paths that only begin with the words need no check', () => {
  const others = ['app/public/a.webp', 'app/src/a.css', 'docs/api.md', 'apps/a.ts', 'app.ts', 'docs/app/a.ts', 'runtime-notes.md', 'docs/wrangler.md', '.github/workflows/ci.yml', 'infra/database/README.md', 'infra/database/mailbox.md']
  assert.deepEqual(checksFor(branchOf(others, ['ISSUES.md'])), { rust: false, types: false, deploy: false })
  assert.deepEqual(checksFor(branchOf()), { rust: false, types: false, deploy: false })
})

test('what npm run deploy:test reads needs it: a Wrangler file wherever it is, a script, the front of our own server, the packages it is held to, the workflows, the server’s scripts, the mails, what pins an image or a crate, a suite of Python’s', () => {
  for (const path of [
    '.github/workflows/deploy.yml',
    '.github/workflows/switch.yml',
    '.github/dependabot.yml',
    'package.json',
    'runtime/vault/Dockerfile',
    'runtime/Cargo.lock',
    'infra/elsewhere/compose.yaml',
    'addons/media/tests/test_new.py',
    'infra/api/install.sh',
    'infra/database/mail/mails.mjs',
    'infra/database/stack/compose.yaml',
    'app/origin/main.ts',
    'app/src/lib/origin/note.ts',
    'app/wrangler.jsonc',
    'app/wrangler.production.jsonc',
    'addons/wrangler.toml',
    'wrangler.json',
    'app/scripts/environments.mjs',
    'app/scripts/ui-check-worker.sh',
    'app/.eslintrc.json',
    'app/package.json',
    'app/package-lock.json',
  ]) {
    assert.equal(checksFor(branchOf([path])).deploy, true, path)
  }
})

test('a test moved out of the deploy’s own folder needs its tests as much as one changed there', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('test(deploy): a test', { 'app/scripts/a.test.mjs': 'the same words before and after\n' })
    repo.git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    mkdirSync(join(repo.dir, 'docs'))
    repo.git('mv', 'app/scripts/a.test.mjs', 'docs/a.test.mjs')
    repo.commit('refactor(deploy): the test elsewhere', {})
    assert.equal(checksFor(readBranch(repo.run)).deploy, true)
  } finally {
    repo.done()
  }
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

test('clippy denies every warning on every target and feature, and the tests run with the command client', () => {
  assert.deepEqual(CLIPPY_ARGS('/tmp/x/runtime'), [
    'clippy',
    '--locked',
    '--manifest-path',
    '/tmp/x/runtime/Cargo.toml',
    '--all-targets',
    '--all-features',
    '--',
    '-D',
    'warnings',
  ])
  assert.deepEqual(RUST_TEST_ARGS('/tmp/x/runtime'), [
    'test',
    '--locked',
    '--manifest-path',
    '/tmp/x/runtime/Cargo.toml',
    '--features',
    'uwu-ops/command',
  ])
})

test('the gate runs the three commands npm run runtime:test runs, so the two never drift apart', () => {
  const scripts = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')).scripts
  const byHand = scripts['runtime:test'].split('&&').map((command) => command.trim())
  const gate = [RUST_TEST_ARGS, CLIPPY_ARGS, RUSTFMT_ARGS].map((args) => ['cargo', ...args('runtime')].join(' '))
  assert.deepEqual(byHand, gate)
})

/** Where the gate builds: a folder of its own beside the tree's builds, never one of them. */
const GATE_BUILDS = join('/repo', 'runtime', 'target', 'source-check')

test('clippy and the tests build in a folder of the gate’s own, so the tree’s build never stands for a commit’s', () => {
  const { env } = cargoOptions('/repo', { PATH: '/bin' })
  assert.deepEqual(env, { PATH: '/bin', CARGO_TARGET_DIR: GATE_BUILDS, CARGO_BUILD_BUILD_DIR: GATE_BUILDS })
})

test('a target or build folder the writer named stays the tree’s, and the rest of the environment passes', () => {
  const writer = { PATH: '/bin', CARGO_TARGET_DIR: '/fast/target', CARGO_BUILD_BUILD_DIR: '/cache/builds' }
  const { env } = cargoOptions('/repo', writer)
  assert.deepEqual(env, { PATH: '/bin', CARGO_TARGET_DIR: GATE_BUILDS, CARGO_BUILD_BUILD_DIR: GATE_BUILDS })
})

test('the copy’s files carry the time they were unpacked, never the commit’s, so no earlier build stands for it', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): a crate', { 'runtime/Cargo.toml': '[workspace]\n' })
    // Dated before any build the gate made, as a commit checked out from before the last push is.
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--amend', '--no-edit'], {
      cwd: repo.dir,
      env: { ...process.env, GIT_COMMITTER_DATE: '2001-01-01T00:00:00Z' },
      stdio: 'pipe',
    })
    const unpacking = Date.now() - 2000
    const modified = withCommitted(repo.dir, 'runtime', (workspace) => statSync(join(workspace, 'Cargo.toml')).mtimeMs)
    assert.ok(modified >= unpacking, `modified ${new Date(modified).toISOString()}`)
  } finally {
    repo.done()
  }
})

test('a Rust check that hangs stops the push within twenty minutes, never waits for ever', () => {
  const { timeout } = cargoOptions('/repo', {})
  assert.ok(Number.isFinite(timeout) && timeout > 0 && timeout <= 20 * 60 * 1000, `timeout ${timeout}`)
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
    const verdict = judgeRust(repo.dir, rustChecks({ format }))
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
    assert.match(judgeRust(repo.dir, rustChecks({ format })).passed ?? 'refused', /rustfmt, clippy and the Rust tests passed/)
  } finally {
    repo.done()
  }
})

test('a commit without runtime/ is refused in git’s words, not read as a formatted workspace', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): no crate', { 'app/src/a.ts': 'fine\n' })
    const calls = []
    const verdict = judgeRust(repo.dir, { format: passing(calls), lint: passing(calls), test: passing(calls) })
    assert.match(verdict.refused ?? 'passed', /runtime\/ could not be read as HEAD holds it/)
    assert.match(verdict.detail, /runtime/)
    assert.equal(calls.length, 0)
  } finally {
    repo.done()
  }
})

test('rustfmt, clippy and the tests run in that order on runtime/ as HEAD holds it, and the first to fail stops the push', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): a crate', { 'runtime/Cargo.toml': '[workspace]\n', 'runtime/a.rs': 'pub fn a() {}\n' })
    writeFileSync(join(repo.dir, 'runtime/a.rs'), 'pub fn a() { todo!() }\n')
    const order = []
    const reading = (named, answer) => (workspace) => {
      order.push(`${named}: ${readFileSync(join(workspace, 'a.rs'), 'utf8').trim()}`)
      return answer
    }
    const lint = reading('clippy', { ok: false, why: 'error: used `unwrap()` on a `Result` value' })
    const verdict = judgeRust(repo.dir, { format: reading('rustfmt', { ok: true }), lint, test: reading('test', { ok: true }) })
    assert.deepEqual(order, ['rustfmt: pub fn a() {}', 'clippy: pub fn a() {}'])
    assert.match(verdict.refused ?? 'passed', /clippy refused runtime\/ as HEAD holds it/)
    assert.match(verdict.detail, /unwrap/)
    assert.match(verdict.detail, /npm run runtime:test reads the tree, this read HEAD/)
  } finally {
    repo.done()
  }
})

test('a test that fails on runtime/ as HEAD holds it stops the push with what cargo said', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): a crate', { 'runtime/Cargo.toml': '[workspace]\n' })
    const test = () => ({ ok: false, why: 'test plan::fails ... FAILED\ncargo test exited 101' })
    const verdict = judgeRust(repo.dir, rustChecks({ test }))
    assert.match(verdict.refused ?? 'passed', /the Rust tests failed on runtime\/ as HEAD holds it/)
    assert.match(verdict.detail, /plan::fails/)
  } finally {
    repo.done()
  }
})

test('a tree of runtime/ that passed all three is not checked again, and a tree that changed is', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): a crate', { 'runtime/Cargo.toml': '[workspace]\n', 'runtime/a.rs': 'pub fn a() {}\n' })
    const calls = []
    const judge = () => judgeRust(repo.dir, { format: passing(calls), lint: passing(calls), test: passing(calls) })
    assert.match(judge().passed ?? 'refused', /rustfmt, clippy and the Rust tests passed on runtime\/ as HEAD holds it/)
    assert.equal(calls.length, 3)
    assert.match(judge().passed ?? 'refused', /already passed on this tree of runtime\//)
    repo.commit('docs(x): a note', { 'ISSUES.md': 'a row\n' })
    assert.match(judge().passed ?? 'refused', /already passed/)
    assert.equal(calls.length, 3)
    repo.commit('feat(x): another', { 'runtime/a.rs': 'pub fn a() -> u8 { 1 }\n' })
    assert.match(judge().passed ?? 'refused', /Rust tests passed on runtime\//)
    assert.equal(calls.length, 6)
  } finally {
    repo.done()
  }
})

test('the Rust tests read what is outside runtime/ as the commit holds it, and a pass is not remembered over other words there', () => {
  const repo = throwawayRepo('source-check')
  const beside = 'addons/media/compose.yaml'
  try {
    repo.commit('feat(x): a crate, and what its tests are held to', { 'runtime/Cargo.toml': '[workspace]\n', [beside]: 'one\n' })
    writeFileSync(join(repo.dir, beside), 'only in the tree\n')
    const seen = []
    const test = (workspace) => (seen.push(readFileSync(join(workspace, '..', beside), 'utf8')), { ok: true })
    const judge = () => judgeRust(repo.dir, rustChecks({ test }))
    assert.ok(judge().passed)
    assert.match(judge().passed ?? 'refused', /already passed on this tree of runtime\//)
    repo.commit('fix(media): a setting', { [beside]: 'two\n' })
    assert.ok(judge().passed)
    assert.deepEqual(seen, ['one\n', 'two\n'])
  } finally {
    repo.done()
  }
})

test('the TypeScript check and the Rust checks each remember their own tree, so neither makes the other run again', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): an app and a crate', { 'app/src/a.ts': 'fine\n', 'runtime/Cargo.toml': '[workspace]\n' })
    installModules(repo.dir)
    const seen = []
    const calls = []
    const types = () => judgeTypes(repo.dir, { run: repo.run, typecheck: typecheckReading(seen) })
    const rust = () => judgeRust(repo.dir, { run: repo.run, ...rustChecks({ test: passing(calls) }) })
    types()
    rust()
    assert.match(types().passed ?? 'refused', /already passed on this tree of app\//)
    assert.match(rust().passed ?? 'refused', /already passed on this tree of runtime\//)
    assert.deepEqual({ typechecks: seen.length, tests: calls.length }, { typechecks: 1, tests: 1 })
  } finally {
    repo.done()
  }
})

test('a tree of runtime/ that failed is checked again on the next push, never remembered as passed', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): a crate', { 'runtime/Cargo.toml': '[workspace]\n' })
    const answers = [{ ok: false, why: 'cargo test did not run to its end: ETIMEDOUT' }, { ok: true }]
    let calls = 0
    const test = () => answers[calls++]
    assert.ok(judgeRust(repo.dir, rustChecks({ test })).refused)
    assert.ok(judgeRust(repo.dir, rustChecks({ test })).passed)
    assert.equal(calls, 2)
  } finally {
    repo.done()
  }
})

test('the deploy’s tests read app/ as the commit holds it, so a setting made right only in the tree stops the push', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): an app', { 'app/wrangler.jsonc': 'the same as production\n' })
    installModules(repo.dir)
    writeFileSync(join(repo.dir, 'app/wrangler.jsonc'), 'apart, not committed\n')
    const seen = []
    const test = (app) => {
      seen.push(readFileSync(join(app, 'wrangler.jsonc'), 'utf8'))
      return { ok: false, why: 'not ok 7 - development shares nothing with production' }
    }
    const verdict = judgeDeploy(repo.dir, { test })
    assert.deepEqual(seen, ['the same as production\n'])
    assert.match(verdict.refused ?? 'passed', /npm run deploy:test failed on app\/ as HEAD holds it/)
    assert.match(verdict.detail, /shares nothing with production/)
  } finally {
    repo.done()
  }
})

test('the deploy’s tests find everything the commit holds beside the app, not the tree’s, though no list names it', () => {
  const repo = throwawayRepo('source-check')
  const beside = ['.github/workflows/deploy.yml', 'infra/api/install.sh', 'package.json', 'runtime/vault/Dockerfile', 'notes/of-tomorrow.txt']
  try {
    const committed = Object.fromEntries(beside.map((path) => [path, `${path} as committed\n`]))
    repo.commit('feat(x): an app and its deploy', { 'app/wrangler.jsonc': '{}\n', ...committed })
    installModules(repo.dir)
    for (const path of beside) writeFileSync(join(repo.dir, path), 'only in the tree\n')
    const seen = []
    const test = (app) => {
      seen.push(...beside.map((path) => readFileSync(join(app, '..', path), 'utf8')))
      return { ok: true }
    }
    assert.ok(judgeDeploy(repo.dir, { test }).passed)
    assert.deepEqual(seen, Object.values(committed))
  } finally {
    repo.done()
  }
})

test('a change to a test of npm run deploy:test outside app/scripts, or to a file one brings in or reads, runs them', () => {
  const app = join(ROOT, 'app')
  const { scripts } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
  const taken = [...scripts['deploy:test'].matchAll(/"([^"]+)"/g)].flatMap(([, tests]) => globSync(tests, { cwd: app }))
  const read = taken.flatMap((name) => {
    const test = pathToFileURL(join(app, name))
    const reached = /(?:from |new URL\()'(\.\.\/[^']+)'/g
    const brought = [...readFileSync(test, 'utf8').matchAll(reached)].map(([, from]) => new URL(from, test))
    return [test, ...brought]
  })
  // a package's own file changes with `package-lock.json`, which is judged already; a folder, or a name made up, is no file
  const paths = read
    .filter((url) => statSync(url, { throwIfNoEntry: false })?.isFile())
    .map((url) => relative(ROOT, fileURLToPath(url)))
    .filter((path) => !path.includes('node_modules/'))
  assert.ok(['infra/', 'app/origin/', 'app/.eslintrc.json'].every((words) => paths.some((path) => path.startsWith(words))))
  for (const path of paths) assert.equal(checksFor(branchOf([path])).deploy, true, path)
})

test('git inside the deploy’s copy knows the files HEAD holds, and nothing staged or loose in the tree', () => {
  const repo = throwawayRepo('source-check')
  try {
    const held = ['.gitignore', 'app/list.mjs', 'app/package.json', 'app/wrangler.jsonc']
    const script = [
      "import { execFileSync } from 'node:child_process'",
      "const listed = execFileSync('git', ['ls-files'], { cwd: '..', encoding: 'utf8' }).trim().split('\\n').join(' ')",
      `if (listed !== '${held.join(' ')}') throw new Error(\`git listed \${listed}\`)`,
    ]
    installModules(repo.dir)
    repo.commit('feat(x): an app', {
      'app/list.mjs': script.join('\n'),
      'app/package.json': JSON.stringify({ private: true, scripts: { 'deploy:test': 'node list.mjs' } }),
      'app/wrangler.jsonc': '{}\n',
    })
    writeFileSync(join(repo.dir, 'app/wrangler.third.jsonc'), '{}\n')
    repo.run(['add', 'app/wrangler.third.jsonc'])
    assert.deepEqual(judgeDeploy(repo.dir), { passed: 'npm run deploy:test passed on app/ as HEAD holds it' })
    assert.match(repo.run(['diff', '--cached', '--name-only']), /wrangler\.third\.jsonc/)
  } finally {
    repo.done()
  }
})

test('what the deploy’s tests do with git stays with them, though the hook that runs them names the repository pushed from', () => {
  const repo = throwawayRepo('source-check')
  const pushedFrom = () => [repo.run(['log', '--format=%H %s']), repo.run(['config', '--local', '--list'])]
  const script = [
    "import { execFileSync } from 'node:child_process'",
    "import { mkdtempSync, rmSync } from 'node:fs'",
    "const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd })",
    "const own = mkdtempSync('own-')",
    "git(own, 'init', '-q')",
    "for (const cwd of [own, '..']) git(cwd, 'commit', '-q', '--allow-empty', '-m', 'made by a test')",
    'rmSync(own, { recursive: true })',
  ]
  try {
    installModules(repo.dir)
    repo.commit('feat(x): an app', {
      'app/commits.mjs': script.join('\n'),
      'app/package.json': JSON.stringify({ private: true, scripts: { 'deploy:test': 'node commits.mjs' } }),
    })
    const before = pushedFrom()
    process.env.GIT_DIR = join(repo.dir, '.git')
    const verdict = judgeDeploy(repo.dir)
    delete process.env.GIT_DIR
    assert.deepEqual(verdict, { passed: 'npm run deploy:test passed on app/ as HEAD holds it' })
    assert.deepEqual(pushedFrom(), before)
  } finally {
    delete process.env.GIT_DIR
    repo.done()
  }
})

test('without app/node_modules the deploy’s tests stop the push and name the install, rather than passing', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): an app', { 'app/wrangler.jsonc': '{}\n' })
    const verdict = judgeDeploy(repo.dir, { test: () => ({ ok: true }) })
    assert.match(verdict.refused ?? 'passed', /node_modules/)
    assert.match(verdict.detail, /npm --prefix app ci/)
  } finally {
    repo.done()
  }
})

test('a commit without app/ is refused for the deploy’s tests too, not read as a configuration that passed', () => {
  const repo = throwawayRepo('source-check')
  try {
    repo.commit('feat(x): no app', { 'runtime/Cargo.toml': '[workspace]\n' })
    installModules(repo.dir)
    const verdict = judgeDeploy(repo.dir, { test: () => ({ ok: true }) })
    assert.match(verdict.refused ?? 'passed', /app\/ could not be read as HEAD holds it/)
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
