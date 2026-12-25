import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { analyzeInput } from './media-analyze'

/** The Rust runtime checks an excerpt before it sends one: both sides must say the same of each in its contract. */

const contract = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../runtime/vault/tests/contract/functions.json', import.meta.url)), 'utf8')) as {
  excerpts: { taken: unknown[]; refused: unknown[] }
}

describe('the excerpts in the runtime’s contract', () => {
  it.each(contract.excerpts.taken.map((input, at) => [at, input] as const))('takes excerpt %i', (_at, input) => {
    expect(analyzeInput.safeParse(input).success).toBe(true)
  })

  it.each(contract.excerpts.refused.map((input, at) => [at, input] as const))('refuses excerpt %i', (_at, input) => {
    expect(analyzeInput.safeParse(input).success).toBe(false)
  })
})
