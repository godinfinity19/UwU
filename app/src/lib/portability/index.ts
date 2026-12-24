/**
 * ── A person's export of their own videos: the grant, its exports, what is next ──
 *
 * The door of this folder. `nextStep` says what to do for a video that waits; `takeTurn` takes the right to call
 * Google for it, and `keepStarted`, `keepTooSoon` and `keepAnswer` write what Google said. Not here yet: nothing in
 * the product calls it, and the calls to Google are another folder's.
 */

export { exportAddresses, keepAnswer, keepStarted, keepTooSoon, readLastExport, takeTurn, type Turn } from './exports';
export { endGrant, grantTokens, keepGrant, keepRenewedToken, readGrant, removeGrant, type NewGrant } from './grants';
export { nextStep, type GiveUpWord, type NextStep, type Waiting } from './next-step';
export type { Call, ExportAnswer } from './transitions';
