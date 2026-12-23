#!/usr/bin/env node
/**
 * What the Deploy step makes of `cf:deploy`'s exit code and log (ISSUES `INF-19`).
 *
 *   node scripts/deploy-verdict.mjs <exit code> <log> <base commit>      (from app/)
 *
 * Since 2026-11-13 the deploy token cannot write the Worker's routes, so every
 * deploy uploads and then exits 1, and Smoke was skipped with it. That one
 * refusal is turned into a warning, and only when all three hold: the Worker
 * was uploaded, nothing else failed, and the routes are the same as in the
 * commit production runs (`<base commit>`). Anything else stays an error, and
 * what cannot be read counts as anything else.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, stripVTControlCharacters } from 'node:util'

import { CONFIG_FILES, parseConfigText } from './environments.mjs'

/** Wrangler's line for the upload that succeeded: the Worker it names, and how long it took. */
const UPLOAD = /^Uploaded (\S+) \(\d+(?:\.\d+)? sec\)$/

/** The first line of a partial trigger update, whatever Worker it names. */
const REFUSAL_HEADING = /^(?:✘ |X )?\[ERROR\] Trigger configuration for "[^"]*" was only partially updated:$/

/** The one call a tolerated refusal may name: the routes of one Worker, on an account of 32 hex digits. */
const ROUTES_CALL = /^- A request to the Cloudflare API \(\/accounts\/[0-9a-f]{32}\/workers\/scripts\/([^/]+)\/routes\) failed\.$/

/** OpenNext's own line when wrangler fails: it repeats wrangler's stderr under it. */
const WRAPPER = 'ERROR Wrangler deploy command failed:'

/**
 * A line that starts an error: wrangler's, OpenNext's, npm's, a fatal one, or JavaScript's as Node prints it (with a
 * code, `TypeError [ERR_X]:`; without a message, `Error`; without a stack, `[Error: …]`). Or the version alone on a
 * line, which Node ends every crash with, whatever was thrown. A quoted source line starts with its number.
 */
const ERROR_LINE =
  /^(?:✘ |X )?\[ERROR\]|^ERROR\b|^npm (?:error|ERR!)|^(?:[Ff]atal|FATAL)\b|^Node\.js v\d+\.\d+\.\d+$|^\[?(?:[A-Z]\w*)?(?:Error|Exception)(?: \[[^\]]+\])?(?::|$)/

/** How much of a failed deploy's log the error annotation shows, in bytes, from its end. */
const TAIL_BYTES = 3500

/** A Cloudflare account or zone identifier: 32 hex digits and no more, so a commit's 40 stay. */
const ACCOUNT_ID = /(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/gi

const IPV4 = /(?<!\d)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?!\d)/g

/** The six groups of an IPv6 address whose last two are written as an IPv4: hidden while the IPv4 is still there to tell. */
const IPV6_BEFORE_IPV4 = /(?<![0-9a-z])(?:[0-9a-f]{1,4}:){6}(?=\d{1,3}(?:\.\d{1,3}){3}(?!\d))/gi

/** Eight groups, or fewer around one `::`; a time (12:34:56) and a place in a file (a.mjs:12:40) have neither. */
const IPV6 =
  /(?<![0-9a-z])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?)(?![0-9a-z])/gi

/** What a tolerated refusal leaves in sight. A constant, so the scan for credentials in console calls never reads its words. */
const WARNING =
  '::warning title=INF-19::Cloudflare refused the routes write after the Worker was uploaded. The routes are unchanged, ' +
  'so Smoke checks the live commit. The lasting fix: give the deploy token Zone, Workers Routes, Edit, on uwumat9.com.'

const failed = (reason) => ({ verdict: 'failed', reason })

/** The log's lines as a person reads them: no colours, no indentation, no blank lines. A CR alone ends a line too. */
const linesOf = (log) =>
  stripVTControlCharacters(log)
    .split(/[\r\n]/)
    .map((line) => line.trim())
    .filter(Boolean)

/** Guard 1: a line saying this Worker was uploaded, before the first refusal. */
function uploadedFirst(lines, worker) {
  const upload = lines.findIndex((line) => {
    const match = UPLOAD.exec(line)
    return match !== null && match[1] === worker
  })
  const heading = lines.findIndex((line) => REFUSAL_HEADING.test(line))
  return upload >= 0 && (heading < 0 || upload < heading)
}

/** The five lines of one refusal of this Worker's routes write, starting at `at`. */
function isRoutesRefusal(lines, at, worker) {
  const call = ROUTES_CALL.exec(lines[at + 2] ?? '')
  return (
    lines[at] === `✘ [ERROR] Trigger configuration for "${worker}" was only partially updated:` &&
    lines[at + 1] === 'Routes:' &&
    call !== null &&
    call[1] === worker &&
    lines[at + 3] === '- No access to the specified resource.' &&
    lines[at + 4] === 'Successful trigger changes were not rolled back.'
  )
}

/** Guard 2: at least one such refusal, and no other error beside them. Null when that holds. */
function otherFailure(lines, worker) {
  const rest = []
  let refusals = 0
  for (let at = 0; at < lines.length; at += 1) {
    if (isRoutesRefusal(lines, at, worker)) {
      refusals += 1
      at += 4
    } else if (lines[at] !== WRAPPER) {
      rest.push(lines[at])
    }
  }
  if (refusals === 0) return 'the log holds no refusal of the routes write'
  return rest.some((line) => ERROR_LINE.test(line)) ? 'the log holds an error besides the refusal of the routes write' : null
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A route as wrangler takes it: a pattern, or an object that holds one. @param {unknown} route */
const isRoute = (route) => {
  const pattern = isRecord(route) ? route.pattern : route
  return typeof pattern === 'string' && pattern !== ''
}

const patternOf = (route) => (typeof route === 'string' ? route : route.pattern)

const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** A route written with its keys in order, so two spellings of one route compare alike. */
const written = (route) =>
  JSON.stringify(route, (_key, value) =>
    isRecord(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => byCodeUnit(a, b))) : value,
  )

/**
 * Every route a Wrangler configuration names (`route` and `routes`), in one
 * order whatever order the file lists them in, each as the file holds it.
 * Null when the configuration cannot be read as routes.
 * @param {unknown} config
 * @returns {Array<string | Record<string, unknown>> | null}
 */
export function routesOf(config) {
  if (!isRecord(config)) return null
  const { route, routes = [] } = config
  if (!Array.isArray(routes)) return null
  const all = route === undefined ? [...routes] : [route, ...routes]
  if (!all.every(isRoute)) return null
  return all.sort((a, b) => byCodeUnit(patternOf(a), patternOf(b)) || byCodeUnit(written(a), written(b)))
}

/**
 * Whether a deploy that ended with `code` and printed `log` may go on to Smoke.
 * `worker` is the configured Worker's name; `routes` and `baseRoutes` are
 * `routesOf` this commit's production configuration and of the one production
 * runs, null when either cannot be read.
 * @param {number} code
 * @param {string} log
 * @param {string | undefined} worker
 * @param {ReturnType<typeof routesOf>} routes
 * @param {ReturnType<typeof routesOf>} baseRoutes
 * @returns {{ verdict: 'clean' | 'tolerated' | 'failed', reason: string }}
 */
export function deployVerdict(code, log, worker, routes, baseRoutes) {
  if (code === 0) return { verdict: 'clean', reason: 'the deploy command succeeded' }
  if (code !== 1) return failed(`the deploy command ended with code ${code}, which is never tolerated`)
  const lines = linesOf(log)
  if (!uploadedFirst(lines, worker)) return failed('no line says the Worker was uploaded before the refusal')
  const problem = otherFailure(lines, worker)
  if (problem !== null) return failed(problem)
  if (routes === null || baseRoutes === null) {
    return failed('the routes of this commit and of the commit production runs could not both be read, so a route change cannot be ruled out')
  }
  if (!isDeepStrictEqual(routes, baseRoutes)) {
    return failed(
      'the routes differ from those of the commit production runs, and their write was refused: the uploaded commit can still ' +
        "become the next base, so check and repair the Worker's routes on Cloudflare",
    )
  }
  return {
    verdict: 'tolerated',
    reason: 'the Worker was uploaded, only the routes write was refused, and the routes are the same as in the commit production runs',
  }
}

/** What `read` returns, or null when it throws: a caught error is never printed. */
function attempt(read) {
  try {
    return read()
  } catch {
    return null
  }
}

/** The verdict of an exit 1: the log, this commit's production configuration and the base commit's. */
function judgeRefusal(log, base) {
  const file = CONFIG_FILES.production
  const current = attempt(() => parseConfigText(file, readFileSync(file, 'utf8')))
  if (current === null) return failed('the production configuration could not be read')
  const previous = /^[0-9a-f]{40}$/.test(base)
    ? attempt(() => parseConfigText(file, execFileSync('git', ['show', `${base}:app/${file}`], { encoding: 'utf8', stdio: 'pipe' })))
    : null
  return deployVerdict(1, log, current?.name, routesOf(current), routesOf(previous))
}

/**
 * The end of the log, without colours, the deploy's own credential, account identifiers or server addresses. They are
 * hidden before the cut: the runner masks a secret it finds whole, never the half a cut leaves.
 */
function tailOf(log) {
  const credential = (process.env.CLOUDFLARE_API_TOKEN ?? '').trim()
  const plain = stripVTControlCharacters(log)
  const text = (credential ? plain.replaceAll(credential, '***') : plain)
    .replace(ACCOUNT_ID, '0'.repeat(32))
    .replace(IPV6_BEFORE_IPV4, '')
    .replace(IPV4, '0.0.0.0')
    .replace(IPV6, '::')
  const bytes = Buffer.from(text, 'utf8')
  let from = Math.max(0, bytes.length - TAIL_BYTES)
  while (from < bytes.length && (bytes[from] & 0xc0) === 0x80) from += 1 // not through the middle of a character
  return bytes.toString('utf8', from)
}

/** An annotation's message as the runner reads it: one line, with `%`, CR and LF escaped. */
const annotation = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')

/** The command: prints what the job should show and returns the step's exit code. */
function main([codeText = '', logPath = '', base = '']) {
  // digits only: `Number('')` is 0, which would pass a step that lost its code off as clean
  const code = /^\d+$/.test(codeText) ? Number(codeText) : null
  if (code === 0) return 0
  const log = attempt(() => readFileSync(logPath, 'utf8'))
  let result
  if (code === null) result = failed("the deploy's exit code could not be read")
  else if (log === null) result = failed('the deploy log could not be read')
  else result = code === 1 ? judgeRefusal(log, base) : deployVerdict(code, log, undefined, null, null)

  if (result.verdict === 'tolerated') {
    console.log(WARNING)
    return 0
  }
  console.log(`::error title=wrangler deploy failed::${annotation(`${result.reason}\n${tailOf(log ?? '')}`)}`)
  return 1
}

// Only when run, not when imported. The paths are compared as resolved, since a wrong "no" here would pass a failed deploy.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2))
}
