// The first test file in this repository.
//
// ISSUES.md §7 says it plainly: "zero test files… by our own law, nothing here
// is finished". The first suite deliberately covers a JOINT, not a leaf — this
// classifier is the thing standing between the owner and four hours of looking
// at the wrong system, which is a debt this repo has already paid once (CL-15).
//
// Run: npm run test:worker      (node --test, no dependencies)
import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyYtDlp, failure, FAILURE } from './yt-errors.mjs'

/** An execFile rejection, shaped the way node actually shapes it. */
const ytFailed = (stderr) =>
  Object.assign(new Error(`Command failed: yt-dlp …\n${stderr}`), { stderr })

// ── the five conditions get five different names ────────────────────────────

test('an expired session is named, not reported as a download failure', () => {
  const err = classifyYtDlp(
    ytFailed('ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you’re not a bot.'),
    { hasSession: true },
  )
  assert.equal(err.code, 'COOKIES_EXPIRED')
  assert.equal(err.status, 503)
  assert.match(err.ar, /جلسة يوتيوب/)
})

test('the same bot wall with NO session is MISSING, not EXPIRED', () => {
  // Same stderr, different world: the two need different sentences said to a
  // human ("sign in for the first time" vs "your session lapsed"), so the
  // classifier must not collapse them just because YouTube's text is identical.
  const err = classifyYtDlp(ytFailed('ERROR: Sign in to confirm you are not a bot'), {
    hasSession: false,
  })
  assert.equal(err.code, 'COOKIES_MISSING')
})

test('a down PO-token provider is not blamed on the session', () => {
  const err = classifyYtDlp(ytFailed('WARNING: [youtube] Missing a GVS PO Token'), {
    hasSession: true,
  })
  assert.equal(err.code, 'PO_TOKEN_MISSING')
})

test('a private video is a 4xx — retrying it is not the answer', () => {
  const err = classifyYtDlp(ytFailed('ERROR: [youtube] abc: Private video.'), {
    hasSession: true,
  })
  assert.equal(err.code, 'VIDEO_UNAVAILABLE')
  assert.equal(err.status, 422, 'must NOT be retriable: it will never succeed')
})

test('a real network fault is a retriable 5xx', () => {
  const err = classifyYtDlp(ytFailed('ERROR: unable to download video data: ETIMEDOUT'), {
    hasSession: true,
  })
  assert.equal(err.code, 'NETWORK')
  assert.equal(err.status, 504)
})

// ── the ordering that the whole table depends on ────────────────────────────

test('a bot wall that ALSO looks like a network fault is still COOKIES_EXPIRED', () => {
  // This is the regression the pattern ORDER exists for. yt-dlp emits both
  // lines on a logged-out box; if NETWORK were tested first, every expired
  // session would send someone to check a router that is perfectly fine.
  const err = classifyYtDlp(
    ytFailed(
      'ERROR: [youtube] Unable to download webpage: <urlopen error timed out>\n' +
        'ERROR: Sign in to confirm you’re not a bot. Use --cookies-from-browser.',
    ),
    { hasSession: true },
  )
  assert.equal(err.code, 'COOKIES_EXPIRED')
})

// ── the two silences it must NOT create ─────────────────────────────────────

test('an unrecognised failure is NOT given a category', () => {
  // Returning null makes the caller re-throw the original error untouched.
  // Guessing here would rebuild the exact silent mistranslation being removed.
  assert.equal(classifyYtDlp(ytFailed('ERROR: something nobody has seen before'), {}), null)
})

test('a caller hanging up is never renamed into a YouTube problem', () => {
  const aborted = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })
  assert.equal(classifyYtDlp(aborted, { hasSession: true }), null)
})

// ── the contract every code must honour ─────────────────────────────────────

test('every code carries a distinct Arabic sentence and a sane status', () => {
  const sentences = new Set()
  for (const [code, spec] of Object.entries(FAILURE)) {
    assert.ok(spec.ar?.trim(), `${code} has no Arabic message`)
    assert.ok(spec.en?.trim(), `${code} has no English message`)
    assert.ok(spec.status >= 400 && spec.status < 600, `${code} has status ${spec.status}`)
    sentences.add(spec.ar)
  }
  assert.equal(
    sentences.size,
    Object.keys(FAILURE).length,
    'two codes share one sentence — then naming them apart bought nothing',
  )
})

test('the code is in the message, so a plain log still says which one it was', () => {
  const err = failure('NETWORK', 'ERROR: read error')
  assert.match(err.message, /^NETWORK: /)
  assert.equal(err.code, 'NETWORK')
})

test('an unknown code throws instead of producing an unnamed error', () => {
  assert.throws(() => failure('NOT_A_CODE'), /unknown failure code/)
})
