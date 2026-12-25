/** For the tests of the app's start: a release's folder as the build leaves it, with a stand-in for Next. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, vi } from 'vitest'

/**
 * A Next of a few lines. `/told` answers with what it was started with and `/setting/<NAME>` with one
 * setting; `/asks/<address>` with what became of a request of its own; `/works-on/<ms>` works that long
 * and then answers; the rest is as its name says. What it does it writes in its journal, as it comes, and
 * its end lets go of whatever it still works on.
 */
const STAND_IN_NEXT = `
const { appendFileSync } = require('node:fs')
const write = (word) => appendFileSync('journal', word)
const works = []
const workFor = (ms) => new Promise((resolve) => works.push(setTimeout(resolve, ms)))
const asked = (address) => fetch(address).then((r) => String(r.status), (error) => error.cause?.code ?? error.name)
exports.getRequestHandlers = async (options) => ({
  async requestHandler(req, res) {
    const [, page, rest] = /^\\/([^/]+)(?:\\/(.*))?$/.exec(req.url) ?? []
    if (page === 'broken') throw new Error('a page of ours')
    if (page === 'setting') return void res.end(process.env[rest])
    if (page === 'asks') return void res.end(await asked(decodeURIComponent(rest)))
    if (page === 'never-settles') {
      res.on('close', () => write('left '))
      return new Promise(() => res.write('begun'))
    }
    if (page === 'works-after') {
      res.end('whole')
      await workFor(200)
      return void write('finished ')
    }
    if (page === 'works-on') {
      write('begun ')
      res.on('close', () => write('left '))
      await workFor(Number(rest))
      write('finished ')
    }
    const { __NEXT_PRIVATE_STANDALONE_CONFIG: config, __NEXT_PRIVATE_ORIGIN: origin, NODE_ENV: mode } = process.env
    const said = { options, config: JSON.parse(config), origin, mode, folder: process.cwd(), host: req.headers.host }
    res.end(JSON.stringify(said))
  },
  server: {
    close: async () => {
      works.forEach((work) => clearTimeout(work))
      write('closed')
    },
  },
})`

/** What the build settled, as far as these tests look. */
export const BUILT = {
  config: { compress: true, distDir: './.next', experimental: { trustHostHeader: false, kept: 1 } },
}

/** Makes one in a folder of its own and says where. `more` is written under the stand-in, to change it. */
export function standInRelease(more = ''): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'uwu-release-'))
  const next = path.join(folder, 'node_modules/next/dist/server/lib')
  mkdirSync(next, { recursive: true })
  mkdirSync(path.join(folder, '.next'))
  writeFileSync(path.join(next, 'start-server.js'), `${STAND_IN_NEXT}\n${more}`)
  writeFileSync(path.join(folder, '.next/required-server-files.json'), JSON.stringify(BUILT))
  return folder
}

/** What the stand-in in `folder` has done so far, in its own words. */
export function journalOf(folder: string): string {
  const file = path.join(folder, 'journal')
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

/** Waits until the stand-in in `folder` has written `word`. */
export const untilWritten = (folder: string, word: string): Promise<void> =>
  vi.waitFor(() => expect(journalOf(folder)).toContain(word), 5_000)
