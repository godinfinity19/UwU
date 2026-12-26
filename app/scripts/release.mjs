/**
 * A release of the app for our own server (`infra/api/`), made from the build the Worker is made from, so both
 * homes run the same code: Next's standalone tree, the static files Next leaves beside it, and our own programs
 * (`PROGRAMS`). It names the commit it was built from and every file with its SHA-256, and `infra/api/install.sh`
 * checks both with `sha256sum` before it starts one. Used by `npm run release:pack` (`pack-release.mjs`).
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { bundle } from '../origin/bundle.ts'

/** Our own programs in a release, by the file each is bundled into; their sources lie in `origin/`. */
const PROGRAMS = {
  'front.cjs': 'main.ts', // the front door, which starts the app behind it
  'ask-door.cjs': 'ask-door-main.ts', // asks that door from outside, before visitors come
  'measure-summary.cjs': 'measure-summary.ts', // what the summary's cache would save
}
const LIST = 'SHA256SUMS'
const A_COMMIT = /^[0-9a-f]{40}$/
/** What a line of an env file holds as it is, whoever reads it: nothing to quote, no `$` and no comment. */
const PLAIN = /^[\w.:/@+,=-]+$/

const digestOf = (/** @type {string} */ file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** Every file under `folder`, by its path from there, sorted. @param {string} folder @returns {string[]} */
const filesOf = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort()

/** Next copies the .env files it found into a standalone build, and what is in them is nobody's to hand on. */
function refuseSecrets(/** @type {string} */ standalone) {
  const found = filesOf(standalone).filter((file) => basename(file).startsWith('.env') && !file.startsWith('node_modules/'))
  if (found.length > 0) throw new Error(`the build carries ${found.join(', ')}: build from a checkout without .env files`)
}

/** Production's plain settings as lines the server's containers read. @param {Record<string, unknown>} settings */
function envLines(settings) {
  const lines = Object.entries(settings).map(([name, value]) => {
    if (typeof value !== 'string' || !PLAIN.test(value)) throw new Error(`the setting ${name} is not plain enough for a line of an env file`)
    return `${name}=${value}\n`
  })
  return lines.join('')
}

/**
 * Lays a release out in the folder `release`, which is emptied first.
 * @param {{ app: string; release: string; commit: string; settings: Record<string, unknown> }} options `app` holds the
 *   build (`.next`, `public`); `settings` are production's plain ones, which both homes share
 */
export async function layOutRelease({ app, release, commit, settings }) {
  if (!A_COMMIT.test(commit)) throw new Error('a release names the commit it was built from, whole')
  const standalone = join(app, '.next/standalone')
  if (!existsSync(join(standalone, 'server.js'))) throw new Error('there is no standalone build here: run npm run cf:build first')
  refuseSecrets(standalone)

  rmSync(release, { recursive: true, force: true })
  // the maps hold the sources, for the error tracker alone, which has them from the build
  const isWanted = (/** @type {string} */ file) => !file.endsWith('.map')
  for (const [from, to] of [[standalone, ''], [join(app, '.next/static'), '.next/static'], [join(app, 'public'), 'public']]) {
    cpSync(from, join(release, to), { recursive: true, dereference: true, filter: isWanted })
  }
  for (const [file, source] of Object.entries(PROGRAMS)) {
    await bundle(fileURLToPath(new URL(`../origin/${source}`, import.meta.url)), join(release, file))
  }
  writeFileSync(join(release, 'app.env'), envLines(settings))
  writeFileSync(join(release, 'COMMIT'), `${commit}\n`)
  writeList(release)
}

/** Names every file of a laid out release with its SHA-256, in the shape `sha256sum --check` reads. The last thing done to one. */
export function writeList(/** @type {string} */ release) {
  const listed = filesOf(release).map((file) => `${digestOf(join(release, file))}  ${file}\n`)
  writeFileSync(join(release, LIST), listed.join(''))
}

/**
 * Packs a laid out release into one archive in `folder`, named by its commit, with its digest in a file beside it.
 * @param {{ release: string; folder: string }} options
 * @returns {{ archive: string; digest: string }}
 */
export function packRelease({ release, folder }) {
  const commit = readFileSync(join(release, 'COMMIT'), 'utf8').trim()
  const archive = join(folder, `uwu-app-${commit}.tar.gz`)
  const asRoot = ['--sort=name', '--owner=0', '--group=0', '--numeric-owner', '--mode=u=rwX,go=rX']
  const packed = spawnSync('tar', [...asRoot, '-czf', archive, '-C', release, '.'], { encoding: 'utf8' })
  if (packed.status !== 0) throw new Error(`tar could not pack ${dirname(archive)}: ${packed.error?.message ?? packed.stderr.trim()}`)
  const digest = digestOf(archive)
  writeFileSync(`${archive}.sha256`, `${digest}  ${basename(archive)}\n`)
  return { archive, digest }
}
