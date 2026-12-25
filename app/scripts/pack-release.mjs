#!/usr/bin/env node
/**
 * `npm run release:pack`, in app/, after `npm run cf:build`: makes the release of that same build for our own server,
 * starts it once, and leaves one archive with its digest in `.release/`. The Deploy workflow runs it in the job that
 * builds the Worker.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CONFIG_FILES, readConfig } from './environments.mjs'
import { layOutRelease, packRelease } from './release.mjs'
import { tryRelease } from './try-release.mjs'

const APP = fileURLToPath(new URL('..', import.meta.url))
const FOLDER = join(APP, '.release')

/** The commit the build was stamped with, else the one checked out: the trial finds out if they are not the same. */
const commit = process.env.NEXT_PUBLIC_BUILD_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: APP, encoding: 'utf8' }).trim()

try {
  const release = join(FOLDER, 'laid-out')
  rmSync(FOLDER, { recursive: true, force: true })
  mkdirSync(FOLDER)
  await layOutRelease({ app: APP, release, commit, settings: readConfig(join(APP, CONFIG_FILES.production)).vars })
  await tryRelease({ release })
  const { archive, digest } = packRelease({ release, folder: FOLDER })
  rmSync(release, { recursive: true })
  console.log(`release:pack: ${archive}, ${(statSync(archive).size / 1e6).toFixed(1)} MB, tried once\nsha256 ${digest}`)
} catch (error) {
  console.error(`\nrelease:pack stopped: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
