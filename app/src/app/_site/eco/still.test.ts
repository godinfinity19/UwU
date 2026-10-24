import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * The hero's still is a picture the scene renders of itself (ADR-084), so it
 * goes stale the moment the scene or the still's moment changes — and a stale
 * still is a jump when the live scene fades in over it. `npm run eco:still`
 * stamps what it rendered from; this holds the stamp to the files as they are.
 */
const sourceHash = (relative: string): string =>
  createHash('sha256')
    .update(readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8').replace(/\r\n/g, '\n'))
    .digest('hex')

describe('the hero still', () => {
  it('was rendered from the scene and the moment as they are now', () => {
    const stamp: unknown = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../scripts/eco-still/stamp.json', import.meta.url)), 'utf8'))
    expect(stamp, 'the scene or its still changed since the stills were rendered: run `npm run eco:still` with the app running').toEqual({
      scene: sourceHash('./scene.ts'),
      still: sourceHash('./still.ts'),
    })
  })
})
