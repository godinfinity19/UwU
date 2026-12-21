#!/usr/bin/env node
/**
 * rustfmt on `runtime/` and the TypeScript check on `app/`, on what the push sends (W-235).
 *
 * Two of this branch's pushes left a check red that only a writer's memory ran: a Rust line unformatted for four
 * commits (`ME-267`) and a commit whose types failed in two tests, which vitest does not check (`ME-269`). Each check
 * runs on its folder as HEAD holds it, unpacked apart from the working tree (`exportCommitted`), so an edit not
 * committed can neither pass a broken commit nor stop a sound one, and generated files the tree keeps (`.next/types`,
 * `next-env.d.ts`) are absent there as they are on the Deploy's runner. A check runs only for a branch whose commits
 * since main touched what it reads; a tool missing or a folder unread stops the push, since a gate that could not run
 * has checked nothing.
 *
 * The TypeScript check is the one `npm run typecheck` names, run in the copy with the tree's `app/node_modules` linked
 * in: about 26 seconds on 2026-12-21, against 8 in the tree, whose incremental cache the copy cannot use. A tree of
 * `app/` that passed is remembered by its hash in git's own folder, so a push that changed nothing there (the commit
 * that writes a row's hash) does not wait for it again; one that failed is never remembered.
 *
 * USAGE  node scripts/source-check.mjs            the pre-push hook: the checks the branch needs; exit 1 stops the push
 *        node scripts/source-check.mjs --always   both checks whatever the branch changed (npm run source:check)
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { attempt, exportCommitted, gitIn, reasonOf } from './git-run.mjs'
import { readBranch } from './skill-gate.mjs'

const APP = 'app'
const RUNTIME = 'runtime'
/** What `tsc` reads under `app/`: sources, declarations, and the JSON it imports or is configured by. */
const TYPES_INPUT = /^app\/.+\.(?:[cm]?ts|tsx|jsonc?)$/
/** The hash of the last tree of `app/` the TypeScript check passed, in git's own folder (`git rev-parse --git-path`). */
const TYPES_PASSED = 'uwu-types-passed'
/** What a check may print before it is cut: tsc names every error, and a branch may break hundreds. */
const TOOL_OUTPUT_MAX = 64 * 1024 * 1024

/** The arguments of `cargo fmt` that check a workspace's every crate and write nothing. */
export const RUSTFMT_ARGS = (workspace) => ['fmt', '--manifest-path', join(workspace, 'Cargo.toml'), '--all', '--check']

/**
 * The checks a branch needs, from its commits since main as `readBranch` read them; or why it could not be read and
 * the fix, which stops the push (W-226).
 *
 * @param {{ commits: { files: string[] }[] } | { unread: string, fix: string }} branch
 * @returns {{ rust: boolean, types: boolean } | { unread: string, fix: string }}
 */
export function checksFor(branch) {
  if ('unread' in branch) return branch
  const paths = branch.commits.flatMap((commit) => commit.files)
  return {
    rust: paths.some((path) => path.startsWith(`${RUNTIME}/`)),
    types: paths.some((path) => TYPES_INPUT.test(path)),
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
 * @returns {T}
 */
export function withCommitted(root, folder, work) {
  const copy = exportCommitted(root, folder)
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
  const tree = attempt(run, ['rev-parse', `HEAD:${APP}`])
  if ('error' in tree) return unreadFolder(APP, `git: ${reasonOf(tree.error)}`)
  const memo = attempt(run, ['rev-parse', '--git-path', TYPES_PASSED])
  if ('error' in memo) return unreadFolder(APP, `git: ${reasonOf(memo.error)}`)
  const passedFile = resolve(root, memo.out)
  if (existsSync(passedFile) && readFileSync(passedFile, 'utf8').trim() === tree.out) {
    return { passed: `the TypeScript check already passed on this tree of ${APP}/ (${tree.out.slice(0, 7)})` }
  }
  if (!existsSync(join(root, APP, 'node_modules'))) {
    return {
      refused: `the TypeScript check needs ${APP}/node_modules, and this checkout has none`,
      detail: `← npm --prefix ${APP} ci`,
    }
  }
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
  writeFileSync(passedFile, `${tree.out}\n`)
  return { passed: `the TypeScript check passed on ${APP}/ as HEAD holds it (${tree.out.slice(0, 7)})` }
}

/**
 * rustfmt on `runtime/` as HEAD holds it: `{ passed }`, or `{ refused, detail }`.
 *
 * @param {string} root the repository's top directory
 * @param {{ format?: (workspace: string) => { ok: true } | { ok: false, why: string } }} [using]
 */
export function judgeRust(root, { format = rustfmtIn } = {}) {
  let answer
  try {
    answer = withCommitted(root, RUNTIME, format)
  } catch (error) {
    return unreadFolder(RUNTIME, String(error?.message ?? error))
  }
  if (!answer.ok) {
    return {
      refused: `rustfmt refused ${RUNTIME}/ as HEAD holds it`,
      detail: `${answer.why}\n← cargo fmt --manifest-path ${RUNTIME}/Cargo.toml --all, then commit`,
    }
  }
  return { passed: `rustfmt passed on ${RUNTIME}/ as HEAD holds it` }
}

const unreadFolder = (folder, detail) => ({ refused: `${folder}/ could not be read as HEAD holds it`, detail })

/** `npm run typecheck` in the copied `app/`; what it printed is shown only when it fails. */
function typecheckIn(app) {
  console.log(`  the TypeScript check on ${APP}/ as HEAD holds it, about half a minute…`)
  // npm is npm.cmd on Windows, which only a shell runs; the command is fixed, so the shell is handed nothing to read.
  const answer =
    process.platform === 'win32'
      ? spawnSync('npm run typecheck', { cwd: app, encoding: 'utf8', maxBuffer: TOOL_OUTPUT_MAX, shell: true })
      : spawnSync('npm', ['run', 'typecheck'], { cwd: app, encoding: 'utf8', maxBuffer: TOOL_OUTPUT_MAX })
  return toolAnswer(answer, 'npm run typecheck')
}

/** `cargo fmt --check` on the copied workspace; its diff is shown only when it fails. */
function rustfmtIn(workspace) {
  const answer = spawnSync('cargo', RUSTFMT_ARGS(workspace), { encoding: 'utf8', maxBuffer: TOOL_OUTPUT_MAX })
  return toolAnswer(answer, 'cargo fmt --check')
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
  const needs = process.argv.includes('--always') ? { rust: true, types: true } : checksFor(readBranch(gitIn(root)))
  if ('unread' in needs) {
    console.error(`\n  ✖ source checks: the branch could not be read\n\n    ${needs.unread}.\n    ← ${needs.fix}\n`)
    process.exitCode = 1
    return
  }
  const verdicts = [needs.rust && judgeRust(root), needs.types && judgeTypes(root)].filter(Boolean)
  for (const verdict of verdicts) {
    if ('passed' in verdict) console.log(`  ${verdict.passed}`)
    else {
      console.error(`\n  ✖ ${verdict.refused}\n\n    ${verdict.detail.split('\n').join('\n    ')}\n`)
      process.exitCode = 1
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
