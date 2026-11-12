#!/usr/bin/env node
/**
 * Wrangler runs this before it builds a Worker from one of our two files
 * (`build.command` in `wrangler.jsonc` and `wrangler.production.jsonc`), with
 * the command it is running in `WRANGLER_COMMAND`. It answers whether that
 * command may go on (`gateFor`, `environments.mjs`): a local run always;
 * production's publish from a GitHub runner only; the development Worker's
 * only from `npm run cf:deploy:dev`. A refusal stops wrangler before anything
 * is uploaded, however the deploy was typed (ADR-101).
 *
 * Out of its reach on purpose: `wrangler dev --remote` with production's file,
 * which is a local command by its name and reaches production's bindings. It
 * is a deliberate act, never a slip of the default file.
 */
import { execFileSync } from 'node:child_process'

import { gateFor } from './environments.mjs'

const environment = process.argv[2] ?? ''
const checkedOut = () => execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const verdict = gateFor(environment, process.env, checkedOut)

if (!verdict.ok) {
  console.error(`\nThe ${environment || 'unnamed'} gate stopped wrangler. ${verdict.message}\n`)
  process.exit(1)
}
