#!/usr/bin/env node
/**
 * Turns one of the two settings that move the site: which database it uses (`DATABASE_PHASE`) and where its API runs
 * (`API_HOME`). Both are Worker secrets, so a change takes a minute and no deploy. Run by the Switch workflow
 * (`.github/workflows/switch.yml`) only: it asks production first, puts the value, then waits until both hosts say it.
 * The API is sent to our server only after that server has proven, to a request the Worker signed, that it can take it and
 * that a large body comes to it whole; and if the switch then does not arrive, the script puts the Worker back itself.
 * That way back can be tried on purpose, as a drill: somebody takes our server away once it answers, and the run passes
 * only when the Worker came back without a hand.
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
/**
 * What became of a body sent to our server that it did not say has come whole, by the status of the answer. Our front
 * refuses with a status alone (`origin/way-in.ts`); 405 is said of a body by every build that has no such question.
 */
const LOSSES = {
  200: 'did not arrive as it was sent',
  405: 'was not taken (405): the Worker or our server runs a build from before this question',
  411: 'reached our server without its length (411)',
  413: 'was longer than our server takes (413)',
}

/** The value goes to wrangler on standard input, so it is not an argument here. */
export const putArguments = (setting) => ['--no', '--', 'wrangler', 'secret', 'put', setting, '--config', CONFIG_FILES.production]

/** What one host's health answer says of the fields read here; one that is missing or of another kind stays unsaid. */
function healthOf(body) {
  const said = {}
  if (SETTINGS.DATABASE_PHASE.includes(body?.databasePhase)) said.databasePhase = body.databasePhase
  for (const name of ['databaseAnswers', 'ownDatabaseAnswers', 'edgeAnswers', 'sealedOpens', 'bodyArrives']) if (typeof body?.[name] === 'boolean') said[name] = body[name]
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

const reasonOf = ({ why }) => (why ? ` (${why})` : '')

function lossOf(sent) {
  if (sent.status === undefined) return 'was not answered'
  return LOSSES[sent.status] ?? `was answered ${sent.status}${reasonOf(sent)}`
}

/** What one host's answers to the signed question left unproven, or null when they left nothing. */
function lackAt(host, said) {
  const [[first, wanted], ...rest] = PROOF
  if (said[first] !== wanted) return `the ${host} host did not say ${first}: "${wanted}"${reasonOf(said)}`
  const lacks = rest.filter(([name, value]) => said[name] !== value).map(([name, value]) => `${name}: ${value}`)
  if (lacks.length > 0) return `the ${host} host did not say ${lacks.join(' or ')}`
  return said.sent.bodyArrives === true ? null : `a body sent to the ${host} host ${lossOf(said.sent)}`
}

/** What one round of the signed question left unproven, or null when it left nothing. */
function lackOf(answers) {
  for (const [host, said] of Object.entries(answers)) {
    const lack = lackAt(host, said)
    if (lack) return `Our server is not proven: ${lack}.`
  }
  return null
}

/**
 * The signed question has to pass several times in a row. `lack` says why the API may not be sent to our server yet, and
 * `build` which one it runs: its own word only, for without an address to ask there the Worker answers this itself.
 */
async function proofOf(edges) {
  let build
  for (let agreements = 0; agreements < AGREEMENTS_NEEDED; agreements++) {
    if (agreements > 0) await edges.sleep(PAUSE_MS)
    const answers = await edges.prove()
    build = answers.dashboard.servedBy === 'ovh' ? answers.dashboard.commit : undefined
    const lack = lackOf(answers)
    if (lack) return { lack, build }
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

/** Puts the Worker back after a switch to our server that did not arrive: whether both hosts say it, and the line that tells. */
async function backToWorker(edges) {
  const isBack = (await failureOf('API_HOME', 'worker', edges)) === null
  const line = isBack
    ? 'So the script put API_HOME=worker back, and both hosts say it.'
    : `Putting worker back did not work: look at /api/health on both hosts, then ${RETRY_WORKER}`
  return { isBack, line }
}

/* ── the drill: that way back, tried on purpose ───────────────────────────── */

/** Why this may not be tried as a drill, or null when it may: it ends by putting the Worker back, so it begins there. */
function refusalToDrill(setting, value, { dashboard }) {
  if (setting !== 'API_HOME' || value !== 'ovh') return 'Only API_HOME=ovh can be tried as a drill.'
  return dashboard.servedBy === 'worker' ? null : 'A drill begins only while the Worker answers for the dashboard, for it ends by putting the Worker back.'
}

/** The same edges, which also know whether our server was gone at the last asks: the public site answered, the dashboard said nothing. */
function watchingFor(edges) {
  let silences = 0
  const ask = async () => {
    const health = await edges.ask()
    silences = health.site.servedBy === 'worker' && health.dashboard.servedBy === undefined ? silences + 1 : 0
    return health
  }
  return { edges: { ...edges, ask }, wasGone: () => silences >= AGREEMENTS_NEEDED }
}

function verdictOf(isBack, wasGone) {
  if (!isBack) return 'The drill failed: the site did not come back by itself.'
  return wasGone ? 'The drill passed: our server was gone, and the site came back by itself.' : 'The drill proves nothing: our server was not gone when the time was up.'
}

/** A switch to our server while somebody takes it away: whatever happens, the Worker is put back. */
async function drillOf(edges) {
  const watch = watchingFor(edges)
  const failure = (await failureOf('API_HOME', 'ovh', watch.edges)) ?? 'API_HOME=ovh arrived, so nobody took our server away.'
  const wasGone = watch.wasGone()
  const { isBack, line } = await backToWorker(edges)
  return { ok: isBack && wasGone, lines: [failure, line, verdictOf(isBack, wasGone)] }
}

/* ── the switch ───────────────────────────────────────────────────────────── */

export async function switchSetting({ setting, value, drill = false, env }, edges) {
  if (!mayPublishProduction(env)) return stopped('This changes PRODUCTION, and only the Switch workflow on GitHub does it, from main.')
  if (!Object.hasOwn(SETTINGS, setting) || !SETTINGS[setting].includes(value)) return stopped('That setting and value are not a pair this script sets.')

  const health = await edges.ask()
  const why = (drill && refusalToDrill(setting, value, health)) || refusal(setting, value, health)
  if (why) return stopped(why, 'Nothing was changed.')
  const isToOurServer = setting === 'API_HOME' && value === 'ovh'
  const proof = isToOurServer ? await proofOf(edges) : {}
  if (proof.lack) return stopped(proof.lack, ...(proof.build ? [buildsOf(health.site.commit, proof.build)] : []), 'Nothing was changed.')
  if (drill) return drillOf(edges)
  const previous = currentOf(setting, health)

  const failure = await failureOf(setting, value, edges)
  if (failure) return stopped(failure, isToOurServer ? (await backToWorker(edges)).line : goBack(setting, value, previous))
  const already = previous === value ? ' (it already was)' : ''
  const builds = isToOurServer ? [buildsOf(health.site.commit, proof.build)] : []
  return { ok: true, lines: [`Both hosts say ${setting}=${value}${already}.`, ...builds] }
}

/* ── the edges: wrangler and the two hosts ────────────────────────────────── */

/** The one question the Worker sends to our server whatever `API_HOME` says. */
const SIGNED = 'home=ovh&'

/** A redirect is not followed: the other host's answer would pass for this one's. */
const askHealth = (host, query, init = {}) =>
  fetch(`${host}/api/health?${query}switch=${Date.now()}`, { ...init, cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(ASK_TIMEOUT_MS) })

async function healthAt(host, query = '') {
  try {
    return healthOf(await (await askHealth(host, query)).json())
  } catch {
    return {}
  }
}

/** What our server says of a body sent to it as a page sends an upload, and with what status; empty when nothing answered. */
async function sendBody(host) {
  // loaded where it is sent, not with the script: the way back to the Worker waits on nothing of the proof
  const { proofBody } = await import('../src/lib/origin/proof-body.ts')
  try {
    const answer = await askHealth(host, SIGNED, { method: 'POST', body: proofBody() })
    // a refusal may come without a word, and its status says enough
    return { status: answer.status, ...healthOf(await answer.json().catch(() => null)) }
  } catch {
    return {}
  }
}

async function provesAt(host) {
  const [said, sent] = await Promise.all([healthAt(host, SIGNED), sendBody(host)])
  return { ...said, sent }
}

async function ofBoth(ask) {
  const [site, dashboard] = await Promise.all([ask(HOSTS.site), ask(HOSTS.dashboard)])
  return { site, dashboard }
}

export const edges = {
  ask: () => ofBoth(healthAt),
  prove: () => ofBoth(provesAt),
  put: async (setting, value) => spawnSync('npx', putArguments(setting), { input: value, stdio: ['pipe', 'inherit', 'inherit'] }).status === 0,
  sleep: (milliseconds) => new Promise((done) => setTimeout(done, milliseconds)),
  now: () => Date.now(),
}

/** What the workflow's step asks for, as it hands it over. */
export const askedBy = (env) => ({ setting: env.SWITCH_SETTING ?? '', value: env.SWITCH_VALUE ?? '', drill: env.SWITCH_DRILL === 'true', env })

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await switchSetting(askedBy(process.env), edges)
  // as annotations too: the run's log cannot be read from everywhere, its annotations can
  for (const line of result.lines) process.stdout.write(`::${result.ok ? 'notice' : 'error'} title=Switch::${line}\n`)
  process.exitCode = result.ok ? 0 : 1
}
