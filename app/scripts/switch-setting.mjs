#!/usr/bin/env node
/**
 * Turns one of the two settings that move the site: which database it uses (`DATABASE_PHASE`) and where its API runs
 * (`API_HOME`). Both are Worker secrets, so a change takes a minute and no deploy. Run by the Switch workflow
 * (`.github/workflows/switch.yml`) only: it asks production first, puts the value, then waits until both hosts say it.
 * The API is sent to our server only after that server has proven, to a request the Worker signed, that it can take it;
 * and if it then does not arrive, the script puts the Worker back itself.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { CONFIG_FILES, mayPublishProduction } from './environments.mjs'

export const SETTINGS = { DATABASE_PHASE: ['supabase', 'moving', 'settling', 'own'], API_HOME: ['worker', 'ovh'] }

/** The one phase each is reached from; `moving` is reached from every one. */
const REACHED_FROM = { supabase: 'moving', settling: 'moving', own: 'settling' }
/** The phases our own database answers in. */
const AT_HOME = ['settling', 'own']

const HOSTS = { site: 'https://uwumat9.com', dashboard: 'https://dashboard.uwumat9.com' }
/** A new value spreads over Cloudflare's places in seconds: this many answers in a row say it has arrived. */
const AGREEMENTS_NEEDED = 5
const PAUSE_MS = 5_000
const WAIT_MS = 4 * 60 * 1000
const ASK_TIMEOUT_MS = 10_000
/**
 * What our server's health has to say before the API is sent to it; `servedBy` first, as the rest is only its word. Its
 * phase is a setting of its own: one left out is read as `supabase` and one mistyped as `moving`.
 */
const PROOF = [['servedBy', 'ovh'], ['databasePhase', 'own'], ['databaseAnswers', true], ['edgeAnswers', true], ['sealedOpens', true]]
/** Why the Worker's signed question got no answer, as it says it (`lib/origin/gate.ts`). */
const REASONS = ['missing', 'stale', 'altered', 'away']

/** The value goes to wrangler on standard input, so it is not an argument here. */
export const putArguments = (setting) => ['--no', '--', 'wrangler', 'secret', 'put', setting, '--config', CONFIG_FILES.production]

/** What one host's health answer says of the fields read here; one that is missing or of another kind stays unsaid. */
function healthOf(body) {
  const said = {}
  if (SETTINGS.DATABASE_PHASE.includes(body?.databasePhase)) said.databasePhase = body.databasePhase
  for (const name of ['databaseAnswers', 'ownDatabaseAnswers', 'edgeAnswers', 'sealedOpens']) if (typeof body?.[name] === 'boolean') said[name] = body[name]
  if (SETTINGS.API_HOME.includes(body?.servedBy)) said.servedBy = body.servedBy
  if (REASONS.includes(body?.why)) said.why = body.why
  if (/^[0-9a-f]{40}$/.test(body?.commit)) said.commit = body.commit
  return said
}

/** What production says the setting is now: the apex is always the Worker's, the dashboard is wherever the API runs. */
const currentOf = (setting, { site, dashboard }) => (setting === 'API_HOME' ? dashboard.servedBy : site.databasePhase)

/** Why the site may not be paused. For the move it is only while our own database is there to go to; for the way back, whatever that one says. */
function refusalToPause(current, { site, dashboard }) {
  if (current === 'supabase' && site.ownDatabaseAnswers !== true) {
    return 'Our own database does not answer the site yet (ownDatabaseAnswers is not true), so the site is not paused for the move.'
  }
  if (current === 'own' && dashboard.servedBy !== 'worker') {
    return 'The database is not left while the API may still run on our server: set API_HOME=worker first.'
  }
  return null
}

/** Why the change may not be made, or null when it may. */
function refusal(setting, value, health) {
  const current = currentOf(setting, health)
  if (current === value || (setting === 'API_HOME' && value === 'worker')) return null
  if (setting === 'API_HOME') {
    return health.site.databasePhase === 'own' ? null : 'API_HOME goes to ovh only while the database is our own, and production does not say it is.'
  }
  if (current === undefined) return 'Production does not say which database it uses, so nothing is changed.'
  if (value === 'moving') return refusalToPause(current, health)
  if (current !== REACHED_FROM[value]) return `The database goes to ${value} only from ${REACHED_FROM[value]}, and it is at ${current}.`
  if (AT_HOME.includes(value) && health.site.databaseAnswers !== true) return 'Our own database does not answer (databaseAnswers is not true), so it is not switched to.'
  return null
}

function saysNewState(setting, value, { site, dashboard }) {
  if (setting === 'API_HOME') {
    if (value === 'worker') return site.servedBy === 'worker' && dashboard.servedBy === 'worker'
    return site.servedBy === 'worker' && dashboard.servedBy === 'ovh' && dashboard.databaseAnswers === true
  }
  return [site, dashboard].every((host) => host.databasePhase === value && (!AT_HOME.includes(value) || host.databaseAnswers === true))
}

/** The first step from `value` back towards `previous`. Our own database is entered and left a step at a time. */
function stepBack(value, previous) {
  if (value === 'own') return 'moving'
  return previous === 'own' ? REACHED_FROM.own : previous
}

const RETRY_WORKER = 'run this workflow again with setting API_HOME, value worker, and the word switch.'

/** The one line that says how to undo. */
function goBack(setting, value, previous) {
  // the way back is never refused, so the way to undo it is to ask for it again
  if (setting === 'API_HOME') return `To finish the way back, ${RETRY_WORKER}`
  const before = previous ?? SETTINGS[setting].find((one) => one !== value)
  const other = setting === 'DATABASE_PHASE' && before !== value ? stepBack(value, before) : before
  if (other === value) return 'It said this before the change, so there is nothing to go back to: look at /api/health on both hosts.'
  return `Go back: run this workflow again with setting ${setting}, value ${other}, and the word switch.`
}

/** Ask both hosts until they have said the new state several times in a row, or the time is up. */
async function arrives(setting, value, edges) {
  const deadline = edges.now() + WAIT_MS
  let agreements = 0
  while (edges.now() < deadline) {
    agreements = saysNewState(setting, value, await edges.ask()) ? agreements + 1 : 0
    if (agreements >= AGREEMENTS_NEEDED) return true
    await edges.sleep(PAUSE_MS)
  }
  return false
}

/** What one round of the signed question left unsaid, naming the host, or null when it left nothing. */
function lackOf(answers) {
  for (const [host, said] of Object.entries(answers)) {
    const [[first, wanted], ...rest] = PROOF
    if (said[first] !== wanted) {
      return `Our server is not proven: the ${host} host did not say ${first}: "${wanted}"${said.why ? ` (${said.why})` : ''}.`
    }
    const lacks = rest.filter(([name, value]) => said[name] !== value).map(([name, value]) => `${name}: ${value}`)
    if (lacks.length > 0) return `Our server is not proven: the ${host} host did not say ${lacks.join(' or ')}.`
  }
  return null
}

/** The signed question has to pass several times in a row: why the API may not be sent to our server yet, or its build. */
async function proofOf(edges) {
  let build
  for (let agreements = 0; agreements < AGREEMENTS_NEEDED; agreements++) {
    if (agreements > 0) await edges.sleep(PAUSE_MS)
    const answers = await edges.prove()
    const lack = lackOf(answers)
    if (lack) return { lack }
    build = answers.dashboard.commit
  }
  return { build }
}

const nameOf = (commit) => commit?.slice(0, 8) ?? 'an unnamed build'

/** Which build each home runs. A difference is said, never refused: our server keeps its release until one is installed. */
function buildsOf(worker, ours) {
  if (worker !== undefined && worker === ours) return `The Worker and our server both run ${nameOf(worker)}.`
  return `The Worker runs ${nameOf(worker)} and our server ${nameOf(ours)}: not the same build.`
}

const stopped = (...lines) => ({ ok: false, lines })

/** Puts the value and waits for it: null once both hosts say it, else what went wrong. */
async function failureOf(setting, value, edges) {
  if (!(await edges.put(setting, value))) {
    return `Wrangler did not confirm ${setting}=${value}. Look at /api/health on both hosts before trying again.`
  }
  if (!(await arrives(setting, value, edges))) return `${setting}=${value} was set, but both hosts did not come to say so in four minutes.`
  return null
}

/** After a switch to our server that failed: the Worker is put back, and the run still ends as a failure. */
async function backToWorker(failure, edges) {
  if ((await failureOf('API_HOME', 'worker', edges)) === null) {
    return stopped(failure, 'So the script put API_HOME=worker back, and both hosts say it.')
  }
  return stopped(failure, `Putting worker back did not work: look at /api/health on both hosts, then ${RETRY_WORKER}`)
}

export async function switchSetting({ setting, value, env }, edges) {
  if (!mayPublishProduction(env)) return stopped('This changes PRODUCTION, and only the Switch workflow on GitHub does it, from main.')
  if (!Object.hasOwn(SETTINGS, setting) || !SETTINGS[setting].includes(value)) return stopped('That setting and value are not a pair this script sets.')

  const health = await edges.ask()
  const why = refusal(setting, value, health)
  if (why) return stopped(why, 'Nothing was changed.')
  const isToOurServer = setting === 'API_HOME' && value === 'ovh'
  const proof = isToOurServer ? await proofOf(edges) : {}
  if (proof.lack) return stopped(proof.lack, 'Nothing was changed.')
  const previous = currentOf(setting, health)

  const failure = await failureOf(setting, value, edges)
  if (failure) return isToOurServer ? backToWorker(failure, edges) : stopped(failure, goBack(setting, value, previous))
  const already = previous === value ? ' (it already was)' : ''
  const builds = isToOurServer ? [buildsOf(health.site.commit, proof.build)] : []
  return { ok: true, lines: [`Both hosts say ${setting}=${value}${already}.`, ...builds] }
}

/* ── the edges: wrangler and the two hosts ────────────────────────────────── */

async function healthAt(host, query) {
  try {
    // a redirect is not followed: the other host's answer would pass for this one's
    const answer = await fetch(`${host}/api/health?${query}switch=${Date.now()}`, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(ASK_TIMEOUT_MS) })
    return healthOf(await answer.json())
  } catch {
    return {}
  }
}

async function healthOfBoth(query) {
  const [site, dashboard] = await Promise.all([healthAt(HOSTS.site, query), healthAt(HOSTS.dashboard, query)])
  return { site, dashboard }
}

export const edges = {
  ask: () => healthOfBoth(''),
  /** The one request the Worker sends to our server whatever `API_HOME` says. */
  prove: () => healthOfBoth('home=ovh&'),
  put: async (setting, value) => spawnSync('npx', putArguments(setting), { input: value, stdio: ['pipe', 'inherit', 'inherit'] }).status === 0,
  sleep: (milliseconds) => new Promise((done) => setTimeout(done, milliseconds)),
  now: () => Date.now(),
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await switchSetting({ setting: process.env.SWITCH_SETTING ?? '', value: process.env.SWITCH_VALUE ?? '', env: process.env }, edges)
  // as annotations too: the run's log cannot be read from everywhere, its annotations can
  for (const line of result.lines) process.stdout.write(`::${result.ok ? 'notice' : 'error'} title=Switch::${line}\n`)
  process.exitCode = result.ok ? 0 : 1
}
