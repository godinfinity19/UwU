#!/usr/bin/env node
/**
 * Publish the commit that is checked out to the DEVELOPMENT environment
 * (ADR-101): `npm run cf:deploy:dev`, in app/. Any branch, no merge needed:
 * this is where work is tried before it is approved.
 *
 * It runs on a computer, with the login wrangler holds there, until a
 * Cloudflare token for the account exists on GitHub (`docs/OWNER_TASKS.md`
 * د-٢٩). That login can also write production, so every step that could let
 * the two touch is checked first and the script stops at the first that fails:
 *
 *   1. the working tree is clean, so what runs is a commit;
 *   2. no `.env` file is in reach, because OpenNext copies each one into the
 *      bundle whatever it holds (ISSUES `SEC-48`);
 *   3. `wrangler.dev.jsonc` shares nothing with production
 *      (`environments.mjs`);
 *   4. the build gets the development database's public values and nothing
 *      else from the shell that started it.
 *
 * Then it builds, deploys with the development configuration, and asks the
 * address it was given which commit answers.
 */
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { bakedFiles, readConfig, sharedWithProduction } from './environments.mjs'

const APP = fileURLToPath(new URL('..', import.meta.url))
const REPOSITORY = join(APP, '..')
const DEVELOPMENT_CONFIG = join(APP, 'wrangler.dev.jsonc')
const PRODUCTION_CONFIG = join(APP, 'wrangler.jsonc')
const OPENNEXT = join(APP, 'node_modules', '@opennextjs', 'cloudflare', 'dist', 'cli', 'index.js')
const WRANGLER = join(APP, 'node_modules', 'wrangler', 'bin', 'wrangler.js')

/** Names a shell may carry that would change what is built; each is set here or removed. */
const BUILD_INPUTS = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_BUILD_SHA']
const SERVER_SECRETS = ['SUPABASE_SERVICE_ROLE_KEY', 'TOKEN_ENCRYPTION_KEY', 'TOKEN_ENCRYPTION_KEY_PREVIOUS', 'PLATFORM_ADMIN_USER_IDS']

/** How long a new address may take to answer with the new bundle. */
const ANSWER_TRIES = 20
const ANSWER_PAUSE_MS = 3000

function stop(message) {
  console.error(`\ncf:deploy:dev stopped: ${message}\n`)
  process.exit(1)
}

function say(message) {
  console.log(`\n[cf:deploy:dev] ${message}`)
}

/** Run a Node program to its end; its output goes to the terminal, and comes back as text when `keep` is set. */
function run(program, args, { cwd, env, keep = false }) {
  const result = spawnSync(process.execPath, [program, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    stdio: keep ? ['inherit', 'pipe', 'inherit'] : 'inherit',
  })
  if (result.error) stop(`${args[0]} could not start: ${result.error.message}`)
  if (keep && result.stdout) process.stdout.write(result.stdout)
  if (result.status !== 0) stop(`${args[0]} ended with code ${result.status}`)
  return result.stdout ?? ''
}

function git(args) {
  const result = spawnSync('git', args, { cwd: REPOSITORY, encoding: 'utf8' })
  if (result.error || result.status !== 0) stop(`git ${args[0]} failed: ${result.error?.message ?? result.stderr}`)
  return result.stdout.trim()
}

/** 1. A deploy is a commit. */
function checkedOutCommit() {
  const changes = git(['status', '--porcelain'])
  if (changes) {
    stop(`the working tree holds changes that are in no commit:\n${changes}\nCommit first: what runs on the development environment is a commit the repository can point at.`)
  }
  return git(['rev-parse', 'HEAD'])
}

/** 2. Nothing local reaches the bundle. */
function refuseBakedFiles() {
  for (const directory of [APP, REPOSITORY]) {
    const found = bakedFiles(readdirSync(directory))
    if (found.length > 0) {
      stop(`${directory} holds ${found.join(', ')}. OpenNext copies every .env file into the bundle, whatever it holds. Move them away and run again.`)
    }
  }
}

/** 3. The development configuration, once it is known to share nothing with production. */
function developmentConfig() {
  const development = readConfig(DEVELOPMENT_CONFIG)
  const shared = sharedWithProduction(development, readConfig(PRODUCTION_CONFIG))
  if (shared.length > 0) stop(`wrangler.dev.jsonc is not apart from production:\n- ${shared.join('\n- ')}`)
  return development
}

/**
 * 4. Two environments for the two programs. `shell` is the one this script was
 * started in with every build input and server secret taken out; `build` adds
 * the development database's public values and the commit, and nothing else.
 */
function environments(development, commit) {
  const url = String(development.vars?.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
  const key = String(development.vars?.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim()
  if (Boolean(url) !== Boolean(key)) {
    stop('wrangler.dev.jsonc names one of NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY without the other.')
  }
  const shell = { ...process.env }
  for (const name of [...BUILD_INPUTS, ...SERVER_SECRETS]) delete shell[name]
  return {
    hasDatabase: Boolean(url),
    shell,
    build: {
      ...shell,
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_SUPABASE_URL: url,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: key,
      NEXT_PUBLIC_BUILD_SHA: commit,
      // build-time only: satisfies the 32-byte check while pages are generated; the Worker's key is its own secret
      TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
    },
  }
}

/** The health answer of the address, once it carries this commit; stops when it never does. */
async function answerOf(address, commit) {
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
  return stop(`${address}/api/health never answered with commit ${commit} (last: ${last}). The previous bundle may still be serving.`)
}

const commit = checkedOutCommit()
refuseBakedFiles()
const development = developmentConfig()
const { shell, build, hasDatabase } = environments(development, commit)

say(`building ${commit.slice(0, 7)} for ${development.name}${hasDatabase ? '' : ' WITHOUT a database: sign-in pages will show the setup notice'}`)
run(OPENNEXT, ['build', '--config', DEVELOPMENT_CONFIG], { cwd: APP, env: build })

say(`deploying ${development.name}`)
// Started from the repository's root: on an account that has no workers.dev name yet, wrangler takes it
// from the package it is started in, and the root's is the product's name.
const deployed = run(WRANGLER, ['deploy', '--config', DEVELOPMENT_CONFIG], { cwd: REPOSITORY, env: shell, keep: true })
const address = deployed.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/)?.[0]
if (!address) stop('wrangler did not name a workers.dev address, so there is nothing to ask whether it answers')

const health = await answerOf(address, commit)
if (health.supabaseConfigured !== hasDatabase) {
  stop(`${address} says supabaseConfigured=${health.supabaseConfigured}, and this build was made ${hasDatabase ? 'with' : 'without'} a database.`)
}
say(`development answers at ${address} with commit ${commit.slice(0, 7)}${hasDatabase ? '' : ' (no database yet)'}`)
