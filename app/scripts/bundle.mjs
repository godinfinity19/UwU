/**
 * The bundle a Worker is built from (`.open-next`, written by
 * `opennextjs-cloudflare build`), as the checks before a publish see it: its
 * fingerprint, and the values it carries from `.env` files (ADR-101). Used by
 * the gate wrangler runs (`wrangler-gate.mjs`) and by the development deploy
 * (`deploy-dev.mjs`). Reads files, writes none, runs nothing it reads.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

import { bakedModes } from './environments.mjs'

/**
 * A fingerprint of every file under `dir`, by path and content, so a bundle
 * swapped or rebuilt between two looks is told apart. Null when there is no
 * bundle.
 * @param {string} dir
 * @returns {string | null}
 */
export function bundleFingerprint(dir) {
  if (!existsSync(dir)) return null
  const files = []
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) walk(path)
      else files.push(relative(dir, path).split(sep).join('/'))
    }
  }
  walk(dir)
  const hash = createHash('sha256')
  for (const path of files.sort()) hash.update(path).update('\0').update(readFileSync(join(dir, path))).update('\0')
  return hash.digest('hex')
}

/**
 * The modes whose values the bundle carries from `.env` files, from the module
 * OpenNext writes for them (`cloudflare/next-env.mjs`), read as text. None
 * when there is no bundle yet.
 * @param {string} dir
 * @returns {string[]}
 */
export function bundleBakedModes(dir) {
  const file = join(dir, 'cloudflare', 'next-env.mjs')
  return existsSync(file) ? bakedModes(readFileSync(file, 'utf8')) : []
}
