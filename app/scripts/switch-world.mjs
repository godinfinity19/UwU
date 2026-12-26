// The production the Switch script is tried on (`switch-setting.test.mjs`, `switch-drill.test.mjs`): what both hosts say,
// what was put, and a clock that is its sleeps.

export const RUNNER = { GITHUB_ACTIONS: 'true' }
export const phase = (databasePhase, extra = {}) => ({ databasePhase, databaseAnswers: true, ownDatabaseAnswers: true, servedBy: 'worker', ...extra })
export const both = (site, dashboard = site) => ({ site, dashboard })
/** What both hosts say to the signed question while our server is fit to take the API, and of the body sent with it. */
export const FIT = { servedBy: 'ovh', databasePhase: 'own', databaseAnswers: true, edgeAnswers: true, sealedOpens: true }
export const PROVEN = both({ ...FIT, sent: { status: 200, bodyArrives: true } })

/**
 * A production that says `before` until the setting is put, then `after`: each entry of `after` once, the last one for
 * good. The clock is the sleeps.
 */
export function world({ before, after = [before], putFails = false, proof = [PROVEN] }) {
  const puts = []
  let proofs = 0
  let clock = 0
  let asked = 0
  const edges = {
    ask: async () => (puts.length === 0 ? before : after[Math.min(asked++, after.length - 1)]),
    prove: async () => proof[Math.min(proofs++, proof.length - 1)],
    put: async (setting, value) => {
      puts.push([setting, value])
      return !putFails
    },
    sleep: async (milliseconds) => {
      clock += milliseconds
    },
    now: () => clock,
  }
  return { edges, puts, seconds: () => clock / 1000, asked: () => asked, proofs: () => proofs }
}

/** The database at home and the API still with the Worker: where a switch to our server, and a drill of it, begins. */
export const OWN_ON_WORKER = both(phase('own'))
/** What is put when such a switch does not arrive: the script takes the Worker back itself. */
export const PUT_OVH_THEN_WORKER = [['API_HOME', 'ovh'], ['API_HOME', 'worker']]
export const said = (result) => result.lines.join('\n')
