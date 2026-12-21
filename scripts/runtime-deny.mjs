#!/usr/bin/env node
/**
 * cargo-deny on the Rust workspace's lock, before the push of a branch that changed `runtime/` (W-224, ADR-187).
 *
 * The lock names every crate a host will run. cargo-deny measures it against RustSec (a vulnerability, an unsound or
 * unmaintained crate, a yanked version), the licences `runtime/deny.toml` allows and the one registry it trusts, and
 * fetches the advisories on every run: a crate that was clean when it was locked and has an advisory today stops the
 * next push of the branch. A branch that never touched `runtime/` since main pushes without a Rust toolchain; one that
 * did needs this exact cargo-deny, and a missing one stops the push, because a gate that could not run has checked
 * nothing.
 *
 * cargo-deny does not know when a version was published, so the project's rule since `SEC-32` (no crate younger than
 * two weeks, a security fix excepted) is read here from the crates.io index, the publish time cargo's registry
 * documentation names `pubtime`.
 *
 * USAGE  node scripts/runtime-deny.mjs            the pre-push hook: a branch that changed runtime/; exit 1 stops the push
 *        node scripts/runtime-deny.mjs --always   the same checks whatever the branch changed (npm run runtime:deny)
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { gitIn } from './git-run.mjs'
import { readBranch } from './skill-gate.mjs'

const RUNTIME = 'runtime'
const DENY_VERSION = '0.22.3'
/** `runtime/` as a tar of its committed files was 0.3 MB on 2026-12-21. */
const ARCHIVE_MAX = 64 * 1024 * 1024
const CRATES_IO = 'registry+https://github.com/rust-lang/crates.io-index'
/** crates.io's sparse index, the one cargo reads (`sparse+https://index.crates.io/`). */
const INDEX = 'https://index.crates.io/'
/** syn's file, the largest the lock names, was 0.4 MB on 2026-12-21; an answer past this is not an index file. */
const INDEX_FILE_MAX = 8 * 1024 * 1024
const INDEX_WAIT_MS = 15_000
/** Index files read at once: about a hundred names, each a small file from a CDN. */
const INDEX_LANES = 8
const YOUNGEST_DAYS = 14
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The young versions let in because they fix an advisory, `SEC-32`'s exception: `{ crate, version, advisory }`, the
 * advisory's id as RustSec writes it. A line leaves once its version is two weeks old.
 */
const SECURITY_FIXES = []

/** The cargo-deny the configuration was written against, built from its own lock. */
export const DENY_INSTALL = `cargo install --locked cargo-deny --version ${DENY_VERSION}`

/**
 * Every check a workspace's `deny.toml` names, on its lock as it is (`--locked`); errors only, so a duplicate crate
 * stays quiet.
 *
 * @param {string} workspace the directory holding the workspace's `Cargo.toml`, `Cargo.lock` and `deny.toml`
 */
export function denyCheck(workspace) {
  return [
    'deny',
    '--manifest-path',
    join(workspace, 'Cargo.toml'),
    '--config',
    join(workspace, 'deny.toml'),
    '--locked',
    '--log-level',
    'error',
    'check',
  ]
}

/**
 * What a push needs from cargo-deny, from the branch as `readBranch` read it: `'check'` when a commit since main
 * touched `runtime/`, `'skip'` when none did, or why the branch could not be read and its fix (W-226).
 *
 * @param {{ commits: { files: string[] }[] } | { unread: string, fix: string }} branch
 * @returns {'check' | 'skip' | { unread: string, fix: string }}
 */
export function denyNeed(branch) {
  if ('unread' in branch) return branch
  const touched = branch.commits.some((commit) => commit.files.some((path) => path.startsWith(`${RUNTIME}/`)))
  return touched ? 'check' : 'skip'
}

/** Whether `cargo deny --version` answered the version the gate was written for. */
export function isDenyVersion(answer) {
  return answer.trim() === `cargo-deny ${DENY_VERSION}`
}

/**
 * `path` as HEAD holds it, unpacked in a new directory under the system's temporary one: what the push sends, without
 * the working tree's edits or its untracked files. The caller removes the directory.
 *
 * @param {string} root the repository's top directory
 * @param {string} path a folder of the repository
 * @returns {string} the new directory, holding `path` inside it
 */
export function exportCommitted(root, path) {
  const archive = spawnSync('git', ['archive', '--format=tar', 'HEAD', path], { cwd: root, maxBuffer: ARCHIVE_MAX })
  if (archive.status !== 0) {
    throw new Error(`git archive HEAD ${path}: ${String(archive.stderr ?? '').trim() || archive.error}`)
  }
  const copy = mkdtempSync(join(tmpdir(), 'runtime-deny-'))
  const unpack = spawnSync('tar', ['-x', '-f', '-', '-C', copy], { input: archive.stdout })
  if (unpack.status !== 0) {
    rmSync(copy, { recursive: true, force: true })
    throw new Error(`tar: ${String(unpack.stderr ?? '').trim() || unpack.error}`)
  }
  return copy
}

/**
 * The crates.io crates a lock names, in its order; the workspace's own crates and any other source are left out.
 *
 * @param {string} lockText a `Cargo.lock` as cargo writes it
 * @returns {{ name: string, version: string }[]}
 */
export function registryCrates(lockText) {
  return lockText
    .split(/^\[\[package\]\]$/m)
    .slice(1)
    .map(fieldsOf)
    .filter((entry) => entry.source === CRATES_IO)
    .map(({ name, version }) => ({ name, version }))
}

function fieldsOf(block) {
  const field = (key) => block.match(new RegExp(`^${key} = "([^"]*)"$`, 'm'))?.[1]
  return { name: field('name'), version: field('version'), source: field('source') }
}

/** Where the index keeps a crate's versions: the layout of cargo's registry index documentation, lowercase. */
export function indexPath(name) {
  const lower = name.toLowerCase()
  if (lower.length <= 2) return `${lower.length}/${lower}`
  if (lower.length === 3) return `3/${lower[0]}/${lower}`
  return `${lower.slice(0, 2)}/${lower.slice(2, 4)}/${lower}`
}

/**
 * Each version's publish time from a crate's index file (one JSON object a line): the version is present with
 * `undefined` when its line carries none, since the field is optional in the format.
 *
 * @returns {Map<string, string | undefined>}
 */
export function pubtimesOf(indexText) {
  const times = new Map()
  for (const line of indexText.split('\n')) {
    if (!line.trim()) continue
    const entry = JSON.parse(line)
    times.set(String(entry.vers), typeof entry.pubtime === 'string' ? entry.pubtime : undefined)
  }
  return times
}

/**
 * What the lock breaks of the two-week rule at `now`: a version younger than it, or one whose publish time cannot
 * be read (an age not read is not an old one). A version named in `fixes` may be young.
 *
 * @param {{ crates: { name: string, version: string }[], published: (name: string, version: string) => string | undefined,
 *   now: number, fixes: { crate: string, version: string, advisory: string }[] }} input
 * @returns {string[]} one sentence a problem, empty when the lock keeps the rule
 */
export function ageProblems({ crates, published, now, fixes }) {
  const fixed = new Set(fixes.map((fix) => `${fix.crate}@${fix.version}`))
  return crates.flatMap(({ name, version }) => {
    const at = Date.parse(published(name, version) ?? '')
    if (Number.isNaN(at)) return [`${name} ${version}: no publish time the gate can read in the crates.io index`]
    if (now - at >= YOUNGEST_DAYS * DAY_MS || fixed.has(`${name}@${version}`)) return []
    const days = Math.floor((now - at) / DAY_MS)
    const ago = days === 1 ? '1 day' : `${days} days`
    return [`${name} ${version} was published ${ago} ago; the lock takes a version at ${YOUNGEST_DAYS} days (SEC-32)`]
  })
}

/** One crate's index file, read with a time limit and a size limit; throws with the reason when it cannot be. */
async function readIndexFile(name) {
  const answer = await fetch(`${INDEX}${indexPath(name)}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(INDEX_WAIT_MS),
  })
  if (answer.status !== 200) throw new Error(`${name}: the index answered ${answer.status}`)
  const text = await answer.text()
  if (text.length > INDEX_FILE_MAX) throw new Error(`${name}: the index file is larger than ${INDEX_FILE_MAX} bytes`)
  return pubtimesOf(text)
}

/** Every named crate's publish times, `INDEX_LANES` at a time. */
async function readIndexes(names) {
  const times = new Map()
  for (let start = 0; start < names.length; start += INDEX_LANES) {
    const lane = names.slice(start, start + INDEX_LANES)
    const read = await Promise.all(lane.map(readIndexFile))
    lane.forEach((name, i) => times.set(name, read[i]))
  }
  return times
}

/**
 * The push's verdict on the lock HEAD holds: null when it passes, else what stops it. Prints cargo-deny's own findings.
 */
async function judgeLock(root) {
  const version = spawnSync('cargo', ['deny', '--version'], { cwd: root, encoding: 'utf8' })
  if (version.status !== 0 || !isDenyVersion(version.stdout ?? '')) {
    return {
      title: `cargo-deny ${DENY_VERSION} is needed: this branch changed ${RUNTIME}/`,
      detail: `Found: ${version.error ? 'no cargo or no cargo-deny' : (version.stdout || version.stderr).trim()}\n← ${DENY_INSTALL}`,
    }
  }
  let copy
  try {
    copy = exportCommitted(root, RUNTIME)
  } catch (error) {
    return { title: `${RUNTIME}/ could not be read as HEAD holds it`, detail: String(error?.message ?? error) }
  }
  try {
    const workspace = join(copy, RUNTIME)
    const check = spawnSync('cargo', denyCheck(workspace), { cwd: workspace, stdio: 'inherit' })
    if (check.status !== 0) {
      return {
        title: `cargo-deny refused the lock of ${RUNTIME}/`,
        detail: `Read the findings above; ${RUNTIME}/deny.toml says what it allows.`,
      }
    }
    return await judgeAges(readFileSync(join(workspace, 'Cargo.lock'), 'utf8'))
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

/** The two-week rule on a lock's crates.io crates, read from the index: null when it holds, else what stops the push. */
async function judgeAges(lockText) {
  const crates = registryCrates(lockText)
  let indexes
  try {
    indexes = await readIndexes([...new Set(crates.map((entry) => entry.name))])
  } catch (error) {
    return {
      title: "the crates.io index could not be read, so no crate's age was checked",
      detail: String(error?.message ?? error),
    }
  }
  const problems = ageProblems({
    crates,
    published: (name, version) => indexes.get(name)?.get(version),
    now: Date.now(),
    fixes: SECURITY_FIXES,
  })
  if (problems.length > 0) {
    return {
      title: `${problems.length} crate(s) younger than the two-week rule`,
      detail: `${problems.join('\n')}\n← cargo update --precise to the newest older version, or a security fix in SECURITY_FIXES`,
    }
  }
  console.log(`  crates.io ages ok: ${crates.length} crates, none published in the last ${YOUNGEST_DAYS} days`)
  return null
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const need = process.argv.includes('--always') ? 'check' : denyNeed(readBranch(gitIn(root)))
  if (need === 'skip') return
  const refusal =
    typeof need === 'object'
      ? { title: 'cargo-deny: the branch could not be read', detail: `${need.unread}.\n← ${need.fix}` }
      : await judgeLock(root)
  if (refusal) {
    console.error(`\n  ✖ ${refusal.title}\n\n    ${refusal.detail.split('\n').join('\n    ')}\n`)
    process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
