#!/usr/bin/env node
/**
 * `npm run agent:build`, in app/, before the app's own build: compiles the agent a server of ours runs and leaves it
 * in `public/agent/` for the build to carry (ADR-208). The Rust toolchain is the machine's; the crates are the lock's.
 *
 * The folders of the machine are taken out of the program (`--remap-path-prefix`), so the same commit under the same
 * toolchain has the same digest wherever it is built.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { currentProgram, keepPrograms, servedPrograms, unfitReason } from './agent-programs.mjs'
import { CONFIG_FILES, readConfig } from './environments.mjs'

const APP = fileURLToPath(new URL('..', import.meta.url))
const RUNTIME = join(APP, '..', 'runtime')
/** Its own folder: these flags would otherwise rebuild what the tests built, and the tests' flags this. */
const TARGET = join(RUNTIME, 'target', 'agent-build')
const KEPT_IN = join(APP, 'public', 'agent')

function stop(/** @type {string} */ why) {
  console.error(`\nagent:build stopped: ${why}\n`)
  process.exit(1)
}

const cargoHome = process.env.CARGO_HOME ?? join(homedir(), '.cargo')
const flags = [`--remap-path-prefix=${RUNTIME}=/runtime`, `--remap-path-prefix=${cargoHome}=/cargo`]
const built = spawnSync('cargo', ['build', '--release', '--locked', '--package', 'uwu-agent', '--target-dir', TARGET], {
  cwd: RUNTIME,
  // the encoded form, which a folder with a space in its name does not cut in two
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
  stdio: 'inherit',
})
if (built.error) stop(`cargo could not start: ${built.error.message}`)
if (built.status !== 0) stop(`cargo ended with code ${built.status}`)

const program = readFileSync(join(TARGET, 'release', 'uwu-agent'))
const unfit = unfitReason(program)
if (unfit) stop(`the program cannot be given to a host: ${unfit}`)

const { programs, trouble } = await servedPrograms(readConfig(join(APP, CONFIG_FILES.production)).vars.DASHBOARD_URL)
for (const line of trouble) {
  // an annotation on the run, since nothing fails: a server ordered under it that has not started yet will not find it
  console.log(`::warning title=An agent program production serves was left out::${line}`)
}
keepPrograms(KEPT_IN, [program, ...programs])
console.log(`agent:build: ${currentProgram(KEPT_IN)}, ${program.length} bytes, beside ${programs.length} from production`)
