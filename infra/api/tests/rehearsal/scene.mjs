// Where everything stands in a rehearsal, and how its parts ask and measure. rehearse.sh sets the scene.
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { request } from 'node:https'
import { Readable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'

const addresses = JSON.parse(readFileSync(new URL('addresses.json', import.meta.url), 'utf8'))
export const ENGINE_PORT = 5678
export const TRACKER_PORT = 5679

export const SITE = 'uwumat9.com'
export const DASHBOARD = 'dashboard.uwumat9.com'

/** The same Worker twice, under the site's own names: one that sends the API to our server, one that answers it itself. */
export const HOMES = { ovh: { address: addresses.ovh }, worker: { address: addresses.worker } }
/** The door of our server as anyone who learns its name finds it. */
export const TUNNEL = { address: addresses.tunnel, name: 'origin.uwumat9.com' }
/** A customer's engine, as the app is told of it. */
export const ENGINE = `https://${addresses.outside}:${ENGINE_PORT}`

/** The heaviest clip the app hands on is 200 MiB (`MAX_CLIP_BYTES`). */
export const CLIP_BYTES = 199 * 1024 * 1024
const PIECE = 64 * 1024

/** A clip's bytes, each piece another than the last, so one lost or sent twice changes the sum. */
export function* clipPieces(bytes) {
  for (let from = 0; from < bytes; from += PIECE) {
    const piece = Buffer.alloc(Math.min(PIECE, bytes - from), (from / PIECE) % 251)
    piece.writeUInt32BE(from / PIECE)
    yield piece
  }
}

export function clipSum(bytes) {
  const sum = createHash('sha256')
  for (const piece of clipPieces(bytes)) sum.update(piece)
  return sum.digest('hex')
}

/** A clip's small copy: an MP4 as far as its boxes go, its index before its picture as ffmpeg's `+faststart` leaves it. */
export function smallCopy() {
  const picture = Buffer.concat([...clipPieces(12 * 1024 * 1024)])
  const box = (type, holds) => {
    const head = Buffer.from(`....${type}`, 'latin1')
    head.writeUInt32BE(head.length + holds.length)
    return Buffer.concat([head, holds])
  }
  return Buffer.concat([box('ftyp', Buffer.alloc(24)), box('moov', Buffer.alloc(100_000)), box('mdat', picture)])
}

/**
 * One request over TLS, its answer still to be read. Its body is bytes, or a stream that is sent as it comes. Whoever
 * asked leaves when `signal` says so.
 */
export function open({ address, name = SITE }, { host = DASHBOARD, path = '/', method = 'GET', headers = {}, body, signal } = {}) {
  const where = { host: address, servername: name, ca: certificate(), agent: false, setHost: false, signal }
  return new Promise((resolve, reject) => {
    const asked = request({ ...where, path, method, headers: { host, ...headers } }, (answer) => resolve({ answer, asked }))
    asked.on('error', reject)
    if (body instanceof Readable) body.pipe(asked)
    else asked.end(body)
  })
}

const certificate = () => readFileSync(`${process.env.REHEARSAL_CERTS}/ca.pem`)

/** One request and its whole answer. */
export async function ask(where, options) {
  const started = performance.now()
  const { answer } = await open(where, options)
  const pieces = []
  for await (const piece of answer) pieces.push(piece)
  const body = Buffer.concat(pieces)
  return { status: answer.statusCode, headers: answer.headers, body, text: body.toString('utf8'), ms: Math.round(performance.now() - started) }
}

export const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** The containers of the app that run now, the newest first. */
export const containers = (project = process.env.REHEARSAL_PROJECT) =>
  docker('ps', '--quiet', '--no-trunc', '--filter', 'label=com.docker.compose.service=uwu-app', '--filter', `label=com.docker.compose.project=${project}`).split('\n').filter(Boolean)
export const container = (project) => containers(project)[0]

/** Everything a container of the app has said. */
export const logOf = (id) => execFileSync('sh', ['-c', 'docker logs "$0" 2>&1', id], { encoding: 'utf8' }).trim()
export const lastWordOf = (id) => logOf(id).split('\n').at(-1)

/** Seconds until our server answers for itself again, through the site's own front door. */
export async function secondsUntilItAnswers(within = 90) {
  const started = performance.now()
  for (;;) {
    const { status, text } = await ask(HOMES.ovh, { path: '/api/health' })
    const seconds = (performance.now() - started) / 1_000
    if (status === 200 && JSON.parse(text).servedBy === 'ovh') return Number(seconds.toFixed(1))
    if (seconds > within) throw new Error(`it had not answered after ${within} s`)
    await wait(100)
  }
}

const MIB = 1024 * 1024
/** Where the kernel counts a container's memory: version 2 of its groups (Ubuntu 24.04) first, then version 1. */
const COUNTERS = {
  held: [['anon', 'kernel', 'sock'], ['total_rss', 'memory/memory.kmem.usage_in_bytes']],
  all: [['memory.current'], ['memory/memory.usage_in_bytes']],
  peak: [['memory.peak'], ['memory/memory.max_usage_in_bytes']],
}

/**
 * What the container holds, in MiB: `held` cannot be given back (the heap, streams, sockets), `all` counts the files it
 * read as well, and `peak` is the most `all` has been since the container started.
 */
export function memory(id = container()) {
  const read = 'cd /sys/fs/cgroup; grep -s . memory.current memory.peak memory.stat memory/memory.usage_in_bytes memory/memory.max_usage_in_bytes memory/memory.kmem.usage_in_bytes memory/memory.stat; true'
  const found = new Map(docker('exec', id, 'sh', '-c', read).split('\n').map((line) => line.split(/[: ]/).slice(-2)))
  const version = found.has('memory.current') ? 0 : 1
  const inMiB = (names) => Math.round(names.reduce((sum, name) => sum + Number(found.get(name)), 0) / MIB)
  return Object.fromEntries(Object.entries(COUNTERS).map(([name, versions]) => [name, inMiB(versions[version])]))
}

/** What the container holds, looked at twice a second until it is asked for the most it saw, in MiB over the start. */
export function watchMemory() {
  const id = container()
  const start = memory(id).held
  let most = start
  const looking = setInterval(() => { most = Math.max(most, memory(id).held) }, 500)
  return () => {
    clearInterval(looking)
    return { start, most, more: most - start }
  }
}

/** How often Docker had to start the app again by itself. */
export const restarts = (id = container()) => Number(docker('inspect', id, '--format', '{{.RestartCount}}'))

export const INSTALL = `${process.env.REHEARSAL_DIR}/api/install.sh`
/** The release that stands, put in the place of itself by a copy of its own: a swap, or settings that changed. */
export const swap = () => promisify(execFile)(INSTALL, ['--again'])
