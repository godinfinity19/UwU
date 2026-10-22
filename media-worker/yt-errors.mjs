// Naming a YouTube failure, instead of reporting "download failed".
//
// WHY THIS IS ITS OWN FILE: it is the one part of the worker that is PURE —
// text in, a code out, no filesystem, no network, no child process. Keeping it
// here is what makes it testable without yt-dlp, without a browser and without
// a real video (see yt-errors.test.mjs), and it keeps ~100 lines out of
// server.mjs, which is already far past the size the constitution asks for.

export class HttpError extends Error {
  /** `code` is the stable machine identifier; `message` is for a human log. */
  constructor(status, message, code = null) {
    super(message)
    this.status = status
    this.code = code
  }
}

// Five completely different conditions used to arrive as ONE shape — execFile's
// "Command failed: yt-dlp …" with yt-dlp's stderr glued on the end:
//   nobody is signed in · the session expired · the PO-token provider is down ·
//   the video is private · the network is out.
// Each of those sends whoever is on call to a DIFFERENT wrong place, and the
// bill for that is already recorded (ISSUES.md → CL-15): real hours, once, for
// the first one on that list.
//
// So the worker names the condition. `code` is a stable identifier that n8n and
// the dashboard branch on; `ar` is the sentence the owner actually acts on;
// `message` keeps yt-dlp's own last line for whoever is reading a log. The
// three never have to agree on wording to stay correct.
//
// The HTTP status is chosen for what the CALLER should do, not for tidiness:
// 503/504 are retriable and n8n's retry will take them, 422 is not — a private
// video does not become public because you asked twice.
//
// When Sentry arrives — deliberately AFTER SEC-13, because it captures request
// bodies and those still carry plaintext platform tokens today — `code` is the
// fingerprint, so a spike of COOKIES_EXPIRED is a different alert from a spike
// of NETWORK rather than one undifferentiated wall of "download failed".
export const FAILURE = {
  COOKIES_MISSING: {
    status: 503,
    en: 'no YouTube session is available at all',
    ar: 'مفيش جلسة يوتيوب مسجّلة أصلًا، فأي تنزيل هيترفض كأنه بوت. الحل: افتح كروميوم الدائم وسجّل دخول يوتيوب مرة واحدة — الجلسة بتفضل محفوظة بعدها.',
  },
  COOKIES_EXPIRED: {
    status: 503,
    en: 'the YouTube session exists but is no longer valid',
    ar: 'جلسة يوتيوب موجودة بس انتهت — دي مش نفس مشكلة «مفيش كوكيز». الحل: افتح كروميوم الدائم وسجّل دخول تاني؛ الملف القديم لوحده مش كفاية.',
  },
  PO_TOKEN_MISSING: {
    status: 503,
    en: 'the bgutil PO-token provider did not answer',
    ar: 'مزوّد الـPO token (bgutil) مش بيردّ، ومن غيره يوتيوب بيرفض السيرفر كأنه بوت حتى والجلسة سليمة. افحص حاوية bgutil-provider وقيمة POT_BASE_URL.',
  },
  VIDEO_UNAVAILABLE: {
    status: 422,
    en: 'YouTube will not serve this specific video',
    ar: 'الفيديو ده بالذات مش متاح (خاص أو متشال أو للأعضاء بس). المشكلة في الرابط مش في السيرفر — إعادة المحاولة مش هتنفع.',
  },
  NETWORK: {
    status: 504,
    en: 'the network call to YouTube did not complete',
    ar: 'الشبكة قطعت في نصّ الاتصال بيوتيوب. دي مشكلة مؤقتة غالبًا — إعادة المحاولة منطقية هنا، بعكس باقي الأكواد.',
  },
}

/** Build a named failure. `detail` is yt-dlp's own words, kept for the log. */
export function failure(code, detail = '') {
  const spec = FAILURE[code]
  if (!spec) throw new Error(`unknown failure code: ${code}`)
  const tail = String(detail).trim().split('\n').filter(Boolean).pop() ?? ''
  const err = new HttpError(spec.status, `${code}: ${tail.slice(0, 300) || spec.en}`, code)
  err.ar = spec.ar
  return err
}

/**
 * yt-dlp reports what went wrong in prose, on stderr, mixed with progress noise.
 *
 * ORDER IS LOAD-BEARING and the first match wins: an expired session ALSO emits
 * connection-shaped noise ("Unable to download webpage"), so the bot-wall
 * patterns are tested before the network ones — otherwise every logged-out box
 * would report NETWORK and send someone to check a router that is fine.
 */
const YT_PATTERNS = [
  [
    'COOKIES_EXPIRED',
    /sign in to confirm|confirm you'?re not a bot|cookies are no longer valid|please sign in|login required|account cookies are invalid|use --cookies/i,
  ],
  ['PO_TOKEN_MISSING', /po.?token|proof.of.origin|bgutil/i],
  [
    'VIDEO_UNAVAILABLE',
    /video unavailable|private video|removed by the uploader|members-only|join this channel|age.?restricted|not available in your country|has been terminated|does not exist/i,
  ],
  [
    // `etimedout` is listed SEPARATELY from `timed out` on purpose: the errno
    // spelling shares no substring with the prose one, so a pattern that reads
    // as if it covers both covers only the prose. The test suite caught exactly
    // that — which is the whole argument for the suite existing.
    'NETWORK',
    /timed out|timeout|etimedout|econnreset|econnrefused|enotfound|ehostunreach|enetunreach|eai_again|socket hang up|temporary failure in name resolution|network is unreachable|unable to download webpage|read error/i,
  ],
]

/**
 * Turn a failed yt-dlp run into one of the five named failures.
 *
 * @param err          the rejection from execFile (carries `stderr`/`message`)
 * @param hasSession   whether a YouTube session existed at all when it ran —
 *                     passed IN rather than read here, which is the whole
 *                     reason this function stays pure and testable
 * @returns the named HttpError, or `null` when nothing matched.
 *
 * Returning `null` is deliberate: the caller then re-throws the original error
 * untouched. Guessing a category for an unrecognised failure would be exactly
 * the silent mistranslation this function exists to end.
 */
export function classifyYtDlp(err, { hasSession = true } = {}) {
  // A caller hanging up is not a YouTube problem — never rename an abort.
  if (err?.name === 'AbortError' || err?.code === 'ABORT_ERR') return null
  const text = `${err?.stderr ?? ''}\n${err?.message ?? ''}`
  for (const [code, pattern] of YT_PATTERNS) {
    if (!pattern.test(text)) continue
    // A bot-wall with NO session at all is MISSING, not EXPIRED. `ytBase()`
    // normally refuses before we ever get here; this keeps the two apart if it
    // ever does not, because they are two different call-outs.
    if (code === 'COOKIES_EXPIRED' && !hasSession) return failure('COOKIES_MISSING', text)
    return failure(code, text)
  }
  return null
}
