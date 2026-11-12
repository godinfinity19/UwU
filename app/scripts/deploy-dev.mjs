#!/usr/bin/env node
/**
 * Publish the commit that is checked out to the DEVELOPMENT environment
 * (ADR-101): `npm run cf:deploy:dev`, in app/. Any branch, no merge needed:
 * this is where work is tried before it is approved.
 *
 * It runs on a computer, with the login wrangler holds there, until a
 * Cloudflare token for the account exists on GitHub (`docs/OWNER_TASKS.md`
 * د-٢٩). That login can also write production, so the script stops at the
 * first of these that fails, and asks the first two again after the build:
 *
 *   1. what is built is a commit: no change outside one, no file git ignores
 *      among the build's inputs, none git is told not to look at, and the
 *      packages the lockfile pins;
 *   2. no `.env` file is in reach: OpenNext copies each one into the bundle,
 *      whatever it holds (ISSUES `SEC-48`);
 *   3. the development configuration shares nothing with production
 *      (`environments.mjs`);
 *   4. the build and wrangler get nothing from the shell that changes what is
 *      built or where it goes, and no secret.
 *
 * Then it builds, deploys with the development configuration, and asks the
 * address wrangler reports which commit answers and whether it keeps search
 * engines out.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CONFIG_FILES,
  bakedFiles,
  buildEnvironment,
  cleanEnvironment,
  databaseOf,
  deployedAddress,
  hiddenFromStatus,
  ignoredInputs,
  lockfileDrift,
  readConfig,
  sharedWithProduction,
} from './environments.mjs'

const APP = fileURLToPath(new URL('..', import.meta.url))
const REPOSITORY = join(APP, '..')
const DEVELOPMENT_CONFIG = join(APP, CONFIG_FILES.development)
const PRODUCTION_CONFIG = join(APP, CONFIG_FILES.production)
const OPENNEXT = join(APP, 'node_modules', '@opennextjs', 'cloudflare', 'dist', 'cli', 'index.js')
const WRANGLER = join(APP, 'node_modules', 'wrangler', 'bin', 'wrangler.js')

/** The inputs of a build where git may be told to ignore a file, relative to the repository. */
const BUILD_INPUTS = ['app/public', 'app/src', 'app/worker']

/** How long a new version may take to answer with this commit, and how often it is asked. */
const ANSWER_TRIES = 40
const ANSWER_PAUSE_MS = 3000

function stop(message) {
  console.error(`\ncf:deploy:dev stopped: ${message}\n`)
  process.exit(1)
}

function say(message) {
  console.log(`\n[cf:deploy:dev] ${message}`)
}

/** Run a Node program in app/ to its end, in the terminal, so its questions can be answered. */
function run(program, args, env) {
  const result = spawnSync(process.execPath, [program, ...args], { cwd: APP, env, stdio: 'inherit' })
  if (result.error) stop(`${args[0]} could not start: ${result.error.message}`)
  if (result.status !== 0) stop(`${args[0]} ended with code ${result.status}`)
}

function git(args) {
  const result = spawnSync('git', args, { cwd: REPOSITORY, encoding: 'utf8' })
  if (result.error || result.status !== 0) stop(`git ${args.join(' ')} failed: ${result.error?.message ?? result.stderr}`)
  return result.stdout
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

function installedVersion(name) {
  const manifest = join(APP, 'node_modules', ...name.split('/'), 'package.json')
  return existsSync(manifest) ? readJson(manifest).version : undefined
}

/** 1 and 2: the commit that would be built, once nothing outside it can reach the build. */
function committedState() {
  const changes = git(['status', '--porcelain']).trim()
  if (changes) {
    stop(`the working tree holds changes that are in no commit:\n${changes}\nCommit first: what runs on the development environment is a commit the repository can point at.`)
  }
  const ignored = ignoredInputs(git(['status', '--porcelain', '--ignored', '--', ...BUILD_INPUTS]))
  if (ignored.length > 0) stop(`the build would read files git ignores:\n${ignored.join('\n')}\nMove them out of app/.`)
  const hidden = hiddenFromStatus(git(['ls-files', '-v']))
  if (hidden.length > 0) stop(`git is told not to look at these files, so a clean status says nothing about them:\n${hidden.join('\n')}`)
  for (const directory of [APP, REPOSITORY]) {
    const found = bakedFiles(readdirSync(directory))
    if (found.length > 0) {
      stop(`${directory} holds ${found.join(', ')}. OpenNext copies every .env file into the bundle, whatever it holds. Move them away and run again.`)
    }
  }
  const drift = lockfileDrift(readJson(join(APP, 'package.json')), readJson(join(APP, 'package-lock.json')), installedVersion)
  if (drift.length > 0) stop(`the packages on this computer are not the ones the lockfile pins:\n${drift.join('\n')}\nRun npm ci in app/.`)
  return git(['rev-parse', 'HEAD']).trim()
}

/** 3. The development configuration, once it is known to share nothing with production. */
function developmentConfig() {
  const development = readConfig(DEVELOPMENT_CONFIG)
  const shared = sharedWithProduction(development, readConfig(PRODUCTION_CONFIG))
  if (shared.length > 0) stop(`${CONFIG_FILES.development} is not apart from production:\n- ${shared.join('\n- ')}`)
  return development
}

/** Deploy with the development configuration; the workers.dev address wrangler reports. */
function deploy(development) {
  const folder = mkdtempSync(join(tmpdir(), 'uwu-deploy-'))
  const outputFile = join(folder, 'wrangler-output.json')
  try {
    run(WRANGLER, ['deploy', '--config', DEVELOPMENT_CONFIG], { ...cleanEnvironment(process.env), WRANGLER_OUTPUT_FILE_PATH: outputFile })
    return existsSync(outputFile) ? deployedAddress(readFileSync(outputFile, 'utf8'), development.name) : null
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** The health answer of the address, once it reports this commit; stops when it never does. */
async function healthOf(address, commit) {
  let last = 'no answer'
  for (let attempt = 1; attempt <= ANSWER_TRIES; attempt += 1) {
    try {
      const response = await fetch(`${address}/api/health?deploy=${commit}`, { cache: 'no-store' })
      last = `HTTP ${response.status}`
      if (response.ok) {
        const health = await response.json()
        if (health.commit === commit) return health
        last = `commit ${health.commit}`
      }
    } catch (error) {
      last = error instanceof Error ? error.message : String(error)
    }
    await new Promise((resolve) => setTimeout(resolve, ANSWER_PAUSE_MS))
  }
  return stop(`${address}/api/health never answered with commit ${commit} (last: ${last}). The previous version may still be serving.`)
}

/** The new version answers with this commit, with or without a database as built, and keeps search engines out. */
async function smoke(address, commit, database) {
  const health = await healthOf(address, commit)
  if (health.supabaseConfigured !== Boolean(database)) {
    stop(`${address} says supabaseConfigured=${health.supabaseConfigured}, and this build was made ${database ? 'with' : 'without'} a database.`)
  }
  const landing = await fetch(`${address}/?deploy=${commit}`, { redirect: 'manual' })
  if (!/noindex/i.test(landing.headers.get('x-robots-tag') ?? '')) stop(`${address}/ does not tell search engines to stay out (X-Robots-Tag).`)
  const robots = await (await fetch(`${address}/robots.txt?deploy=${commit}`)).text()
  if (!/^Disallow: \/$/m.test(robots)) stop(`${address}/robots.txt does not close the host:\n${robots}`)
}

const commit = committedState()
const development = developmentConfig()
let database = null
try {
  database = databaseOf(development)
} catch (error) {
  stop(`${CONFIG_FILES.development} ${error instanceof Error ? error.message : String(error)}`)
}

say(`building ${commit.slice(0, 7)} for ${development.name}${database ? '' : ' WITHOUT a database: the sign-in pages will show the setup notice'}`)
run(OPENNEXT, ['build', '--config', DEVELOPMENT_CONFIG], buildEnvironment(process.env, database, commit))

// The build takes minutes: what is deployed must still be that commit and nothing beside it.
if (committedState() !== commit) stop(`the checked-out commit changed during the build (it was ${commit.slice(0, 7)}). Run again.`)

say(`deploying ${development.name}`)
const address = deploy(development)
if (!address) stop('wrangler did not report a workers.dev address, so there is nothing to ask whether it answers.')

await smoke(address, commit, database)
say(`development answers at ${address} with commit ${commit.slice(0, 7)}${database ? '' : ' (no database yet)'}`)
