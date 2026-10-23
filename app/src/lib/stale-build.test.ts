import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import { describe, expect, it } from 'vitest'

import { isFromEarlierBuild } from './stale-build'

describe('isFromEarlierBuild', () => {
  it('recognises the error Next throws for a server action the new build does not have', () => {
    expect(isFromEarlierBuild(new UnrecognizedActionError('Server Action "abc" was not found on the server.'))).toBe(true)
  })

  it('recognises a chunk that is no longer there', () => {
    const chunk = Object.assign(new Error('Loading chunk 4512 failed.'), { name: 'ChunkLoadError' })
    expect(isFromEarlierBuild(chunk)).toBe(true)
    expect(isFromEarlierBuild(new Error('Loading CSS chunk app-layout failed'))).toBe(true)
  })

  it('leaves every other failure to the ordinary error page', () => {
    expect(isFromEarlierBuild(new Error('The workspace could not be loaded'))).toBe(false)
    expect(isFromEarlierBuild('Server Action "abc" was not found on the server.')).toBe(false)
    expect(isFromEarlierBuild(null)).toBe(false)
  })
})
