// The production the Switch script is tried on (`switch-setting.test.mjs`, `switch-drill.test.mjs`): what both hosts say,
// what was put, and a clock that is its sleeps.

export const RUNNER = { GITHUB_ACTIONS: 'true' }
/** What a host says while the build at `servedBy` answers there. */
export const by = (servedBy, extra = {}) => ({ servedBy, databaseAnswers: true, ...extra })
export const both = (site, dashboard = site) => ({ site, dashboard })
/** What both hosts say to the signed question while our server is fit to take the API, and of the body sent with it. */
export const FIT = { servedBy: 'ovh', databaseAnswers: true, edgeAnswers: true, sealedOpens: true }
export const PROVEN = both({ ...FIT, sent: { status: 200, bodyArrives: true } })

/**
 * A production that says `before` until a home is put, then `after`: each entry of `after` once, the last one for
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
    put: async (home) => {
      puts.push(home)
      return !putFails
    },
    sleep: async (milliseconds) => {
      clock += milliseconds
    },
    now: () => clock,
  }
  return { edges, puts, seconds: () => clock / 1000, asked: () => asked, proofs: () => proofs }
}

/** The API with the Worker: where a switch to our server, and a drill of it, begins. */
export const ON_WORKER = both(by('worker'))
/** And on our server: the public site is the Worker's all the same. */
export const ON_OURS = both(by('worker'), by('ovh'))
/** What is put when such a switch does not arrive: the script takes the Worker back itself. */
export const PUT_OVH_THEN_WORKER = ['ovh', 'worker']
export const said = (result) => result.lines.join('\n')
