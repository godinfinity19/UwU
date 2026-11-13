#!/usr/bin/env node
/**
 * Wrangler runs this before it builds a Worker from one of our two files
 * (`build.command` in `wrangler.jsonc` and `wrangler.production.jsonc`), with
 * the command it is running in `WRANGLER_COMMAND`. It answers whether that
 * command may go on (`gateFor`, `environments.mjs`), and a refusal stops
 * wrangler before anything is uploaded, however the command was typed
 * (ADR-101):
 *
 *   - `wrangler types` always goes through: it writes types, runs no bundle;
 *   - a bundle that carries values from `.env` files never runs, not even as
 *     a `wrangler dev --remote` preview (ISSUES `SEC-48`);
 *   - a local `wrangler dev` goes through;
 *   - production is published from a GitHub runner only;
 *   - the development Worker only by `npm run cf:deploy:dev`, with the commit
 *     it checked and the bundle it built still on the disk.
 *
 * Out of its reach: commands that build nothing (`secret put`, `versions
 * deploy`, `rollback`, `triggers deploy`, `delete`), which act on the
 * development Worker unless production is named; and an environment file that
 * claims to be a GitHub runner, which is a deliberate act (ISSUES §3).
 */
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

import { bundleBakedModes, bundleFingerprint } from './bundle.mjs'
import { gateFor } from './environments.mjs'

/** The bundle wrangler is about to build from: `.open-next` in its working directory, app/. */
const BUNDLE = join(process.cwd(), '.open-next')

const environment = process.argv[2] ?? ''
const verdict = gateFor(environment, process.env, {
  checkedOut: () => execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  bundle: () => bundleFingerprint(BUNDLE),
  baked: () => bundleBakedModes(BUNDLE),
})

if (!verdict.ok) {
  console.error(`\nThe ${environment || 'unnamed'} gate stopped wrangler. ${verdict.message}\n`)
  process.exit(1)
}
