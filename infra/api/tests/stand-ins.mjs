// The programs the scripts beside this folder call, as small stand-ins on the PATH: a seal that only its own name opens,
// a Docker (stand-in-docker.cjs), and a systemd that knows which units are on and whether the clock is in step. What the real ones do with these scripts
// is shown by rehearse.sh.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const INFRA = fileURLToPath(new URL('..', import.meta.url))

const SEAL = `
const { readFileSync, writeFileSync } = require('node:fs')
const [verb, ...rest] = process.argv.slice(2)
const name = rest.find((one) => one.startsWith('--name=')).slice(7)
const [from, to] = rest.filter((one) => !one.startsWith('--'))
if (process.env.SEAL_BRINGS) writeFileSync(process.env.SEAL_BRINGS, 'came later')
if (verb === 'encrypt') writeFileSync(to, 'sealed for ' + name + ':' + (process.env.SEAL_BREAKS ? '' : readFileSync(from, 'base64')))
else {
  const [owner, value] = readFileSync(from, 'utf8').split(':')
  if (owner !== 'sealed for ' + name) { console.error('it was sealed under another name'); process.exit(1) }
  process.stdout.write(Buffer.from(value, 'base64'))
}`

const DOCKER = `require(${JSON.stringify(fileURLToPath(new URL('stand-in-docker.cjs', import.meta.url)))})`

const SYSTEMCTL = `
const { readFileSync } = require('node:fs')
const { enabled = [] } = JSON.parse(readFileSync(process.env.DOCKER_WORLD, 'utf8'))
process.exit(enabled.includes(process.argv.at(-1)) ? 0 : 1)`

// a machine that knows whether its clock is in step says so; one that does not (a container, this sandbox) ends with 1
const TIMEDATECTL = `
const { readFileSync } = require('node:fs')
const { clock = 'yes' } = JSON.parse(readFileSync(process.env.DOCKER_WORLD, 'utf8'))
if (process.argv.slice(2).join(' ') !== 'show --property=NTPSynchronized --value' || clock === 'unknown') process.exit(1)
console.log(clock)`

const CHOWN = `require('node:fs').appendFileSync(process.env.CHOWN_JOURNAL, process.argv.slice(2).join(' ') + '\\n')`

/** A folder of its own with the stand-ins in \`bin\`, gone when the test is over. */
export function standIns(t) {
  const work = mkdtempSync(join(tmpdir(), 'uwu-infra-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  mkdirSync(join(work, 'bin'))
  for (const [name, body] of Object.entries({ 'systemd-creds': SEAL, docker: DOCKER, systemctl: SYSTEMCTL, timedatectl: TIMEDATECTL, chown: CHOWN })) {
    writeFileSync(join(work, 'bin', name), `#!${process.execPath}\n${body}\n`, { mode: 0o755 })
  }
  const env = { PATH: `${join(work, 'bin')}${delimiter}${process.env.PATH}`, CHOWN_JOURNAL: join(work, 'chown') }
  return { work, env }
}

/** A value as the stand-in seals it under its name. */
export const sealed = (name, value) => `sealed for ${name}:${Buffer.from(value).toString('base64')}`

/**
 * Lays the scripts out in a folder of their own, as they lie on the server, under these names (names.env). The first
 * install's own places are a real server's, so the copy is given others: a test that finds a fault must not write there.
 */
export function layOut(home, names) {
  cpSync(INFRA, home, { recursive: true, filter: (file) => !/\/(?:releases|tests|names\.env)$/.test(file) })
  writeFileSync(join(home, 'lib.sh'), read(home, 'lib.sh').replace(/^(UWU_\w+=)(\/\S+)/gm, `$1${home}-first$2`))
  writeFileSync(join(home, 'names.env'), Object.entries(names).map(([name, value]) => `${name}=${value}\n`).join(''))
}

/** Runs a script as root would on the server: its exit code and everything it said. */
export function run(script, args, env) {
  const { status, stdout, stderr } = spawnSync('bash', [script, ...args], { env, encoding: 'utf8' })
  return { status, said: stdout + stderr }
}

/** The same as the first process of a group of its own, as a line gives it: a signal can reach all of it and no more. */
export function runOnALine(script, args, env, isRead) {
  const line = spawn('bash', [script, ...args], { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  for (const words of [line.stdout, line.stderr]) {
    if (isRead) words.setEncoding('utf8').on('data', (more) => (said += more))
    else words.destroy()
  }
  const ended = once(line, 'exit').then(([status]) => ({ status, said }))
  return Object.assign(ended, { pid: line.pid })
}

export const read = (...parts) => readFileSync(join(...parts), 'utf8')
