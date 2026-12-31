#!/usr/bin/env node
/**
 * Turns the setting that says where the site's API runs, `API_HOME`: with the Worker, or on our own server. It is a Worker
 * secret, so a change takes a minute and no deploy. Run by the Switch workflow (`.github/workflows/switch.yml`) only: it
 * asks production first, puts the value, then waits until both hosts say it.
 * The API is sent to our server only after that server has proven, to a request the Worker signed, that it can take it and
 * that a large body comes to it whole; and if the switch then does not arrive, the script puts the Worker back itself.
 * That way back can be tried on purpose, as a drill: somebody takes our server away once it answers, and the run passes
 * only when the Worker came back without a hand.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { CONFIG_FILES, mayPublishProduction } from './environments.mjs'

export const SETTING = 'API_HOME'
/** The homes it may name. */
export const HOMES = ['worker', 'ovh']

const HOSTS = { site: 'https://uwumat9.com', dashboard: 'https://dashboard.uwumat9.com' }
/** A new value spreads over Cloudflare's places in seconds: this many answers in a row say it has arrived. */
const AGREEMENTS_NEEDED = 5
const PAUSE_MS = 5_000
const WAIT_MS = 4 * 60 * 1000
const ASK_TIMEOUT_MS = 10_000
/** What our server's health has to say before the API is sent to it; `servedBy` first, as the rest is only its word. */
const PROOF = [['servedBy', 'ovh'], ['databaseAnswers', true], ['edgeAnswers', true], ['sealedOpens', true]]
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
export const PUT_ARGUMENTS = ['--no', '--', 'wrangler', 'secret', 'put', SETTING, '--config', CONFIG_FILES.production]

/** What one host's health answer says of the fields read here; one that is missing or of another kind stays unsaid. */
function healthOf(body) {
  const said = {}
  for (const name of ['databaseAnswers', 'edgeAnswers', 'sealedOpens', 'bodyArrives']) if (typeof body?.[name] === 'boolean') said[name] = body[name]
  if (HOMES.includes(body?.servedBy)) said.servedBy = body.servedBy
  if (REASONS.includes(body?.why)) said.why = body.why
  if (/^[0-9a-f]{40}$/.test(body?.commit)) said.commit = body.commit
  return said
}

/** Whether both hosts say it: the apex is the Worker's always, the dashboard is wherever the API runs. */
function saysHome(home, { site, dashboard }) {
  if (site.servedBy !== 'worker' || dashboard.servedBy !== home) return false
  return home === 'worker' || dashboard.databaseAnswers === true
}

const RETRY_WORKER = 'run this workflow again with home worker, and the word switch.'

/** Ask both hosts until they have said the new state several times in a row, or the time is up. */
async function arrives(home, edges) {
  const deadline = edges.now() + WAIT_MS
  let agreements = 0
  while (edges.now() < deadline) {
    agreements = saysHome(home, await edges.ask()) ? agreements + 1 : 0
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
async function failureOf(home, edges) {
  if (!(await edges.put(home))) {
    return `Wrangler did not confirm ${SETTING}=${home}. Look at /api/health on both hosts before trying again.`
  }
  if (!(await arrives(home, edges))) return `${SETTING}=${home} was set, but both hosts did not come to say so in four minutes.`
  return null
}

/** Puts the Worker back after a switch to our server that did not arrive: whether both hosts say it, and the line that tells. */
async function backToWorker(edges) {
  const isBack = (await failureOf('worker', edges)) === null
  const line = isBack
    ? 'So the script put API_HOME=worker back, and both hosts say it.'
    : `Putting worker back did not work: look at /api/health on both hosts, then ${RETRY_WORKER}`
  return { isBack, line }
}

/* ── the drill: that way back, tried on purpose ───────────────────────────── */

/** Why this may not be tried as a drill, or null when it may: it ends by putting the Worker back, so it begins there. */
function refusalToDrill(home, { dashboard }) {
  if (home !== 'ovh') return 'Only API_HOME=ovh can be tried as a drill.'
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
  const failure = (await failureOf('ovh', watch.edges)) ?? 'API_HOME=ovh arrived, so nobody took our server away.'
  const wasGone = watch.wasGone()
  const { isBack, line } = await backToWorker(edges)
  return { ok: isBack && wasGone, lines: [failure, line, verdictOf(isBack, wasGone)] }
}

/* ── the switch ───────────────────────────────────────────────────────────── */

const NOTHING_CHANGED = 'Nothing was changed.'

function arrived(home, { dashboard }, ...more) {
  const already = dashboard.servedBy === home ? ' (it already was)' : ''
  return { ok: true, lines: [`Both hosts say ${SETTING}=${home}${already}.`, ...more] }
}

/** The way back is never refused and asks for no proof, so the way to finish one that failed is to ask for it again. */
async function toTheWorker(health, edges) {
  const failure = await failureOf('worker', edges)
  return failure ? stopped(failure, `To finish the way back, ${RETRY_WORKER}`) : arrived('worker', health)
}

async function toOurServer(health, builds, edges) {
  const failure = await failureOf('ovh', edges)
  return failure ? stopped(failure, (await backToWorker(edges)).line) : arrived('ovh', health, builds)
}

export async function switchHome({ home, drill = false, env }, edges) {
  if (!mayPublishProduction(env)) return stopped('This changes PRODUCTION, and only the Switch workflow on GitHub does it, from main.')
  if (!HOMES.includes(home)) return stopped('That is not a home this script sets.')

  const health = await edges.ask()
  const why = drill ? refusalToDrill(home, health) : null
  if (why) return stopped(why, NOTHING_CHANGED)
  if (home === 'worker') return toTheWorker(health, edges)

  const { lack, build } = await proofOf(edges)
  const builds = buildsOf(health.site.commit, build)
  if (lack) return stopped(lack, ...(build ? [builds] : []), NOTHING_CHANGED)
  return drill ? drillOf(edges) : toOurServer(health, builds, edges)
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
  put: async (home) => spawnSync('npx', PUT_ARGUMENTS, { input: home, stdio: ['pipe', 'inherit', 'inherit'] }).status === 0,
  sleep: (milliseconds) => new Promise((done) => setTimeout(done, milliseconds)),
  now: () => Date.now(),
}

/** What the workflow's step asks for, as it hands it over. */
export const askedBy = (env) => ({ home: env.SWITCH_HOME ?? '', drill: env.SWITCH_DRILL === 'true', env })

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await switchHome(askedBy(process.env), edges)
  // as annotations too: the run's log cannot be read from everywhere, its annotations can
  for (const line of result.lines) process.stdout.write(`::${result.ok ? 'notice' : 'error'} title=Switch::${line}\n`)
  process.exitCode = result.ok ? 0 : 1
}
