#!/usr/bin/env node
/**
 * rustfmt, clippy and the tests on `runtime/`, and the TypeScript check and the deploy's own tests on `app/`, on what
 * the push sends (W-235, W-217, W-261).
 *
 * Two of this branch's pushes left a check red that only a writer's memory ran: a Rust line unformatted for four
 * commits (`ME-267`) and a commit whose types failed in two tests, which vitest does not check (`ME-269`); and no gate
 * ran the Rust tests at all (`W-217`). A Wrangler setting nobody had written a rule for waited two days, on three
 * branches, for a Deploy to refuse it (`BUG-67`). Each check runs on its folder as HEAD holds it, unpacked apart from
 * the working tree (`exportCommitted`), so an edit not committed can neither pass a broken commit nor stop a sound one,
 * and generated files the tree keeps (`.next/types`, `next-env.d.ts`) are absent there as they are on the Deploy's
 * runner. The Rust checks and the deploy's tests read files beside their folder, so their copy holds the whole commit:
 * one of `runtime/` alone could not be compiled, and refused every push that changed it. A check runs only for a branch
 * whose commits since main touched what it reads; a tool missing or a folder unread stops the push, since a gate that
 * could not run has checked nothing.
 *
 * The TypeScript check is the one `npm run typecheck` names, run in the copy with the tree's `app/node_modules` linked
 * in: about 26 seconds on 2026-12-21, against 8 in the tree, whose incremental cache the copy cannot use. The Rust
 * checks are the three `npm run runtime:test` names, built in a folder of the gate's own, `runtime/target/source-check`,
 * never the tree's: cargo names a workspace crate's build by its path inside the workspace and judges it by file times,
 * so a shared folder let the tree's tests run a binary built from a copy, and a copy's run a binary built from another
 * commit (`ME-290`). The copy's files are dated when unpacked, so the gate's own builds of the workspace's crates are
 * always made again, from what HEAD holds, and only the dependencies are kept: about 15 seconds on 2026-12-21, 26 the
 * first time a machine builds them (1.1 GB kept), against 14 for `npm run runtime:test` in the tree. A tree that passed
 * is remembered in git's own folder, by its hash and those of the files outside it that it was built from, so a push that
 * changed none of them (the commit that writes a row's hash) does not wait for it again; one that failed is never
 * remembered.
 *
 * The deploy's tests are `npm run deploy:test`: what the development Worker may not share with production, what a
 * bundle may not carry, and how a release for our own server is packed, tried and put in place. They ended in about a
 * second on 2026-12-22 and in about twelve on 2026-12-25, so no pass of theirs is remembered.
 *
 * USAGE  node scripts/source-check.mjs            the pre-push hook: the checks the branch needs; exit 1 stops the push
 *        node scripts/source-check.mjs --always   every check whatever the branch changed (npm run source:check)
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { withoutGit } from '../app/scripts/git-env.mjs'
import { attempt, exportCommitted, gitIn, reasonOf } from './git-run.mjs'
import { readBranch } from './skill-gate.mjs'

const APP = 'app'
const RUNTIME = 'runtime'
/**
 * What the crates of `runtime/` are built from outside it: the media stack an agent lays down is held to the add-on's
 * own Compose file, and the program a new host is told to run to the script that names the site's own. One changed asks
 * the Rust checks again, and no pass is remembered over it.
 */
const RUST_OUTSIDE = ['addons/media/compose.yaml', 'app/scripts/agent-programs.mjs']
/** What `tsc` reads under `app/`: sources, declarations, and the JSON it imports or is configured by. */
const TYPES_INPUT = /^app\/.+\.(?:[cm]?ts|tsx|jsonc?)$/
/**
 * What `npm run deploy:test` judges, so a branch that touched one of these runs it: the workflow whose shares and waits
 * it checks, the one that turns production's settings and the watch over what the repository pins; the packages with
 * the commands they are held to; the scripts that put the app, Vault and the provider's gateway on a server with the
 * calls the gateway makes, which its users are held to; what Docker is told there, and the sign-in mails with the
 * database stack that sends them; the scripts under test, the lint rules one of them breaks on purpose, the front of
 * our own server's release with the modules that are its own, and the system a customer's server runs; and wherever one
 * may appear, a Wrangler file, a file that pins an image or a crate, and a suite of Python's. The modules the front
 * shares with the app are the TypeScript check's here, and the Deploy runs these tests over every commit. What it reads
 * needs no list: its copy holds everything HEAD holds.
 */
const DEPLOY_INPUT = [
  /^\.github\/(?:dependabot|workflows\/(?:deploy|switch))\.yml$/,
  /^(?:app\/)?package(?:-lock)?\.json$/,
  /^infra\/(?:api|host|database\/(?:mail|stack))\//,
  /^runtime\/(?:[^/]+\/(?:deploy\/|tests\/[^/]+\.test\.mjs$)|provider\/src\/contabo\.rs$)/,
  /^app\/(?:\.eslintrc\.json$|scripts\/|origin\/|src\/lib\/origin\/)/,
  /(?:^|\/)(?:wrangler[^/]*\.(?:jsonc?|toml)|Dockerfile|compose[^/]*\.ya?ml|Cargo\.lock|test_[^/]+\.py)$/,
]
/** The hash of the last tree of `app/` the TypeScript check passed, in git's own folder (`git rev-parse --git-path`). */
const TYPES_PASSED = 'uwu-types-passed'
/** The hash of the last tree of `runtime/` that rustfmt, clippy and the tests all passed, with what it was built from outside it. */
const RUST_PASSED = 'uwu-runtime-passed'
/** What a check may print before it is cut: tsc names every error, and a branch may break hundreds. */
const TOOL_OUTPUT_MAX = 64 * 1024 * 1024
/** How long clippy or the tests may take before the push stops: a test that hangs must not hang the push with it. */
const CARGO_TIME_MAX_MS = 20 * 60 * 1000

/** The arguments of `cargo fmt` that check a workspace's every crate and write nothing. */
export const RUSTFMT_ARGS = (workspace) => ['fmt', '--manifest-path', join(workspace, 'Cargo.toml'), '--all', '--check']
/** The arguments of `cargo clippy` that deny every warning on every target and every feature, the journal's too. */
export const CLIPPY_ARGS = (workspace) => [
  'clippy',
  '--locked',
  '--manifest-path',
  join(workspace, 'Cargo.toml'),
  '--all-targets',
  '--all-features',
  '--',
  '-D',
  'warnings',
]
/** The arguments of `cargo test` that run every crate's tests, the command client's with them. */
export const RUST_TEST_ARGS = (workspace) => [
  'test',
  '--locked',
  '--manifest-path',
  join(workspace, 'Cargo.toml'),
  '--features',
  'uwu-ops/command',
]

/** What a refused Rust check asks of the writer when its fix is theirs to find. */
const FIX_AND_PUSH = '← fix it, commit, and push again; npm run runtime:test reads the tree, this read HEAD'
/** The Rust checks in the order they run, the cheapest first; the first to refuse stops the rest. */
const RUST_STEPS = [
  {
    check: 'format',
    refused: `rustfmt refused ${RUNTIME}/ as HEAD holds it`,
    fix: `← cargo fmt --manifest-path ${RUNTIME}/Cargo.toml --all, then commit`,
  },
  { check: 'lint', refused: `clippy refused ${RUNTIME}/ as HEAD holds it`, fix: FIX_AND_PUSH },
  { check: 'test', refused: `the Rust tests failed on ${RUNTIME}/ as HEAD holds it`, fix: FIX_AND_PUSH },
]

/**
 * The checks a branch needs, from its commits since main as `readBranch` read them; or why it could not be read and
 * the fix, which stops the push (W-226).
 *
 * @param {{ commits: { files: string[] }[] } | { unread: string, fix: string }} branch
 * @returns {{ rust: boolean, types: boolean, deploy: boolean } | { unread: string, fix: string }}
 */
export function checksFor(branch) {
  if ('unread' in branch) return branch
  const paths = branch.commits.flatMap((commit) => commit.files)
  return {
    rust: paths.some((path) => path.startsWith(`${RUNTIME}/`) || RUST_OUTSIDE.includes(path)),
    types: paths.some((path) => TYPES_INPUT.test(path)),
    deploy: paths.some((path) => DEPLOY_INPUT.some((judged) => judged.test(path))),
  }
}

/**
 * `work`'s answer on `folder` as HEAD holds it, in a copy whose `node_modules` is the tree's own, linked; the copy and
 * its link are gone when it returns or throws, and what the link points to is never touched.
 *
 * @template T
 * @param {string} root the repository's top directory
 * @param {string} folder a folder of the repository
 * @param {(copy: string) => T} work handed the copied folder
 * @param {{ whole?: boolean }} [holding] `whole`: the copy holds the rest of the repository too, for work that reads it
 * @returns {T}
 */
export function withCommitted(root, folder, work, { whole = false } = {}) {
  const copy = exportCommitted(root, ...(whole ? [] : [folder]))
  const modules = join(root, folder, 'node_modules')
  const link = join(copy, folder, 'node_modules')
  let linked = false
  try {
    if (existsSync(modules)) {
      // A junction on Windows, where a link to a folder needs no privilege only as one; elsewhere the type is ignored.
      symlinkSync(modules, link, 'junction')
      linked = true
    }
    return work(join(copy, folder))
  } finally {
    // The link goes first and alone, so removing the copy can never walk into the tree's node_modules.
    if (linked) unlinkSync(link)
    rmSync(copy, { recursive: true, force: true })
  }
}

/**
 * The TypeScript check on `app/` as HEAD holds it: `{ passed }` with what it did, or `{ refused, detail }`.
 *
 * @param {string} root the repository's top directory
 * @param {{ run?: (args: string[]) => string, typecheck?: (app: string) => { ok: true } | { ok: false, why: string } }} [using]
 */
export function judgeTypes(root, { run = gitIn(root), typecheck = typecheckIn } = {}) {
  const tree = treeOf(root, run, APP, TYPES_PASSED)
  if ('refused' in tree) return tree
  if (tree.remembered) {
    return { passed: `the TypeScript check already passed on this tree of ${APP}/ (${tree.hash.slice(0, 7)})` }
  }
  if (!hasModules(root)) return withoutModules('the TypeScript check')
  let answer
  try {
    answer = withCommitted(root, APP, typecheck)
  } catch (error) {
    return unreadFolder(APP, String(error?.message ?? error))
  }
  if (!answer.ok) {
    return {
      refused: `the TypeScript check failed on ${APP}/ as HEAD holds it`,
      detail: `${answer.why}\n← fix it, commit, and push again; npm run typecheck reads the tree, this read HEAD`,
    }
  }
  tree.remember()
  return { passed: `the TypeScript check passed on ${APP}/ as HEAD holds it (${tree.hash.slice(0, 7)})` }
}

/**
 * The deploy's own tests on `app/` as HEAD holds it: `{ passed }`, or `{ refused, detail }`.
 *
 * @param {string} root the repository's top directory
 * @param {{ test?: (app: string) => { ok: true } | { ok: false, why: string } }} [using]
 */
export function judgeDeploy(root, { test = deployTestsIn(root) } = {}) {
  if (!hasModules(root)) return withoutModules('npm run deploy:test')
  let answer
  try {
    answer = withCommitted(root, APP, test, { whole: true })
  } catch (error) {
    return unreadFolder(APP, String(error?.message ?? error))
  }
  if (answer.ok) return { passed: `npm run deploy:test passed on ${APP}/ as HEAD holds it` }
  return {
    refused: `npm run deploy:test failed on ${APP}/ as HEAD holds it`,
    detail: `${answer.why}\n← fix it, commit, and push again; npm --prefix ${APP} run deploy:test reads the tree`,
  }
}

/**
 * rustfmt, clippy and the tests on `runtime/` as HEAD holds it, in that order, the first to refuse stopping the rest:
 * `{ passed }`, or `{ refused, detail }`.
 *
 * @param {string} root the repository's top directory
 * @param {{
 *   run?: (args: string[]) => string,
 *   format?: (workspace: string) => { ok: true } | { ok: false, why: string },
 *   lint?: (workspace: string) => { ok: true } | { ok: false, why: string },
 *   test?: (workspace: string) => { ok: true } | { ok: false, why: string },
 * }} [using]
 */
export function judgeRust(root, { run = gitIn(root), format = rustfmtIn, lint = clippyIn(root), test = testsIn(root) } = {}) {
  const tree = treeOf(root, run, RUNTIME, RUST_PASSED, RUST_OUTSIDE)
  if ('refused' in tree) return tree
  if (tree.remembered) {
    return { passed: `rustfmt, clippy and the Rust tests already passed on this tree of ${RUNTIME}/ (${tree.hash.slice(0, 7)})` }
  }
  const checks = { format, lint, test }
  let refusal
  try {
    refusal = withCommitted(root, RUNTIME, (workspace) => firstRefusal(RUST_STEPS, checks, workspace), { whole: true })
  } catch (error) {
    return unreadFolder(RUNTIME, String(error?.message ?? error))
  }
  if (refusal) return refusal
  tree.remember()
  return { passed: `rustfmt, clippy and the Rust tests passed on ${RUNTIME}/ as HEAD holds it (${tree.hash.slice(0, 7)})` }
}

/** The first step whose check refuses the workspace, as the push's refusal; null when every one passed. */
function firstRefusal(steps, checks, workspace) {
  for (const step of steps) {
    const answer = checks[step.check](workspace)
    if (!answer.ok) return { refused: step.refused, detail: `${answer.why}\n${step.fix}` }
  }
  return null
}

/**
 * The folder's tree as HEAD holds it, whether it already passed with these words in the files `outside` it, and
 * `remember`, which writes down that it did; or why git could not say, which stops the push.
 */
function treeOf(root, run, folder, memoName, outside = []) {
  const tree = attempt(run, ['rev-parse', `HEAD:${folder}`])
  if ('error' in tree) return unreadFolder(folder, `git: ${reasonOf(tree.error)}`)
  // ls-tree with no path named answers the top directory, and one that HEAD does not hold is left out, never refused
  const beside = outside.length === 0 ? { out: '' } : attempt(run, ['ls-tree', 'HEAD', '--', ...outside])
  if ('error' in beside) return unreadFolder(folder, `git: ${reasonOf(beside.error)}`)
  const memo = attempt(run, ['rev-parse', '--git-path', memoName])
  if ('error' in memo) return unreadFolder(folder, `git: ${reasonOf(memo.error)}`)

  const passedFile = resolve(root, memo.out)
  const judged = `${tree.out}\n${beside.out}`.trim()
  return {
    hash: tree.out,
    remembered: existsSync(passedFile) && readFileSync(passedFile, 'utf8').trim() === judged,
    remember: () => writeFileSync(passedFile, `${judged}\n`),
  }
}

const unreadFolder = (folder, detail) => ({ refused: `${folder}/ could not be read as HEAD holds it`, detail })

const hasModules = (root) => existsSync(join(root, APP, 'node_modules'))

const withoutModules = (named) => ({
  refused: `${named} needs ${APP}/node_modules, and this checkout has none`,
  detail: `← npm --prefix ${APP} ci`,
})

/** `npm run typecheck` in the copied `app/`. */
function typecheckIn(app) {
  console.log(`  the TypeScript check on ${APP}/ as HEAD holds it, about half a minute…`)
  return npmIn(app, 'typecheck', process.env)
}

/**
 * `npm run deploy:test` in the copied `app/`. Its tests ask git which files the repository holds, so the copy is made a
 * repository: its index names what HEAD holds, a file only staged is not counted, and it borrows this one's objects.
 * What a test writes with git stays in the copy and goes with it: nothing here says which repository is pushed from.
 */
function deployTestsIn(root) {
  return (app) => {
    const pushed = gitIn(root)
    const tree = pushed(['rev-parse', 'HEAD^{tree}'])
    const objects = pushed(['rev-parse', '--path-format=absolute', '--git-path', 'objects'])

    const env = withoutGit(process.env)
    const copy = dirname(app)
    const git = (...args) => execFileSync('git', args, { cwd: copy, env, stdio: 'pipe' })
    git('init', '--quiet')
    writeFileSync(join(copy, '.git', 'objects', 'info', 'alternates'), `${objects}\n`)
    git('read-tree', tree)
    return npmIn(app, 'deploy:test', env)
  }
}

/** One of `app/`'s scripts, run in its copy; what it printed is shown only when it fails. */
function npmIn(app, script, env) {
  const options = { cwd: app, encoding: 'utf8', maxBuffer: TOOL_OUTPUT_MAX, env }
  // npm is npm.cmd on Windows, which only a shell runs; the scripts are named in this file, never handed in.
  const answer =
    process.platform === 'win32'
      ? spawnSync(`npm run ${script}`, { ...options, shell: true })
      : spawnSync('npm', ['run', script], options)
  return toolAnswer(answer, `npm run ${script}`)
}

/** `cargo fmt --check` on the copied workspace; its diff is shown only when it fails. */
function rustfmtIn(workspace) {
  const answer = spawnSync('cargo', RUSTFMT_ARGS(workspace), { encoding: 'utf8', maxBuffer: TOOL_OUTPUT_MAX })
  return toolAnswer(answer, 'cargo fmt --check')
}

/** `cargo clippy` on the copied workspace, built in the gate's own folder (`cargoOptions`). */
function clippyIn(root) {
  return (workspace) => {
    console.log(`  clippy and the Rust tests on ${RUNTIME}/ as HEAD holds it, about 15 seconds, longer the first time…`)
    return cargoIn(root, CLIPPY_ARGS(workspace), 'cargo clippy')
  }
}

/** `cargo test` on the copied workspace, built in the gate's own folder (`cargoOptions`). */
function testsIn(root) {
  return (workspace) => cargoIn(root, RUST_TEST_ARGS(workspace), 'cargo test')
}

/**
 * How clippy and the tests are started: building in the gate's own folder, its target and its build folder both, whatever
 * the writer named for the tree, so no build of the tree stands for the commit's or the other way round; and stopped
 * once they outlast `CARGO_TIME_MAX_MS`.
 *
 * @param {string} root the repository's top directory
 * @param {Record<string, string | undefined>} env the environment the writer pushed from
 */
export function cargoOptions(root, env) {
  const builds = join(root, RUNTIME, 'target', 'source-check')
  return {
    encoding: 'utf8',
    maxBuffer: TOOL_OUTPUT_MAX,
    timeout: CARGO_TIME_MAX_MS,
    env: { ...env, CARGO_TARGET_DIR: builds, CARGO_BUILD_BUILD_DIR: builds },
  }
}

/** A cargo command on the copied workspace; what cargo printed is shown only when it fails. */
function cargoIn(root, args, named) {
  return toolAnswer(spawnSync('cargo', args, cargoOptions(root, process.env)), named)
}

/** A tool's exit read as a check's answer: a tool that could not start, or ended otherwise than 0, fails it. */
function toolAnswer(answer, named) {
  if (answer.error) return { ok: false, why: `${named} did not run to its end: ${answer.error.code ?? answer.error.message}` }
  if (answer.status === 0) return { ok: true }
  const said = `${answer.stdout ?? ''}${answer.stderr ?? ''}`.trim()
  return { ok: false, why: `${said}\n${named} exited ${answer.status ?? answer.signal}` }
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const all = { rust: true, types: true, deploy: true }
  const needs = process.argv.includes('--always') ? all : checksFor(readBranch(gitIn(root)))
  if ('unread' in needs) {
    console.error(`\n  ✖ source checks: the branch could not be read\n\n    ${needs.unread}.\n    ← ${needs.fix}\n`)
    process.exitCode = 1
    return
  }
  const verdicts = [
    needs.deploy && judgeDeploy(root),
    needs.rust && judgeRust(root),
    needs.types && judgeTypes(root),
  ].filter(Boolean)
  for (const verdict of verdicts) {
    if ('passed' in verdict) console.log(`  ${verdict.passed}`)
    else {
      console.error(`\n  ✖ ${verdict.refused}\n\n    ${verdict.detail.split('\n').join('\n    ')}\n`)
      process.exitCode = 1
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
