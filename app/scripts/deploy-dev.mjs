#!/usr/bin/env node
/**
 * `npm run cf:deploy:dev`, in app/: publish the commit that is checked out to
 * the DEVELOPMENT environment (ADR-101). Any branch, no merge needed: this is
 * where work is tried before it is approved.
 *
 * The steps and their order are `deploy-development.mjs`, tested there; this
 * file is the computer's side of them: git, the files, the build, wrangler and
 * the network. It runs on a computer, with the login wrangler holds there,
 * until a Cloudflare token for the account exists on GitHub
 * (`docs/OWNER_TASKS.md` د-٢٩). That login can also write production, which
 * is why every step is checked first.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { bundleBakedModes, bundleFingerprint } from './bundle.mjs'
import { Stopped, deployDevelopment } from './deploy-development.mjs'
import { CONFIG_FILES, deployedAddress, readConfig } from './environments.mjs'

const APP = fileURLToPath(new URL('..', import.meta.url))
const REPOSITORY = join(APP, '..')
const DEVELOPMENT_CONFIG = join(APP, CONFIG_FILES.development)
const BUNDLE = join(APP, '.open-next')
const OPENNEXT = join(APP, 'node_modules', '@opennextjs', 'cloudflare', 'dist', 'cli', 'index.js')
const WRANGLER = join(APP, 'node_modules', 'wrangler', 'bin', 'wrangler.js')

/** Run a Node program in app/ to its end, in the terminal, so its questions can be answered. */
function run(program, args, env) {
  const result = spawnSync(process.execPath, [program, ...args], { cwd: APP, env, stdio: 'inherit' })
  if (result.error) throw new Stopped(`${args[0]} could not start: ${result.error.message}`)
  if (result.status !== 0) throw new Stopped(`${args[0]} ended with code ${result.status}`)
}

const readJsonAt = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null)

/** @type {import('./deploy-development.mjs').DeployIO} */
const io = {
  shell: process.env,
  git(args) {
    const result = spawnSync('git', args, { cwd: REPOSITORY, encoding: 'utf8' })
    if (result.error || result.status !== 0) throw new Stopped(`git ${args.join(' ')} failed: ${result.error?.message ?? result.stderr}`)
    return result.stdout
  },
  list: (where) => readdirSync(where === 'app' ? APP : REPOSITORY),
  readJson: (path) => readJsonAt(join(APP, ...path.split('/'))),
  installedVersion: (name) => readJsonAt(join(APP, 'node_modules', ...name.split('/'), 'package.json'))?.version,
  readConfig: (file) => readConfig(join(APP, file)),
  build: (env) => run(OPENNEXT, ['build', '--config', DEVELOPMENT_CONFIG], env),
  bundleFingerprint: () => bundleFingerprint(BUNDLE),
  bakedModes: () => bundleBakedModes(BUNDLE),
  deploy(env, workerName) {
    const folder = mkdtempSync(join(tmpdir(), 'uwu-deploy-'))
    const outputFile = join(folder, 'wrangler-output.json')
    try {
      run(WRANGLER, ['deploy', '--config', DEVELOPMENT_CONFIG], { ...env, WRANGLER_OUTPUT_FILE_PATH: outputFile })
      return existsSync(outputFile) ? deployedAddress(readFileSync(outputFile, 'utf8'), workerName) : null
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  },
  fetch: (url, init) => fetch(url, init),
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  say: (message) => console.log(`\n[cf:deploy:dev] ${message}`),
}

try {
  const { address, commit, database } = await deployDevelopment(io)
  io.say(`development answers at ${address} with commit ${commit.slice(0, 7)}${database ? '' : ', with no database (ADR-102)'}`)
} catch (error) {
  if (!(error instanceof Stopped)) throw error
  console.error(`\ncf:deploy:dev stopped: ${error.message}\n`)
  process.exit(1)
}
