/**
 * The body the way to our own server is proven with before the API is sent there (`scripts/switch-setting.mjs`): our
 * server's health door knows it when every byte of it has come, each in its place.
 *
 * Imports nothing: the script loads it in plain Node.
 */

/** More than the front takes for a small body (`origin/crowd.ts`), so it goes in as an upload does; and no more than that. */
export const PROOF_BODY_BYTES = 70_000

const FIRST_LETTER = 'a'.charCodeAt(0)
/** Divides no power of two, which is how programs cut a body: a piece of it in another's place shows. */
const LETTERS = 23

/** Plain letters, which no filter on the way takes for an attack. */
const letterAt = (place: number): number => FIRST_LETTER + (place % LETTERS)

export function proofBody(): Uint8Array {
  return Uint8Array.from({ length: PROOF_BODY_BYTES }, (_, place) => letterAt(place))
}

export function isProofBody(bytes: Uint8Array): boolean {
  return bytes.length === PROOF_BODY_BYTES && bytes.every((byte, place) => byte === letterAt(place))
}
