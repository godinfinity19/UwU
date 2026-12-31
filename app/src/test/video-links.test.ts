import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { nameOf, read, sourceFiles } from './import-graph'

/**
 * No page, route or action takes a video's link from a person (ADR-252): a video is found by its file, or named on the
 * list of a channel its owner connected. One module reads a video's id out of an address, and only the start of a run
 * uses it, on the address the server has just built.
 */

const READER = 'lib/templates/content-repost/link.ts'

describe('a link to a YouTube video', () => {
  const files = sourceFiles()

  it('is read by the start of a run alone', () => {
    const readers = files.filter((path) => {
      const { imports, later } = read(path)
      return [...imports, ...later].some(({ source }) => source !== null && nameOf(source) === READER)
    })
    expect(readers.map(nameOf)).toEqual(['lib/templates/content-repost/engine.ts'])
  })

  it('has no second reader: no other module knows the short address', () => {
    expect(files.filter((path) => readFileSync(path, 'utf8').includes('youtu.be')).map(nameOf)).toEqual([READER])
  })
})
