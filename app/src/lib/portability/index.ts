/**
 * ── A person's export of their own videos: the grant, its exports, what is next ──
 *
 * The door of this folder. For a video that waits: `readGrant`, then `readExportFor` for the export that answers it,
 * and `nextStep` says what to do. `takeTurn` takes the right to call Google for it, and `keepStarted`, `keepTooSoon`
 * and `keepAnswer` write what Google said. The calls to Google are another folder's, and `lib/google-way/` joins the two.
 */

export { exportAddresses, hasAddresses, keepAnswer, keepStarted, keepTooSoon, readExport, readExportFor, takeTurn, type Turn, type VideoWaiting } from './exports';
export { endGrant, grantTokens, keepGrant, keepRenewedToken, readGrant, readGrants, readGrantsLeaving, removeGrant, type GrantPlace, type NewGrant } from './grants';
export { holds as grantHolds, nextStep, serves, type GiveUpWord, type NextStep, type Waiting } from './next-step';
export type { Call, ExportAnswer } from './transitions';
