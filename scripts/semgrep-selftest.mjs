#!/usr/bin/env node
/**
 * Prove the custom Semgrep rules still work.
 *
 * WHY THIS EXISTS
 * ---------------
 * A Semgrep rule can stop matching and take nothing down with it: the scan
 * still exits 0, still prints "Rules run: 7", still says "✅ completed". The
 * only visible difference is a smaller number, and a smaller number is what
 * everyone is hoping for. During the session that wrote these rules, one
 * exclusion silently blinded `no-secret-in-console` to
 * `console.log('N8N_API_KEY=' + decrypt(...))` — a live credential print — and
 * the run reported success while doing so.
 *
 * So the rules get a test, like any other logic. Each fixture in
 * `.semgrep/selftest/` marks the lines that MUST produce a finding; every other
 * line MUST produce none. Both directions fail loudly.
 *
 * WHY THE FIXTURES ARE COPIED INSTEAD OF SCANNED WHERE THEY LIE
 * ------------------------------------------------------------
 * The rules are scoped with `paths.include` (`n8n/**`, `app/src/**`,
 * `scripts/**`). A fixture sitting in `.semgrep/` is out of scope, so scanning
 * it would prove nothing about the rule as it actually runs. The fixtures are
 * therefore copied to real paths for the duration of the run and removed in a
 * `finally`, so an interrupted run cannot leave them behind.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const RULES = '.semgrep/rules.yml'
const MARKER = /^\s*\/\/\s*SEMGREP-EXPECT:\s*(\S+)\s*$/
const IS_COMMENT_OR_BLANK = (line) => /^\s*$/.test(line) || /^\s*(\/\/|\/\*|\*)/.test(line)

/** Fixture → the real path it must be scanned at for `paths.include` to apply. */
const FIXTURES = [
  { fixture: '.semgrep/selftest/n8n.fixture', target: 'n8n/__semgrep-selftest__.mjs' },
  { fixture: '.semgrep/selftest/scripts.fixture', target: 'scripts/__semgrep-selftest__.mjs' },
  { fixture: '.semgrep/selftest/app.fixture', target: 'app/src/__semgrep-selftest__.ts' },
]

/**
 * Read the `SEMGREP-EXPECT` markers out of a fixture.
 * A marker applies to the next line that is neither blank nor a comment, so the
 * expectation sits next to the code it describes rather than in a table that
 * drifts away from it.
 *
 * @param {string} text fixture contents
 * @returns {Map<number, string>} 1-based line number → expected rule id
 */
function parseExpectations(text) {
  const lines = text.split(/\r?\n/)
  const expectations = new Map()
  for (let i = 0; i < lines.length; i += 1) {
    const marker = MARKER.exec(lines[i])
    if (!marker) continue
    let target = i + 1
    while (target < lines.length && IS_COMMENT_OR_BLANK(lines[target])) target += 1
    if (target >= lines.length) {
      throw new Error(`marker on line ${i + 1} has no code line after it`)
    }
    expectations.set(target + 1, marker[1])
  }
  return expectations
}

/** Semgrep prefixes ids with the config path; only the last segment is the id. */
const shortId = (checkId) => String(checkId).split('.').pop()

/**
 * `SEMGREP_CMD` is split on whitespace so it can carry a launcher, not just a
 * binary. Semgrep publishes no native Windows build, so a Windows developer
 * runs it through WSL:
 *   SEMGREP_CMD="wsl /home/<user>/.local/bin/semgrep" node scripts/semgrep-selftest.mjs
 * `wsl.exe` translates the working directory to `/mnt/...` on its own, so the
 * relative config and target paths below keep working unchanged.
 */
function runSemgrep(targets) {
  const [cmd, ...prefix] = (process.env.SEMGREP_CMD || 'semgrep').split(/\s+/).filter(Boolean)
  const args = [
    ...prefix,
    'scan',
    '--config',
    RULES,
    '--metrics=off',
    '--no-git-ignore',
    '--json',
    ...targets,
  ]
  const run = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (run.error && run.error.code === 'ENOENT') return { missing: true }
  if (!run.stdout) {
    throw new Error(`semgrep produced no output.\n${run.stderr || '(no stderr)'}`)
  }
  return { report: JSON.parse(run.stdout) }
}

/**
 * ⚠️ THIS FUNCTION MUST NEVER CALL `process.exit()`.
 * `process.exit()` terminates immediately and does NOT run `finally`, so the
 * first failing version of this script left its planted fixtures sitting in
 * `n8n/`, `scripts/` and `app/src/` — where the next repository-wide scan
 * happily picked them up as real findings. A cleanup you skip on the failure
 * path is a cleanup that only ever runs when it was not needed. Return an exit
 * code; the caller exits after the `finally` has run.
 *
 * @returns {number} process exit code
 */
function main() {
  const planted = []
  try {
    const expected = new Map() // "path:line" → rule id
    for (const { fixture, target } of FIXTURES) {
      const text = readFileSync(join(ROOT, fixture), 'utf8')
      const full = join(ROOT, target)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, text)
      planted.push(full)
      for (const [line, rule] of parseExpectations(text)) {
        expected.set(`${target}:${line}`, rule)
      }
    }

    const { missing, report } = runSemgrep(FIXTURES.map((f) => f.target))
    if (missing) {
      // A skip is only acceptable where it is impossible to run. CI sets
      // SEMGREP_REQUIRED=1, so the gate can never quietly become a no-op there.
      const message = 'semgrep is not installed — self-test SKIPPED (no native Windows build; use WSL or CI)'
      if (process.env.SEMGREP_REQUIRED === '1') {
        console.error(`FAIL: ${message}, but SEMGREP_REQUIRED=1`)
        return 1
      }
      console.warn(`SKIPPED: ${message}`)
      return 0
    }

    if (report.errors?.length) {
      console.error('FAIL: semgrep reported scan errors — a rule that cannot run is a check that did not happen:')
      for (const e of report.errors) console.error(`  ${e.level ?? '?'} ${(e.message ?? '').split('\n')[0]}`)
      return 1
    }

    const actual = new Map()
    for (const r of report.results ?? []) {
      actual.set(`${String(r.path).replace(/\\/g, '/')}:${r.start.line}`, shortId(r.check_id))
    }

    const missed = [...expected].filter(([k, v]) => actual.get(k) !== v)
    const unexpected = [...actual].filter(([k]) => !expected.has(k))

    for (const [where, rule] of missed) {
      const got = actual.get(where)
      console.error(`FAIL  ${where}  expected ${rule}, got ${got ?? 'NOTHING — the rule went blind'}`)
    }
    for (const [where, rule] of unexpected) {
      console.error(`FAIL  ${where}  unexpected ${rule} — this line is a negative control`)
    }

    if (missed.length || unexpected.length) {
      console.error(`\n${missed.length} missed, ${unexpected.length} unexpected.`)
      return 1
    }

    console.log(`semgrep self-test OK — ${expected.size} expectations met, ${actual.size} findings, no false positives.`)
    return 0
  } finally {
    for (const file of planted) if (existsSync(file)) rmSync(file, { force: true })
  }
}

process.exit(main())
