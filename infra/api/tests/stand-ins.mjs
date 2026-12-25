// The programs the scripts beside this folder call, as small stand-ins on the PATH: a seal that only its own name opens,
// a Docker whose containers are lines in a file, and a systemd that knows which units are on. What the real ones do with
// these scripts is shown by rehearse.sh.
import { spawnSync } from 'node:child_process'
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

const DOCKER = `
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs')
const { basename } = require('node:path')
const world = process.env.DOCKER_WORLD
const read = () => JSON.parse(readFileSync(world, 'utf8'))
const state = read()
const keep = () => writeFileSync(world, JSON.stringify(state))
const args = process.argv.slice(2)
const verb = args[0] === 'compose' ? args.find((one) => ['ps', 'rm', 'up'].includes(one)) : args[0]
const told = (line) => appendFileSync(world + '.journal', line + '\\n')
const byId = (id) => state.containers.find((one) => one.id === id)
const project = args[args.indexOf('--project-name') + 1]
const ours = state.containers.filter((one) => one.project === project)
const without = (ids) => { state.containers = state.containers.filter((one) => !ids.includes(one.id)); keep() }
const behaviour = (one) => state.releases[basename(one.release).slice(0, 40)] ?? {}
const ids = args.filter((one) => /^c\\d+$/.test(one))
if (args[0] === 'compose' && verb === 'ps') {
  const all = args.includes('--all')
  for (const one of ours) if (all || one.running) console.log(one.id)
} else if (args[0] === 'compose' && verb === 'rm') without(ours.filter((one) => !one.running).map((one) => one.id))
else if (verb === 'up') {
  const wanted = Number(args[args.indexOf('--scale') + 1].split('=')[1])
  if (state.refuses) { console.error('no such network'); process.exit(1) }
  const names = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith('UWU_')))
  for (let there = ours.length; there < wanted; there += 1) {
    state.containers.push({ id: 'c' + ++state.made, project, release: process.env.UWU_RELEASE, running: true, names })
  }
  keep(); told('up ' + basename(process.env.UWU_RELEASE).slice(0, 4))
} else if (verb === 'inspect') console.log(behaviour(byId(args.at(-1))).state ?? 'running healthy 0')
else if (verb === 'exec') {
  const { commit = basename(byId(ids[0]).release).slice(0, 40), servedBy = 'ovh', databaseAnswers = true } = behaviour(byId(ids[0]))
  console.log(JSON.stringify({ status: 'ok', commit, servedBy, databaseAnswers }))
} else if (verb === 'logs') console.error('its last words')
else if (verb === 'stop') { for (const id of ids) { byId(id).running = false; told('stop ' + id) } keep() }
else if (verb === 'rm') { without(ids); told('rm ' + ids.join(' ')) }
else { console.error('no stand-in for ' + args.join(' ')); process.exit(64) }`

const SYSTEMCTL = `
const { readFileSync } = require('node:fs')
const { enabled = [] } = JSON.parse(readFileSync(process.env.DOCKER_WORLD, 'utf8'))
process.exit(enabled.includes(process.argv.at(-1)) ? 0 : 1)`

const CHOWN = `require('node:fs').appendFileSync(process.env.CHOWN_JOURNAL, process.argv.slice(2).join(' ') + '\\n')`

/** A folder of its own with the stand-ins in \`bin\`, gone when the test is over. */
export function standIns(t) {
  const work = mkdtempSync(join(tmpdir(), 'uwu-infra-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  mkdirSync(join(work, 'bin'))
  for (const [name, body] of Object.entries({ 'systemd-creds': SEAL, docker: DOCKER, systemctl: SYSTEMCTL, chown: CHOWN })) {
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

export const read = (...parts) => readFileSync(join(...parts), 'utf8')
