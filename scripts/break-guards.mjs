#!/usr/bin/env node
/**
 * Break each guard of a change once and see its tests turn red (project rule §12: a protection nobody saw fail is a
 * claim). Written by hand in /tmp three times, this script itself was what lied: it read half of vitest's output
 * (`ME-297`), then vitest's title for its count (`ME-299`). So the verdict here is the run's exit code and the count of
 * failed tests in vitest's JSON report, never its words, and three things are asked before a guard is judged:
 * every guard's words are in its file exactly once, the tests pass with nothing broken, and the first guard of the
 * plan, one known to turn red, does.
 *
 * Guards are broken in copies of the working tree, as many at a time as there are lanes, so the tree itself is never
 * edited and a run cut short leaves nothing to put back.
 *
 * USAGE  node scripts/break-guards.mjs <plan.json> [--lanes 3]
 *        The plan is an array of { name, file, find, replace, tests }: `file` from the repository's top, `tests` as
 *        vitest takes them, from `app/`. Exit 1 when a guard's tests stayed green, or nothing could be judged.
 */
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { gitIn } from './git-run.mjs'

/** What `app/`'s tests read: their own folder, the migrations, and the services, programs and server scripts a test opens. */
const FOLDERS = ['app', 'supabase', 'addons', 'runtime', 'infra']
/** Vitest runs its files side by side already: three lanes fill the four cores of the sandbox. */
const LANES = 3

/**
 * @typedef {{ name: string, file: string, find: string, replace: string, tests: string[] }} Guard
 * @typedef {{ exit: number, failed: number, total: number }} Run what a run of the tests came to
 */

/**
 * What a run says of the guard broken under it. Red needs a test that failed: a file that would not load exits 1 too,
 * and has judged nothing.
 *
 * @param {Run} run
 * @returns {'red' | 'green' | 'unread'}
 */
export function verdictOf({ exit, failed, total }) {
  if (failed > 0 && exit !== 0) return 'red'
  return exit === 0 && total > 0 ? 'green' : 'unread'
}

/**
 * Every guard of the plan broken alone, with what its tests said; or why nothing could be judged.
 *
 * @param {Guard[]} plan its first guard is one known to turn red
 * @param {{ root: string, folders?: string[], lanes?: number, runTests?: (copy: string, tests: string[]) => Promise<Run> }} using
 * @returns {Promise<{ results: { name: string, verdict: string }[] } | { stopped: string }>}
 */
export async function breakGuards(plan, { root, folders = FOLDERS, lanes = LANES, runTests = vitestIn }) {
  const [first, ...rest] = plan
  if (!first) return { stopped: 'the plan names no guard' }
  for (const guard of plan) {
    const times = readFileSync(join(root, guard.file), 'utf8').split(guard.find).length - 1
    if (times !== 1) return { stopped: `«${guard.name}»: its words are in ${guard.file} ${times} times, not once` }
  }

  const copies = Array.from({ length: Math.max(1, Math.min(lanes, rest.length)) }, () => copyOf(root, folders))
  try {
    const [copy] = copies
    const whole = verdictOf(await runTests(copy, [...new Set(plan.flatMap((guard) => guard.tests))]))
    if (whole !== 'green') return { stopped: `the tests were ${whole} before anything was broken` }
    const known = await judge(first, copy, runTests)
    if (known.verdict !== 'red') return { stopped: `«${first.name}» is known to turn red and came out ${known.verdict}: the measure is wrong, not the guards` }

    const results = [known]
    const waiting = rest.map((guard, index) => ({ guard, place: index + 1 }))
    await Promise.all(
      copies.map(async (lane) => {
        for (let next = waiting.shift(); next; next = waiting.shift()) results[next.place] = await judge(next.guard, lane, runTests)
      }),
    )
    return { results }
  } finally {
    copies.forEach(discard)
  }
}

/** One guard broken in the copy, its tests run, and the copy made whole again. */
async function judge(guard, copy, runTests) {
  const path = join(copy, guard.file)
  const text = readFileSync(path, 'utf8')
  // split and join: a replacement holding `$&` is words here, never a pattern
  writeFileSync(path, text.split(guard.find).join(guard.replace))
  try {
    return { name: guard.name, verdict: verdictOf(await runTests(copy, guard.tests)) }
  } finally {
    writeFileSync(path, text)
  }
}

/** The working tree's folders, edits and new files included and what git ignores left out, with `app/node_modules` linked. */
function copyOf(root, folders) {
  // listed first: a tree git cannot list leaves no folder behind
  const files = filesOf(root, folders)
  const copy = mkdtempSync(join(tmpdir(), 'broken-'))
  for (const path of files) {
    mkdirSync(dirname(join(copy, path)), { recursive: true })
    copyFileSync(join(root, path), join(copy, path))
  }
  const modules = join(root, 'app/node_modules')
  if (existsSync(modules)) symlinkSync(modules, join(copy, 'app/node_modules'), 'junction')
  return copy
}

function filesOf(root, folders) {
  const listed = gitIn(root)(['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...folders])
  // a file deleted and not yet committed is still listed
  return listed.split('\0').filter((path) => path && existsSync(join(root, path)))
}

/** The link goes first and alone, so removing the copy can never walk into the tree's node_modules. */
function discard(copy) {
  const link = join(copy, 'app/node_modules')
  if (existsSync(link)) unlinkSync(link)
  rmSync(copy, { recursive: true, force: true })
}

/** Vitest on these tests in the copy, read from its JSON report. */
function vitestIn(copy, tests) {
  const report = join(copy, 'report.json')
  rmSync(report, { force: true })
  return new Promise((done, broke) => {
    // vitest by its own file: `npx` is a script node cannot spawn on Windows
    const run = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...tests, '--reporter=json', `--outputFile=${report}`], {
      cwd: join(copy, 'app'),
      stdio: 'ignore',
    })
    run.on('error', broke)
    run.on('close', (code) => {
      const said = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : { numFailedTests: 0, numTotalTests: 0 }
      done({ exit: code ?? 1, failed: said.numFailedTests, total: said.numTotalTests })
    })
  })
}

async function main([planPath, flag, lanes]) {
  if (!planPath) throw new Error('USAGE  node scripts/break-guards.mjs <plan.json> [--lanes 3]')
  const plan = JSON.parse(readFileSync(planPath, 'utf8'))
  const answer = await breakGuards(plan, { root: resolve(dirname(fileURLToPath(import.meta.url)), '..'), lanes: flag === '--lanes' ? Number(lanes) : LANES })
  if ('stopped' in answer) {
    console.error(`✖ nothing was judged: ${answer.stopped}`)
    return 1
  }
  for (const { name, verdict } of answer.results) console.log(`${verdict === 'red' ? '✓' : '✖'} ${verdict.padEnd(6)} ${name}`)
  const unseen = answer.results.filter(({ verdict }) => verdict !== 'red')
  console.log(`${answer.results.length - unseen.length} of ${answer.results.length} guards turned their tests red`)
  return unseen.length ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
