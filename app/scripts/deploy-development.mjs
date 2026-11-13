/**
 * The development deploy, step by step (ADR-101). Everything it reads, runs or
 * asks is handed in (`DeployIO`), so the order of its checks is tested
 * (`deploy-development.test.mjs`); `deploy-dev.mjs` is the computer's side.
 *
 * It stops at the first of these that fails, and asks the first two again
 * after the build, because the build takes minutes:
 *
 *   1. what is built is a commit: no change outside one, untracked files
 *      included; no file git ignores among the build's inputs; none git is
 *      told not to look at; and the packages the lockfile pins, the app's own
 *      and every one installed;
 *   2. no `.env` file is in reach: OpenNext copies each one into the bundle,
 *      whatever it holds (ISSUES `SEC-48`);
 *   3. the development file shares nothing with production and is built like
 *      it (`environments.mjs`);
 *   4. the build and wrangler get nothing from the shell that changes what is
 *      built or where it goes, and no secret.
 *
 * Then it builds, deploys with the commit it checked (the development file's
 * gate lets nothing else through), and asks the address wrangler reported
 * which commit answers and whether it keeps search engines out.
 */
import {
  CONFIG_FILES,
  bakedFiles,
  buildEnvironment,
  cleanEnvironment,
  databaseOf,
  hiddenFromStatus,
  ignoredInputs,
  installedTreeDrift,
  lockfileDrift,
  shapeDifferences,
  sharedWithProduction,
} from './environments.mjs'

/** The inputs of a build where git may be told to ignore a file, relative to the repository. */
export const BUILD_INPUTS = ['app/public', 'app/src', 'app/worker']

/** How many times a new version is asked for this commit, and how long between two asks. */
export const ANSWER_TRIES = 40
export const ANSWER_PAUSE_MS = 3000

/** A step that refused; its message says why and what to do. */
export class Stopped extends Error {}

/** @param {string} message @returns {never} */
function stop(message) {
  throw new Stopped(message)
}

/**
 * @typedef {object} DeployIO
 * @property {Record<string, string | undefined>} shell the environment the deploy was started in
 * @property {(args: string[]) => string} git what git prints, run in the repository
 * @property {(where: 'app' | 'repository') => string[]} list the names in app/ or in the repository's root
 * @property {(path: string) => any} readJson a JSON file under app/, null when there is none
 * @property {(name: string) => string | undefined} installedVersion the version of a package in app/node_modules
 * @property {(file: string) => Record<string, any>} readConfig a Wrangler file of app/
 * @property {(env: Record<string, string | undefined>) => void} build
 * @property {() => string | null} bundleFingerprint the fingerprint of the bundle in .open-next, null when there is none
 * @property {() => string[]} bakedModes the modes whose .env values the bundle carries
 * @property {(env: Record<string, string | undefined>, workerName: string) => string | null} deploy the workers.dev address wrangler reported
 * @property {(url: string, init?: RequestInit) => Promise<Response>} fetch
 * @property {(ms: number) => Promise<void>} pause
 * @property {(message: string) => void} say
 */

/**
 * 1 and 2: the commit that would be built, once nothing outside it can reach the build.
 * @param {DeployIO} io
 * @returns {string}
 */
export function committedState(io) {
  const changes = io.git(['status', '--porcelain', '--untracked-files=all']).trim()
  if (changes) {
    stop(`the working tree holds changes that are in no commit:\n${changes}\nCommit first: what runs on the development environment is a commit the repository can point at.`)
  }
  const ignored = ignoredInputs(io.git(['status', '--porcelain', '--ignored', '--', ...BUILD_INPUTS]))
  if (ignored.length > 0) stop(`the build would read files git ignores:\n${ignored.join('\n')}\nMove them out of app/.`)
  const hidden = hiddenFromStatus(io.git(['ls-files', '-v']))
  if (hidden.length > 0) stop(`git is told not to look at these files, so a clean status says nothing about them:\n${hidden.join('\n')}`)
  for (const where of /** @type {const} */ (['app', 'repository'])) {
    const found = bakedFiles(io.list(where))
    if (found.length > 0) {
      stop(`${where === 'app' ? 'app/' : "the repository's root"} holds ${found.join(', ')}. OpenNext copies every .env file into the bundle, whatever it holds. Move them away and run again.`)
    }
  }
  const lockfile = io.readJson('package-lock.json') ?? {}
  const drift = [
    ...lockfileDrift(io.readJson('package.json') ?? {}, lockfile, io.installedVersion),
    ...installedTreeDrift(lockfile, io.readJson('node_modules/.package-lock.json')),
  ]
  if (drift.length > 0) stop(`the packages on this computer are not the ones the lockfile pins:\n${drift.slice(0, 20).join('\n')}\nRun npm ci in app/.`)
  return io.git(['rev-parse', 'HEAD']).trim()
}

/**
 * 3. The development file, once it shares nothing with production and is built like it.
 * @param {DeployIO} io
 */
export function developmentConfig(io) {
  const development = io.readConfig(CONFIG_FILES.development)
  const production = io.readConfig(CONFIG_FILES.production)
  const shared = sharedWithProduction(development, production)
  if (shared.length > 0) stop(`${CONFIG_FILES.development} is not apart from production:\n- ${shared.join('\n- ')}`)
  const different = shapeDifferences(development, production)
  if (different.length > 0) {
    stop(`${CONFIG_FILES.development} is not built like production (${different.join(', ')}). Work tried on a Worker built differently has not been tried.`)
  }
  return development
}

/** The health answer of the address, once it reports this commit. @param {DeployIO} io */
async function healthOf(io, address, commit) {
  let last = 'no answer'
  for (let attempt = 1; attempt <= ANSWER_TRIES; attempt += 1) {
    try {
      const response = await io.fetch(`${address}/api/health?deploy=${commit}`, { cache: 'no-store' })
      last = `HTTP ${response.status}`
      if (response.ok) {
        const health = await response.json()
        if (health.commit === commit) return health
        last = `commit ${health.commit}`
      }
    } catch (error) {
      last = error instanceof Error ? error.message : String(error)
    }
    await io.pause(ANSWER_PAUSE_MS)
  }
  return stop(`${address}/api/health never answered with commit ${commit} (last: ${last}). The previous version may still be serving.`)
}

/**
 * The new version answers with this commit, says it has a database only if it
 * was built with one (the development environment has none, ADR-102), and
 * keeps search engines out.
 * @param {DeployIO} io
 */
export async function smoke(io, address, commit, database) {
  const health = await healthOf(io, address, commit)
  if (health.supabaseConfigured !== Boolean(database)) {
    stop(`${address} says supabaseConfigured=${health.supabaseConfigured}, and this build was made ${database ? 'with' : 'without'} a database.`)
  }
  const landing = await io.fetch(`${address}/?deploy=${commit}`, { redirect: 'manual' })
  if (!/noindex/i.test(landing.headers.get('x-robots-tag') ?? '')) stop(`${address}/ does not tell search engines to stay out (X-Robots-Tag).`)
  const robots = await (await io.fetch(`${address}/robots.txt?deploy=${commit}`)).text()
  if (!/^Disallow: \/$/m.test(robots)) stop(`${address}/robots.txt does not close the host:\n${robots}`)
}

/**
 * The whole deploy. Throws `Stopped` with what refused; returns where the
 * development environment answers, and with which commit.
 * @param {DeployIO} io
 */
export async function deployDevelopment(io) {
  const commit = committedState(io)
  const development = developmentConfig(io)
  let database = null
  try {
    database = databaseOf(development)
  } catch (error) {
    stop(`${CONFIG_FILES.development} ${error instanceof Error ? error.message : String(error)}`)
  }

  io.say(`building ${commit.slice(0, 7)} for ${development.name}${database ? '' : ' WITHOUT a database: the sign-in pages will show the setup notice'}`)
  io.build(buildEnvironment(io.shell, database, commit))
  const bundle = io.bundleFingerprint()
  if (!bundle) stop('the build left no bundle in .open-next.')
  const baked = io.bakedModes()
  if (baked.length > 0) stop(`the bundle carries values from .env files (${baked.join(', ')}). Build from a checkout with no .env files.`)

  // the build takes minutes: what is deployed must still be that commit and nothing beside it
  if (committedState(io) !== commit) stop(`the checked-out commit changed during the build (it was ${commit.slice(0, 7)}). Run again.`)

  // the gate wrangler runs checks both again, so a bundle built elsewhere in between is not shipped
  io.say(`deploying ${development.name}`)
  const address = io.deploy({ ...cleanEnvironment(io.shell), UWU_CHECKED_COMMIT: commit, UWU_CHECKED_BUNDLE: bundle }, development.name)
  if (!address) stop('wrangler did not report a workers.dev address, so there is nothing to ask whether it answers.')

  await smoke(io, address, commit, database)
  return { address, commit, database: Boolean(database) }
}
