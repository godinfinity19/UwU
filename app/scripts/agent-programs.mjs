/**
 * The agent's programs a build carries as static files, `public/agent/` (ADR-208): each under its own SHA-256, and a
 * list of them whose first is the one a new server is told to bring. The two or fewer after it are the ones production
 * serves now: a deploy takes the files of the version before it away, while a server ordered under that version may
 * still be on its first boot. Written by `npm run agent:build`, read by `next.config.mjs`.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const LIST = 'programs.json'
const KEPT = 3
const DIGEST = /^[0-9a-f]{64}$/
/** The system every server of ours runs, as GitHub names a machine of it; what orders servers names it the same way. */
export const HOST_SYSTEM = 'ubuntu-24.04'
/** The C library of `HOST_SYSTEM` (its cloud image's manifest, 2026-12-24). */
const HOST_GLIBC = { major: 2, minor: 39 }
const ANSWER_MS = 60_000

const digestOf = (/** @type {Uint8Array} */ bytes) => createHash('sha256').update(bytes).digest('hex')
const fileOf = (/** @type {string} */ digest) => `uwu-agent-${digest}`

/**
 * Why a built file must not be given to a host, or null. A build machine newer than the hosts makes a program that
 * does not start on them, and nobody would see it before a server was paid for.
 * @param {Buffer} bytes
 * @returns {string | null}
 */
export function unfitReason(bytes) {
  const isElf64 = bytes.length > 20 && bytes.toString('latin1', 0, 5) === '\x7fELF\x02'
  if (!isElf64 || bytes.readUInt16LE(18) !== 0x3e) return 'it is not a Linux program for x86-64'
  for (const [version, major, minor] of bytes.toString('latin1').matchAll(/GLIBC_(\d+)\.(\d+)/g)) {
    const isNewer = Number(major) > HOST_GLIBC.major || (Number(major) === HOST_GLIBC.major && Number(minor) > HOST_GLIBC.minor)
    if (isNewer) return `it asks for ${version}, and a host has GLIBC_${HOST_GLIBC.major}.${HOST_GLIBC.minor}`
  }
  return null
}

/**
 * Leaves exactly these programs in `dir`, the first being the one a new host is given.
 * @param {string} dir
 * @param {Buffer[]} programs
 */
export function keepPrograms(dir, programs) {
  const kept = new Map(programs.map((bytes) => [digestOf(bytes), bytes]))
  const digests = [...kept.keys()].slice(0, KEPT)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const digest of digests) writeFileSync(join(dir, fileOf(digest)), kept.get(digest))
  writeFileSync(join(dir, LIST), `${JSON.stringify(digests)}\n`)
}

/**
 * The digest of the program this build gives a new host, or null in a checkout that built none.
 * @param {string} dir
 * @returns {string | null}
 */
export function currentProgram(dir) {
  const list = join(dir, LIST)
  return existsSync(list) ? readList(readFileSync(list, 'utf8'))[0] : null
}

/**
 * The programs a deployment serves now, and what could not be brought. A deploy may be the repair of a broken
 * production, so trouble is told and stops nothing.
 * @param {string} origin
 * @returns {Promise<{ programs: Buffer[]; trouble: string[] }>}
 */
export async function servedPrograms(origin) {
  /** @type {Buffer[]} */
  const programs = []
  /** @type {string[]} */
  const trouble = []
  /** @type {string[]} */
  let digests = []
  try {
    const list = await bring(`${origin}/agent/${LIST}`)
    if (list) digests = readList(list.toString('utf8'))
  } catch (error) {
    trouble.push(`${LIST}: ${wordsOf(error)}`)
  }
  for (const digest of digests) {
    try {
      const bytes = await bring(`${origin}/agent/${fileOf(digest)}`)
      if (!bytes) throw new Error('it is listed and not served')
      if (digestOf(bytes) !== digest) throw new Error('its bytes are not the ones it is named for')
      programs.push(bytes)
    } catch (error) {
      trouble.push(`${fileOf(digest)}: ${wordsOf(error)}`)
    }
  }
  return { programs, trouble }
}

const wordsOf = (/** @type {unknown} */ error) => (error instanceof Error ? error.message : String(error))

/** The body at an address, or null when nothing is there. */
async function bring(/** @type {string} */ address) {
  const response = await fetch(address, { signal: AbortSignal.timeout(ANSWER_MS) })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`answered ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

/** @returns {string[]} */
function readList(/** @type {string} */ text) {
  const digests = JSON.parse(text)
  const isOurs = Array.isArray(digests) && digests.length > 0 && digests.length <= KEPT && digests.every((digest) => DIGEST.test(digest))
  if (!isOurs) throw new Error('it is not a list of programs')
  return digests
}
