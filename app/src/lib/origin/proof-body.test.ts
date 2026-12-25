import { describe, expect, it } from 'vitest'

import { PROOF_BODY_BYTES, isProofBody, proofBody } from './proof-body'

/** What a network hands on of a body at a time, often. */
const PIECE = 16 * 1024

describe('the body that proves the way to our server', () => {
  it('is known when it has come whole', () => {
    expect(proofBody()).toHaveLength(PROOF_BODY_BYTES)
    expect(isProofBody(proofBody())).toBe(true)
  })

  it('is not known with a byte missing, added or changed, wherever that is', () => {
    const sent = proofBody()
    const longer = new Uint8Array([...sent, sent[0] as number])
    for (const other of [new Uint8Array(0), sent.subarray(1), sent.subarray(0, -1), longer])
      expect(isProofBody(other)).toBe(false)
    for (const at of [0, PROOF_BODY_BYTES / 2, PROOF_BODY_BYTES - 1]) {
      const changed = proofBody()
      changed[at] = 0
      expect(isProofBody(changed), String(at)).toBe(false)
    }
  })

  it('is not known when two of its pieces change places', () => {
    const sent = proofBody()
    const mixed = proofBody()
    mixed.set(sent.subarray(PIECE, 2 * PIECE), 0)
    mixed.set(sent.subarray(0, PIECE), PIECE)
    expect(isProofBody(mixed)).toBe(false)
  })

  it('is plain letters: a filter on the way must not take it for an attack', () => {
    expect(new TextDecoder().decode(proofBody())).toMatch(/^[a-z]+$/)
  })
})
