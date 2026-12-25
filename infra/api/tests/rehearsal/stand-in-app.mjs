// A release whose app is a few lines in place of Next, put on our server by install.sh behind the front of the real one:
// for what no page of the product does when it is asked to, as an answer that begins after minutes or breaks on its way.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'

import { ENGINE } from './scene.mjs'

const { REHEARSAL_APP: APP, REHEARSAL_DIR: WORK } = process.env
const INSTALL = `${WORK}/api/install.sh`
const COMMIT = 'f0'.repeat(20)

/** Written under the stand-in for Next that the front's own tests use (`app/origin/stand-in-release.ts`). */
const DOORS = `
const { setTimeout: wait } = require('node:timers/promises')
const asBefore = exports.getRequestHandlers
const left = {}
const say = (res, said) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(said)) }
const late = (res) => res.writeHead(201, 'Late', { 'content-type': 'text/plain', 'set-cookie': ['one=1; Path=/', 'two=2; Path=/'] })
const doors = {
  // what install.sh asks before it swaps
  api: (req, res) => say(res, { status: 'ok', commit: '${COMMIT}', servedBy: 'ovh', databaseAnswers: true }),
  // begins after so many seconds
  late: async (req, res, seconds) => { await wait(seconds * 1000); late(res).end('at last') },
  // begins after so many seconds, and goes on for five more
  words: async (req, res, seconds) => {
    await wait(seconds * 1000)
    late(res)
    for (const word of ['one ', 'two ', 'three ', 'four ', 'five']) { res.write(word); await wait(1000) }
    res.end()
  },
  // breaks after so many seconds, before it has begun or in the middle of its body
  breaks: async (req, res, seconds, where) => {
    await wait(seconds * 1000)
    if (where === 'midway') { late(res).write('the first half'); await wait(1000) }
    res.destroy()
  },
  // asks an engine that begins its answer after so many seconds
  asks: async (req, res, seconds) => res.end(await (await fetch('${ENGINE}/late/' + seconds)).text()),
  // works until whoever asked has gone
  works: (req, res, name) => { const from = Date.now(); res.on('close', () => { left[name] = Date.now() - from }) },
  left: (req, res) => say(res, left),
  // never lets go of the one thread everything runs on
  hangs: () => { for (;;); },
  // takes memory without an end: what the container may have, or what its heap may
  eats: () => { for (const eaten = []; ;) eaten.push(Buffer.alloc(16 * 1024 * 1024, 1)) },
  fills: () => { for (const filled = []; ;) filled.push({ one: filled.length }) },
}
exports.getRequestHandlers = async (options) => ({
  ...(await asBefore(options)),
  // the tests' own writes a journal as it ends, into a folder nothing can be written to here
  server: { close: async () => {} },
  async requestHandler(req, res) {
    const [, door, ...rest] = req.url.split('/')
    await doors[door](req, res, ...rest)
  },
})`

/** Packs the stand-in as a release and swaps to it. From then on it answers whoever asks the dashboard. */
export async function putStandInApp() {
  const { standInRelease } = await import(`${APP}/origin/stand-in-release.ts`)
  const { packRelease, writeList } = await import(`${APP}/scripts/release.mjs`)
  const release = standInRelease(DOORS)
  const [, running] = /^UWU_RELEASE=(.*)$/m.exec(readFileSync(`${WORK}/api/release.env`, 'utf8'))
  for (const file of ['front.cjs', 'app.env']) copyFileSync(`${running}/${file}`, `${release}/${file}`)
  writeFileSync(`${release}/COMMIT`, `${COMMIT}\n`)
  writeList(release)
  execFileSync(INSTALL, [packRelease({ release, folder: WORK }).archive])
}

/** The real app again, as it was before. */
export const putAppBack = () => execFileSync(INSTALL, ['--back'])
