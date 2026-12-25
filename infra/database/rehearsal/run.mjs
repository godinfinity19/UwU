#!/usr/bin/env node
// The move of the product's database and the way back, rehearsed on this machine with the real site in a real browser.
//
//   node infra/database/rehearsal/run.mjs
//
// Needs Docker, the app's packages (app/node_modules), a Chromium (UWU_CHROME) and the fonts its build downloads. Every
// key, address and person is made up as it runs, in a temporary folder; the two stacks it raises are removed at the end
// (UWU_KEEP=1 leaves them).
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadAppCode } from './lib/app-code.mjs'
import { startMailSink } from './lib/mail.mjs'
import { createReport } from './lib/report.mjs'
import { buildSite, siteSecrets, startSite } from './lib/site.mjs'
import { answering, makeCopyRole, migrate, raiseStacks, recordMigrations, takeDown } from './lib/stacks.mjs'
import { walkA } from './walk/a-before.mjs'
import { walkB } from './walk/b-moving.mjs'
import { walkC } from './walk/c-copy.mjs'
import { walkD } from './walk/d-own.mjs'
import { walkBack } from './walk/e-back.mjs'
import { walkBlocks } from './walk/n-blocks.mjs'
import { walkSettling } from './walk/s-settling.mjs'

/** The second move: paused, copied, serving, and looked at before anyone works there. */
async function walkAgain(world) {
  await world.site.stop()
  world.site = await startSite(world.context, { ...world.secrets, DATABASE_PHASE: 'moving' })
  await walkC(world)
}

const PORTS = { old: 38600, new: 38601, oldDb: 38602, site: 38700, mail: 38625 }
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

async function setUp(world) {
  const { context, report } = world
  takeDown()
  context.mail = await startMailSink(PORTS.mail)
  world.stacks = raiseStacks(context)
  for (const stack of [world.stacks.old, world.stacks.new]) {
    const names = migrate(context, stack)
    report.ok(true, `${stack.project}: ${names.length} migrations`)
    if (stack.side === 'old') recordMigrations(stack, names)
    await answering(stack)
  }
  context.copyPassword = makeCopyRole(context, world.stacks.old)
  buildSite(context, world.stacks)
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  world.app = await loadAppCode(context)
  world.secrets = siteSecrets(context, world.stacks, { encryption: process.env.TOKEN_ENCRYPTION_KEY })
  world.site = await startSite(context, { ...world.secrets, DATABASE_PHASE: 'supabase' })
}

const context = { repo, stackSource: join(repo, 'infra/database/stack'), ports: PORTS, work: mkdtempSync(join(tmpdir(), 'uwu-rehearsal-')), siteUrl: `http://localhost:${PORTS.site}` }
const world = { context, report: createReport() }
let green = false
try {
  await world.report.step('set up: two stacks, the build, the site', () => setUp(world))
  // a phase is one step of this list
  const walks = [
    ['A. supabase', walkA],
    ['B. moving', walkB],
    ['C. the copy', walkC],
    ['S. settling', walkSettling],
    ['E. the way back, from settling', walkBack],
    ['C again. paused, copied, serving', walkAgain],
    ['D. own, then open', walkD],
    ['N. what blocks the way back', walkBlocks],
  ]
  for (const [name, walk] of walks) {
    await world.report.step(name, () => walk(world))
  }
} catch (error) {
  console.error(error.stack)
  console.error(world.site?.log().slice(-3000) ?? '')
} finally {
  green = world.report.summary()
  await world.browser?.close()
  await world.site?.stop().catch((error) => console.error(error.message))
  context.mail?.close()
  if (process.env.UWU_KEEP !== '1') {
    takeDown()
    rmSync(context.work, { recursive: true, force: true })
  }
}
process.exit(green ? 0 : 1)
