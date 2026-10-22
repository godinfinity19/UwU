// Reels Factory media-worker — a small, secure HTTP API around yt-dlp + ffmpeg.
// No shell: every external tool runs via execFile with an argument array (no
// command injection). Auth via a shared secret header. Server-only.
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { r2PutFile } from './s3.mjs'
import { HttpError, classifyYtDlp, failure } from './yt-errors.mjs'

// Every external tool run is tied to its HTTP request's AbortSignal: when the
// caller disconnects, ONLY that request's child is killed immediately (no CPU
// wasted on work nobody will read, no blanket-kill that could hit a healthy
// sibling encode). execFile's native `signal` option does the SIGTERM for us.
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { ...EXEC_LIMIT, ...opts }, (err, stdout, stderr) => {
      if (err) reject(err)
      else resolve({ stdout, stderr })
    })
  })
}

// Serialize CPU-heavy encodes. n8n fires the 3 /clip requests CONCURRENTLY, but a
// 2-vCPU box must run ONE ffmpeg at a time or it thrashes into a death spiral.
// This mutex queues encodes so they run back-to-back (each still finishes well
// inside the request timeout).
let encodeLock = Promise.resolve()
function withEncodeLock(task) {
  const result = encodeLock.then(task, task)
  encodeLock = result.then(
    () => {},
    () => {},
  )
  return result
}

const PORT = Number(process.env.PORT || 8080)
const SECRET = process.env.WORKER_SECRET || ''
const DATA = process.env.DATA_DIR || '/data'
const COOKIES = process.env.COOKIES_FILE || path.join(DATA, 'cookies.txt')
// Live cookies from the persistent Chromium profile (logged in once by the owner).
const BROWSER_PROFILE = process.env.BROWSER_PROFILE || ''
// bgutil PO-token provider (bypasses YouTube's datacenter-IP "are you a bot"
// check by generating the same Proof-of-Origin token a real browser would).
const POT_BASE_URL = process.env.POT_BASE_URL || ''
const EXEC_LIMIT = { maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 }

// Object storage for clip media (dashboard previews via signed URLs). Two backends
// behind one door: Cloudflare R2 (S3, big files, free egress) is preferred when
// configured; Supabase Storage is the fallback. Same object-key scheme either way,
// so the dashboard reads the stored key against whichever backend is active.
const R2 =
  process.env.R2_ACCOUNT_ID &&
  process.env.R2_ACCESS_KEY_ID &&
  process.env.R2_SECRET_ACCESS_KEY &&
  process.env.R2_BUCKET
    ? {
        accountId: process.env.R2_ACCOUNT_ID,
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
        bucket: process.env.R2_BUCKET,
      }
    : null
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || ''
const STORAGE_BUCKET = process.env.STORAGE_BUCKET || 'clips'
const STORAGE_ENABLED = Boolean(R2) || Boolean(SUPABASE_URL && SUPABASE_SERVICE_KEY)

// ---- Clip enhancement (free, CPU): denoise + contrast-adaptive sharpen + a moody
//      cinematic grade + clean, loudness-normalized audio. Tunable via env.
const ENHANCE = process.env.ENHANCE !== '0' // on by default
// High quality is safe now that the encode mutex serializes ffmpeg (no thrash).
// At a FIXED CRF the x264 preset changes speed/size, not visual quality — so
// `faster` renders ~2x quicker than `medium` at the same CRF-17 target (files
// come out ~20% larger; R2 absorbs that). Big timeout headroom on 2 vCPU.
const ENC_PRESET = process.env.ENC_PRESET || 'faster'
const ENC_CRF = process.env.ENC_CRF || '17' // visually high quality (near-lossless at 1080)
// Crop the 9:16 window FIRST, then scale — lanczos processes ~3x fewer pixels
// than scale-then-crop on a 16:9 source, sampling the exact same source region
// (quality-neutral, big speedup). min() handles any orientation exactly.
const VF_BASE = "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=1080:1920:flags=lanczos,setsar=1"
// Clean + vibrant grade: light denoise (preserves detail) → contrast-adaptive
// sharpen (crisp) → natural, punchy colors (no dull/desaturated cast, no vignette).
const VF_ENHANCE =
  ',hqdn3d=1.5:1.2:4:4,cas=0.5' +
  ',eq=contrast=1.04:brightness=0.01:saturation=1.14:gamma=0.98'
// Clear, clean VOICE: de-rumble → gentle denoise (hiss/hum) → cut mud → boost
// presence + air (fixes the "muffled" sound) → gentle compression → EBU R128
// loudness → true-peak limit. (Steady background hiss is removed; overlapping
// human speech can't be fully removed by any filter.)
const AF_ENHANCE =
  'highpass=f=90,afftdn=nr=10:nf=-25,' +
  'equalizer=f=200:t=q:w=1:g=-2.5,equalizer=f=3500:t=q:w=1.4:g=3.5,equalizer=f=9000:t=h:g=2,' +
  'acompressor=threshold=-18dB:ratio=3:attack=15:release=200,' +
  'loudnorm=I=-14:TP=-1.5:LRA=11,alimiter=limit=0.97'

/** Run yt-dlp and let it say what went wrong in a word we chose. */
async function runYtDlp(args, opts = {}) {
  try {
    return await run('yt-dlp', args, opts)
  } catch (err) {
    // The session fact is read HERE and handed in, so the classifier itself
    // stays pure — that is what lets it be tested without a filesystem.
    throw classifyYtDlp(err, { hasSession: cookieState().state !== 'missing' }) ?? err
  }
}

// ── the YouTube session: where it comes from, and what is wrong with it ─────

/**
 * The cookie names a SIGNED-IN YouTube session actually rides on. A cookie file
 * that exists but carries none of these is not a session — it is the export of
 * a logged-out browser. That is a different problem from having no file at all,
 * and it needs a different sentence said to a human, so the two are separated
 * here rather than both collapsing into "no cookies".
 */
const SESSION_COOKIE_NAMES = ['SID', 'SAPISID', '__Secure-1PSID', '__Secure-3PSID']

/** A Netscape cookie file is a few KB. Anything far bigger is not read. */
const MAX_COOKIE_FILE_BYTES = 5 * 1024 * 1024

/**
 * Where a YouTube session could come from, and whether it is usable:
 *   `ok`      — usable; `args` are the yt-dlp flags that authenticate
 *   `expired` — a cookie file is there but holds no session cookie
 *   `missing` — neither the browser profile nor a cookie file exists
 *
 * WHY the browser path can never report `expired`: its cookie store is a SQLite
 * database, and reading it here would need either a dependency or a hand-rolled
 * parser to answer a question yt-dlp itself answers a second later. For that
 * path expiry is DETECTED from the failure (`classifyYtDlp`), not predicted
 * before it. Saying that plainly beats a check that looks thorough and silently
 * always returns `ok`.
 */
function cookieState() {
  if (BROWSER_PROFILE && existsSync(path.join(BROWSER_PROFILE, 'Default', 'Cookies'))) {
    return {
      args: ['--cookies-from-browser', `chromium:${BROWSER_PROFILE}`],
      state: 'ok',
      source: 'browser',
    }
  }
  if (existsSync(COOKIES)) {
    return { args: ['--cookies', COOKIES], state: cookieFileState(), source: 'file' }
  }
  return { args: null, state: 'missing', source: null }
}

/**
 * Read the cookie FILE and decide whether it still represents a login.
 * Netscape format is tab-separated with the name in field 5, so the name is
 * matched as a whole field — a substring test would accept `__Secure-1PSIDTS`
 * (a timestamp companion that survives logout) as proof of a session.
 */
function cookieFileState() {
  let text = ''
  try {
    if (statSync(COOKIES).size <= MAX_COOKIE_FILE_BYTES) text = readFileSync(COOKIES, 'utf8')
  } catch {
    /* Unreadable is treated as unusable below — never as a crash at boot. */
  }
  const present = new Set()
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue
    const fields = line.split('\t')
    if (fields.length >= 7) present.add(fields[5])
  }
  return SESSION_COOKIE_NAMES.some((name) => present.has(name)) ? 'ok' : 'expired'
}

/** True when yt-dlp can authenticate. Checked live: the browser can log out. */
const hasYoutubeCookies = () => cookieState().state === 'ok'

function ytBase() {
  // --remote-components ejs:github lets yt-dlp fetch the official signature/nsig
  // challenge-solver scripts (run via Deno). Required for YouTube formats now.
  const args = ['--no-warnings', '--no-playlist', '--remote-components', 'ejs:github']
  if (POT_BASE_URL) {
    args.push('--extractor-args', `youtubepot-bgutilhttp:base_url=${POT_BASE_URL}`)
  }
  // Prefer live cookies from the persistent browser; fall back to a cookies file.
  //
  // REFUSING HERE IS THE POINT. This used to fall through with no branch for
  // "neither exists", so a logged-out browser produced an ANONYMOUS yt-dlp call
  // — which YouTube answers from a datacenter IP with "Sign in to confirm
  // you're not a bot", surfacing as a generic download failure several layers
  // away from its cause. Refuse rather than issue a request that is known in
  // advance to fail, and name WHICH of the two conditions it is.
  const cookies = cookieState()
  if (cookies.state !== 'ok') {
    throw failure(
      cookies.state === 'expired' ? 'COOKIES_EXPIRED' : 'COOKIES_MISSING',
      `checked the browser profile ${BROWSER_PROFILE || '(BROWSER_PROFILE unset)'} and the cookies file ${COOKIES}`,
    )
  }
  args.push(...cookies.args)
  return args
}

const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s)

function secretOk(header) {
  if (!SECRET || typeof header !== 'string') return false
  const a = Buffer.from(header)
  const b = Buffer.from(SECRET)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function vttTimeToSeconds(t) {
  // HH:MM:SS.mmm or MM:SS.mmm
  const parts = t.trim().split(':').map(Number)
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return Number(t) || 0
}

function parseVtt(vtt) {
  const cues = []
  for (const block of vtt.split(/\r?\n\r?\n/)) {
    const line = block.split(/\r?\n/).find((l) => l.includes('-->'))
    if (!line) continue
    const [rawStart, rawEnd] = line.split('-->').map((x) => x.trim().split(' ')[0])
    const text = block
      .split(/\r?\n/)
      .filter((l) => !l.includes('-->') && l.trim() && l.trim() !== 'WEBVTT')
      .join(' ')
      .replace(/<[^>]+>/g, '') // strip inline timing tags
      .replace(/\s+/g, ' ')
      .trim()
    if (text) cues.push({ start: vttTimeToSeconds(rawStart), end: vttTimeToSeconds(rawEnd), text })
  }
  // de-duplicate consecutive identical lines (YouTube auto-subs repeat)
  return cues.filter((c, i) => i === 0 || c.text !== cues[i - 1].text)
}

async function download({ url }, ctx = {}) {
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new HttpError(400, 'bad url')
  await ensureDiskSpace()

  // Resolve the session ONCE for the whole request, and reuse it for all three
  // yt-dlp calls below.
  //
  // THIS IS NOT A TIDINESS REFACTOR — it fixes a defect the new check exposed.
  // `yt-dlp --cookies <file>` REWRITES that file with the jar it ended with, so
  // asking `ytBase()` again between calls reads a file yt-dlp just replaced.
  // Observed live: metadata succeeds, yt-dlp rewrites the file, and the very
  // next call refuses the download it was in the middle of with COOKIES_EXPIRED
  // — a request failing halfway on a session that never changed. One decision
  // per request also means the answer cannot differ between the checks inside
  // one job, which is the property that makes the code trustworthy at all.
  const ytArgs = ytBase()

  const { stdout } = await runYtDlp([...ytArgs, '-J', url], { signal: ctx.signal })
  const meta = JSON.parse(stdout)
  const id = meta.id
  if (!isId(id)) throw new HttpError(400, 'bad video id')

  const dir = path.join(DATA, id)
  await mkdir(dir, { recursive: true })

  // 1) Video (+audio) — this MUST succeed. No subtitles here so a subtitle
  //    rate-limit can never fail the download.
  await runYtDlp(
    [
      ...ytArgs,
      '-f',
      'bv*[height<=1440]+ba/b[height<=1440]/b',
      '--merge-output-format',
      'mp4',
      '-o',
      path.join(dir, 'source.%(ext)s'),
      url,
    ],
    { signal: ctx.signal },
  )

  // 2) Subtitles / transcript — BEST-EFFORT. A 429 (too many requests) or a
  //    video with no captions must never break the pipeline; the transcript is
  //    a bonus. Narrowed to ar,en (2 tracks, not ~13) + gentle pacing to avoid
  //    the rate-limit that was aborting the whole job.
  await runYtDlp(
    [
      ...ytArgs,
      '--skip-download',
      '--write-auto-subs',
      '--write-subs',
      '--sub-langs',
      'ar,en',
      '--sub-format',
      'vtt',
      '--sleep-requests',
      '1',
      '--retries',
      '5',
      '-o',
      path.join(dir, 'source.%(ext)s'),
      url,
    ],
    // Bounded tighter than the main download: a subtitle rate-limit must not
    // inflate /download latency toward the ceiling.
    { signal: ctx.signal, timeout: 3 * 60 * 1000 },
  ).catch((e) => {
    console.warn('subtitles best-effort failed:', String(e.message || e).split('\n').pop())
  })

  const files = await readdir(dir)
  const video = files.find((f) => f.startsWith('source') && f.endsWith('.mp4'))
  // Deterministic transcript pick: Arabic first (the content language), then
  // English — never "whichever readdir returned first".
  const vttFile =
    files.find((f) => f.endsWith('.ar.vtt')) ??
    files.find((f) => f.endsWith('.en.vtt')) ??
    files.find((f) => f.endsWith('.vtt'))
  if (!video) throw new HttpError(500, 'download produced no mp4')
  const transcript = vttFile ? parseVtt(await readFile(path.join(dir, vttFile), 'utf8')) : []

  return {
    id,
    title: meta.title ?? null,
    channel: meta.channel ?? meta.uploader ?? null,
    duration: meta.duration ?? null,
    width: meta.width ?? null,
    height: meta.height ?? null,
    upload_date: meta.upload_date ?? null,
    path: path.join(dir, video),
    has_transcript: transcript.length > 0,
    transcript,
  }
}

// A transient 5xx/429 must not discard a multi-minute encode: uploads are
// idempotent overwrites (PUT / x-upsert), so a bounded backoff retry is safe.
async function withUploadRetry(task) {
  const delays = [500, 3000, 10000]
  for (let attempt = 0; ; attempt++) {
    try {
      return await task()
    } catch (e) {
      const status = e?.status ?? 0
      const retriable = status === 429 || status >= 500 || status === 0
      if (!retriable || attempt >= delays.length) throw e
      console.warn(`upload retry ${attempt + 1} after: ${String(e.message || e).slice(0, 120)}`)
      await new Promise((r) => setTimeout(r, delays[attempt]))
    }
  }
}

async function uploadToStorage(localPath, objectPath, contentType) {
  if (!STORAGE_ENABLED) return null

  // Preferred backend: Cloudflare R2 — STREAMED (constant memory, no OOM on
  // big max-quality clips).
  if (R2) {
    try {
      await withUploadRetry(() => r2PutFile(R2, objectPath, localPath, contentType))
      return objectPath
    } catch (e) {
      throw new HttpError(502, `storage upload failed: ${String(e.message || e).slice(0, 200)}`)
    }
  }

  // Fallback backend: Supabase Storage.
  const bytes = await readFile(localPath)
  return withUploadRetry(async () => {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${objectPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
        apikey: SUPABASE_SERVICE_KEY,
        'Content-Type': contentType,
        'x-upsert': 'true',
      },
      body: bytes,
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new HttpError(502, `storage upload failed (${res.status}): ${detail.slice(0, 200)}`)
    }
    return objectPath
  })
}

// Cut the 9:16 clip and (optionally) enhance it: denoise + sharpen + vibrant
// grade + clean audio. Falls back to a plain fast cut when ENHANCE=0.
async function renderClip(srcPath, outPath, s, e, signal) {
  const vf = ENHANCE ? VF_BASE + VF_ENHANCE : VF_BASE
  const preset = ENHANCE ? ENC_PRESET : 'veryfast'
  const crf = ENHANCE ? ENC_CRF : '23'
  // Duration-aware ceiling: ~8x realtime covers the worst observed encode ratio,
  // so a short clip fails fast while a long one is never timeout-killed mid-way.
  const timeout = Math.max(5 * 60 * 1000, (e - s) * 1000 * 8)
  await run(
    'ffmpeg',
    [
      '-y', '-ss', String(s), '-i', srcPath, '-t', String(e - s),
      '-vf', vf,
      ...(ENHANCE ? ['-af', AF_ENHANCE] : []),
      '-c:v', 'libx264', '-preset', preset, '-crf', crf,
      // loudnorm internally resamples to 192k and would emit 96kHz AAC; pin the
      // platform-standard 48kHz instead.
      '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart',
      outPath,
    ],
    { signal, timeout },
  )
}

// Poster thumbnail (best-effort) — a single frame ~2s into the clip.
async function renderThumbnail(clipPath, thumbPath, len, signal) {
  await run(
    'ffmpeg',
    ['-y', '-ss', String(Math.min(2, len / 2)), '-i', clipPath, '-vframes', '1', '-vf', 'scale=540:960', thumbPath],
    { signal, timeout: 60 * 1000 },
  ).catch(() => {})
}

async function clip({ id, start, end, index }, ctx = {}) {
  if (!isId(id)) throw new HttpError(400, 'bad id')
  const s = Number(start)
  const e = Number(end)
  if (!(s >= 0 && e > s && e - s <= 180)) throw new HttpError(400, 'bad range (0 < len <= 180s)')
  const idx = Number.isInteger(Number(index)) ? Number(index) : 0

  const dir = path.join(DATA, id)
  const files = await readdir(dir).catch(() => [])
  const src = files.find((f) => f.startsWith('source') && f.endsWith('.mp4'))
  if (!src) throw new HttpError(404, 'source not found — download first')

  const out = path.join(dir, `clip_${idx}.mp4`)
  const thumb = path.join(dir, `thumb_${idx}.jpg`)
  // One encode at a time (see withEncodeLock). Extension point: a GPU AI-upscale
  // pass can post-process `out` here later, behind an env flag.
  await withEncodeLock(async () => {
    // The caller may have disconnected while this task sat in the queue — do
    // not burn 5+ minutes of CPU on a response nobody will read.
    if (ctx.signal?.aborted) throw new HttpError(499, 'client disconnected')
    await renderClip(path.join(dir, src), out, s, e, ctx.signal)
    await renderThumbnail(out, thumb, e - s, ctx.signal)
  })

  const storage_path = await uploadToStorage(out, `${id}/clip_${idx}.mp4`, 'video/mp4')
  let thumb_storage_path = null
  if (existsSync(thumb)) {
    thumb_storage_path = await uploadToStorage(thumb, `${id}/thumb_${idx}.jpg`, 'image/jpeg').catch(() => null)
  }

  return { id, index: idx, path: out, storage_path, thumb_storage_path, duration: e - s }
}

async function cleanup({ id }) {
  if (!isId(id)) throw new HttpError(400, 'bad id')
  await rm(path.join(DATA, id), { recursive: true, force: true })
  return { id, cleaned: true }
}

// ── disk hygiene: /data must never fill the box ─────────────────────────────
const REAP_AGE_MS = Number(process.env.REAP_AGE_HOURS || 12) * 60 * 60 * 1000
const MIN_FREE_BYTES = Number(process.env.MIN_FREE_GB || 5) * 1024 * 1024 * 1024

/** Delete job dirs untouched for REAP_AGE_MS — sources/clips are already in
 *  object storage + DB by then; /data is only a working area. */
async function reapOldJobs() {
  try {
    const entries = await readdir(DATA, { withFileTypes: true })
    const cutoff = Date.now() - REAP_AGE_MS
    for (const ent of entries) {
      if (!ent.isDirectory() || !isId(ent.name)) continue
      const dir = path.join(DATA, ent.name)
      const info = await stat(dir).catch(() => null)
      if (info && info.mtimeMs < cutoff) {
        await rm(dir, { recursive: true, force: true }).catch(() => {})
        console.warn(`reaped stale job dir ${ent.name}`)
      }
    }
  } catch (e) {
    console.warn('reaper failed:', String(e.message || e).slice(0, 120))
  }
}
setInterval(reapOldJobs, 30 * 60 * 1000).unref()

/** Refuse new downloads when the disk is nearly full (force-reap first). */
async function ensureDiskSpace() {
  try {
    const fs = await statfs(DATA)
    if (fs.bavail * fs.bsize < MIN_FREE_BYTES) {
      await reapOldJobs()
      const after = await statfs(DATA)
      if (after.bavail * after.bsize < MIN_FREE_BYTES) {
        throw new HttpError(507, 'insufficient disk space on worker')
      }
    }
  } catch (e) {
    if (e instanceof HttpError) throw e
    /* statfs unsupported → skip the guard rather than block downloads */
  }
}

// ── TikTok upload ────────────────────────────────────────────────────────────
// WHY this lives in the worker and not in n8n: n8n's HTTP node streams a binary
// field from disk, which leaves the PUT without a byte-accurate Content-Length,
// and TikTok's range checker rejects the chunk (416; 500 on the final chunk once
// a Code node sets the header by hand). Replaying the identical chunk plan with
// plain fetch is accepted — 206 per chunk, 201 on the last. So the bytes belong
// where a real fetch exists, which is here; pushing media is this service's job
// anyway. n8n now makes one call and gets a publish_id back.
const TIKTOK_INIT_URL = 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/'
/**
 * Direct Post — the video goes live on the profile with the creator's `post_info`
 * (audience, interaction, disclosure) applied. It needs the `video.publish`
 * scope, which TikTok grants only after App Review, so it is an explicit opt-in:
 * `TIKTOK_DIRECT_POST=1`. Without it every upload lands in the creator's Inbox as
 * a draft (`video.upload`) and `post_info` is recorded in the response as
 * `postInfoApplied: false` — the dashboard says so instead of implying the
 * choices took effect (PRD-1).
 */
const TIKTOK_DIRECT_INIT_URL = 'https://open.tiktokapis.com/v2/post/publish/video/init/'
const TIKTOK_DIRECT_POST = process.env.TIKTOK_DIRECT_POST === '1'
/** TikTok caps a Direct Post caption (title) at 2200 characters. */
const TIKTOK_TITLE_MAX = 2200
const TIKTOK_STATUS_URL = 'https://open.tiktokapis.com/v2/post/publish/status/fetch/'
const TIKTOK_MIN_CHUNK = 5 * 1024 * 1024
const TIKTOK_MAX_CHUNK = 64 * 1024 * 1024
// TikTok processes AFTER the bytes land, so the upload's own 201 proves nothing
// about the video. Poll until it commits to an answer. 60s was not enough: a 77MB
// clip was still PROCESSING_UPLOAD at the cutoff and only reached
// SEND_TO_USER_INBOX shortly after (measured). 4 minutes covers it with room.
const TIKTOK_STATUS_TRIES = 80
const TIKTOK_STATUS_INTERVAL_MS = 3000

/**
 * TikTok derives total_chunk_count as floor(video_size / chunk_size), so the LAST
 * chunk absorbs the remainder rather than getting an index of its own. Files that
 * fit in one chunk go whole; anything over 64MB MUST genuinely split (a lone chunk
 * swallowing the rest is rejected with "The chunk size is invalid").
 */
function planChunks(videoSize) {
  if (videoSize <= TIKTOK_MAX_CHUNK) return { chunkSize: videoSize, totalChunkCount: 1 }
  const parts = Math.ceil(videoSize / TIKTOK_MAX_CHUNK)
  const chunkSize = Math.max(TIKTOK_MIN_CHUNK, Math.floor(videoSize / parts))
  return { chunkSize, totalChunkCount: Math.floor(videoSize / chunkSize) }
}

/**
 * The `post_info` block for a Direct Post, from the dashboard's validated choices.
 * Every field is required by TikTok; a missing one is a dashboard bug, so it is
 * refused loudly here rather than defaulted — a default is a choice the creator
 * never saw.
 */
function tiktokPostInfoBlock(postInfo, title) {
  const required = ['privacy_level', 'disable_comment', 'disable_duet', 'disable_stitch', 'brand_content_toggle', 'brand_organic_toggle']
  for (const key of required) {
    if (postInfo == null || typeof postInfo !== 'object' || !(key in postInfo)) {
      throw new HttpError(400, `TIKTOK_DIRECT_POST is on but postInfo.${key} is missing — the dashboard must send the creator's choices`)
    }
  }
  return {
    title: String(title || '').slice(0, TIKTOK_TITLE_MAX),
    privacy_level: String(postInfo.privacy_level),
    disable_comment: Boolean(postInfo.disable_comment),
    disable_duet: Boolean(postInfo.disable_duet),
    disable_stitch: Boolean(postInfo.disable_stitch),
    brand_content_toggle: Boolean(postInfo.brand_content_toggle),
    brand_organic_toggle: Boolean(postInfo.brand_organic_toggle),
  }
}

async function tiktokUpload({ storageUrl, token, title, postInfo }, { signal } = {}) {
  if (!storageUrl) throw new HttpError(400, 'storageUrl is required')
  if (!token) throw new HttpError(400, 'token is required')
  // Mode is decided once, here, and reported back — never inferred by a caller.
  const direct = TIKTOK_DIRECT_POST && postInfo != null
  const initUrl = direct ? TIKTOK_DIRECT_INIT_URL : TIKTOK_INIT_URL

  const media = await fetch(storageUrl, { signal })
  if (!media.ok) throw new HttpError(502, `clip fetch failed: ${media.status}`)
  const buf = Buffer.from(await media.arrayBuffer())
  const videoSize = buf.length
  if (!videoSize) throw new HttpError(502, 'the downloaded clip is empty (0 bytes)')

  const { chunkSize, totalChunkCount } = planChunks(videoSize)
  if (totalChunkCount < 1 || totalChunkCount > 1000) {
    throw new HttpError(400, `cannot plan chunks for ${videoSize} bytes (count=${totalChunkCount})`)
  }

  const initRes = await fetch(initUrl, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      ...(direct ? { post_info: tiktokPostInfoBlock(postInfo, title) } : {}),
      source_info: { source: 'FILE_UPLOAD', video_size: videoSize, chunk_size: chunkSize, total_chunk_count: totalChunkCount },
    }),
    signal,
  })
  const init = await initRes.json().catch(() => ({}))
  // TikTok answers 200 with a non-'ok' error code — status alone proves nothing.
  if (init?.error?.code && init.error.code !== 'ok') {
    throw new HttpError(502, `TikTok init failed: ${init.error.code} — ${init.error.message ?? ''}`)
  }
  const publishId = init?.data?.publish_id
  const uploadUrl = init?.data?.upload_url
  if (!publishId || !uploadUrl) throw new HttpError(502, 'TikTok init returned no publish_id/upload_url')

  for (let i = 0; i < totalChunkCount; i++) {
    const start = i * chunkSize
    const end = i === totalChunkCount - 1 ? videoSize - 1 : (i + 1) * chunkSize - 1
    const slice = buf.subarray(start, end + 1)
    // The upload_url carries its own upload_id/upload_token — NO Authorization here.
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'content-type': 'video/mp4',
        'content-length': String(slice.length),
        'content-range': `bytes ${start}-${end}/${videoSize}`,
      },
      body: slice,
      signal,
    })
    // 206 = stored, more expected. 201 = final chunk in, TikTok starts processing.
    if (res.status !== 206 && res.status !== 201) {
      const body = await res.text().catch(() => '')
      throw new HttpError(
        502,
        `TikTok chunk ${i + 1}/${totalChunkCount} (bytes ${start}-${end}/${videoSize}) rejected with ${res.status} — ${body.slice(0, 200)}`,
      )
    }
  }

  const status = await tiktokAwaitStatus(publishId, token, { signal })
  return {
    publishId,
    videoSize,
    chunkSize,
    totalChunkCount,
    status,
    mode: direct ? 'direct' : 'inbox',
    // True only when TikTok actually received post_info. An inbox draft carries
    // none — the creator finishes those choices inside the TikTok app.
    postInfoApplied: direct,
  }
}

/**
 * Wait for TikTok's verdict on an uploaded video.
 *
 * WHY: the final chunk's 201 only means the bytes arrived. TikTok then transcodes
 * and validates asynchronously and can reject the video outright — so reporting
 * "published" off the 201 tells the owner it worked when nothing reached their
 * account. Terminal states: SEND_TO_USER_INBOX (delivered — it appears as a
 * NOTIFICATION in the TikTok mobile app's Inbox tab, NOT in Drafts) and FAILED.
 * PROCESSING_* means keep waiting.
 */
async function tiktokAwaitStatus(publishId, token, { signal } = {}) {
  let last = 'UNKNOWN'
  for (let i = 0; i < TIKTOK_STATUS_TRIES; i++) {
    const res = await fetch(TIKTOK_STATUS_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ publish_id: publishId }),
      signal,
    })
    const j = await res.json().catch(() => ({}))
    if (j?.error?.code && j.error.code !== 'ok') {
      throw new HttpError(502, `TikTok status check failed: ${j.error.code} — ${j.error.message ?? ''}`)
    }
    last = j?.data?.status ?? 'UNKNOWN'
    if (last === 'SEND_TO_USER_INBOX' || last === 'PUBLISH_COMPLETE') return last
    if (last === 'FAILED') {
      const reason = j?.data?.fail_reason ?? 'no reason given'
      throw new HttpError(502, `TikTok rejected the video: ${reason}`)
    }
    await new Promise((r) => setTimeout(r, TIKTOK_STATUS_INTERVAL_MS))
  }
  // Still processing after the window: the bytes are TikTok's now and it usually
  // lands, so don't fail the run — report the last state and let the owner see it.
  console.warn(`TikTok status still ${last} after ${TIKTOK_STATUS_TRIES} polls (publish_id=${publishId})`)
  return last
}

// ── YouTube upload ───────────────────────────────────────────────────────────
// WHY the worker and not n8n's YouTube node: that node authenticates with n8n's
// own single Google credential — one shared connection, not per-client, that the
// client can't reconnect and that dies whenever its refresh token expires (the
// "reconnect the credential" error). Publishing here with the dashboard's per-org
// OAuth token (auto-refreshed) makes YouTube behave exactly like TikTok: each
// client signs in from the dashboard and owns their own connection.
//
// Uses YouTube's resumable upload: init a session (metadata), then PUT the bytes
// to the returned session URL. A single PUT is fine for our clip sizes.
const YOUTUBE_INIT_URL =
  'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status'

async function youtubeUpload({ storageUrl, token, title, description }, { signal } = {}) {
  if (!storageUrl) throw new HttpError(400, 'storageUrl is required')
  if (!token) throw new HttpError(400, 'token is required')

  const media = await fetch(storageUrl, { signal })
  if (!media.ok) throw new HttpError(502, `clip fetch failed: ${media.status}`)
  const buf = Buffer.from(await media.arrayBuffer())
  if (!buf.length) throw new HttpError(502, 'the downloaded clip is empty (0 bytes)')

  const metadata = {
    snippet: {
      title: (title || 'Reel').slice(0, 100),
      description: (description || '').slice(0, 5000),
      categoryId: '22',
      tags: ['shorts'],
    },
    // Unverified Google apps can only produce PRIVATE uploads (and the video stays
    // locked private until the app passes Google verification) — the direct
    // parallel to TikTok's SELF_ONLY. Keep it private; the owner flips it in Studio.
    status: { privacyStatus: 'private', selfDeclaredMadeForKids: false },
  }

  const initRes = await fetch(YOUTUBE_INIT_URL, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json; charset=UTF-8',
      'x-upload-content-type': 'video/mp4',
      'x-upload-content-length': String(buf.length),
    },
    body: JSON.stringify(metadata),
    signal,
  })
  if (!initRes.ok) {
    const body = await initRes.text().catch(() => '')
    throw new HttpError(502, `YouTube init failed (${initRes.status}): ${body.slice(0, 300)}`)
  }
  const sessionUrl = initRes.headers.get('location')
  if (!sessionUrl) throw new HttpError(502, 'YouTube init returned no upload session URL')

  const putRes = await fetch(sessionUrl, {
    method: 'PUT',
    headers: { 'content-type': 'video/mp4', 'content-length': String(buf.length) },
    body: buf,
    signal,
  })
  const result = await putRes.json().catch(() => ({}))
  if (!putRes.ok || !result.id) {
    throw new HttpError(502, `YouTube upload failed (${putRes.status}): ${JSON.stringify(result).slice(0, 300)}`)
  }
  return { videoId: result.id, privacyStatus: result.status?.privacyStatus ?? 'private', videoSize: buf.length }
}

// WHY the worker (same reason as TikTok/YouTube): Snapchat's Public Profile API
// MANDATES that every media file be AES-256-CBC encrypted (whole file, one
// key/IV, PKCS7) and uploaded as 32MB multipart parts — that needs node:crypto +
// a real multipart fetch, which n8n's HTTP node can't do. The plaintext never
// leaves us; Snapchat gets the ciphertext plus the base64 key/IV at media-create.
//
// Flow (all on businessapi.snapchat.com): resolve profile → create media object
// → ADD each 32MB ciphertext part → FINALIZE → create the Spotlight post.
const SNAP_API = 'https://businessapi.snapchat.com'
const SNAP_CHUNK = 32 * 1024 * 1024 // Snapchat's hard 32MB multipart part size
const SNAP_MAX_SECONDS = 60 // Spotlight AND Story cap at 60s — our clips are 95-120s

// Snapchat answers 200 with a request_status envelope; a non-'SUCCESS' status is a
// failure even on HTTP 200, so status code alone proves nothing (mirrors TikTok).
async function snapExpectOk(res, step) {
  const j = await res.json().catch(() => ({}))
  if (!res.ok || (j.request_status && j.request_status !== 'SUCCESS')) {
    throw new HttpError(502, `Snapchat ${step} failed (${res.status}): ${JSON.stringify(j).slice(0, 300)}`)
  }
  return j
}

// Which Public Profile to post to. Prefer an explicit profileId; otherwise walk
// the documented organization → public_profiles chain and take the first profile.
async function snapResolveProfileId(token, explicit, signal) {
  if (explicit) return explicit
  const headers = { authorization: `Bearer ${token}` }
  const orgs = await fetch(`${SNAP_API}/v1/organizations`, { headers, signal })
    .then((r) => r.json())
    .catch(() => ({}))
  const orgId = orgs?.organizations?.[0]?.organization?.id
  if (!orgId) {
    throw new HttpError(502, 'Snapchat: no organization for this token (is the profile allowlisted for the Public Profile API?)')
  }
  const profs = await fetch(`${SNAP_API}/v1/organizations/${orgId}/public_profiles`, { headers, signal })
    .then((r) => r.json())
    .catch(() => ({}))
  const profileId = profs?.public_profiles?.[0]?.public_profile?.id
  if (!profileId) throw new HttpError(502, 'Snapchat: no public profile found under the organization')
  return profileId
}

// Cap the clip at Snapchat's 60s ceiling with a fast, lossless stream copy (no
// re-encode). Starting at 0 (a keyframe) makes `-c copy -t` reliable; a clip
// already <=60s is copied whole. Temp files live under DATA and are always reaped.
async function snapTrimTo60(inputBuf, signal) {
  const base = path.join(DATA, `_snap_${crypto.randomBytes(8).toString('hex')}`)
  const src = `${base}_in.mp4`
  const out = `${base}_out.mp4`
  try {
    await writeFile(src, inputBuf)
    await run(
      'ffmpeg',
      ['-y', '-i', src, '-t', String(SNAP_MAX_SECONDS), '-c', 'copy', '-movflags', '+faststart', out],
      { signal, timeout: 2 * 60 * 1000 },
    )
    return await readFile(out)
  } finally {
    await rm(src, { force: true }).catch(() => {})
    await rm(out, { force: true }).catch(() => {})
  }
}

async function snapchatUpload({ storageUrl, token, caption, profileId }, { signal } = {}) {
  if (!storageUrl) throw new HttpError(400, 'storageUrl is required')
  if (!token) throw new HttpError(400, 'token is required')

  const media = await fetch(storageUrl, { signal })
  if (!media.ok) throw new HttpError(502, `clip fetch failed: ${media.status}`)
  let buf = Buffer.from(await media.arrayBuffer())
  if (!buf.length) throw new HttpError(502, 'the downloaded clip is empty (0 bytes)')

  // Spotlight/Story reject anything over 60s — cap it before we encrypt.
  buf = await snapTrimTo60(buf, signal)

  // Encrypt the WHOLE file once (AES-256-CBC + PKCS7, Node's default padding —
  // matches `openssl enc -aes-256-cbc -nosalt`). Snapchat decrypts with the
  // base64 key/IV we hand it at media-create; only the ciphertext is uploaded.
  const key = crypto.randomBytes(32)
  const iv = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv)
  const enc = Buffer.concat([cipher.update(buf), cipher.final()])

  const pid = await snapResolveProfileId(token, profileId, signal)
  const jsonHeaders = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }

  // 1) Create the media object (hands Snapchat the key/IV, gets the upload paths).
  const created = await snapExpectOk(
    await fetch(`${SNAP_API}/v1/public_profiles/${pid}/media`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        type: 'VIDEO',
        name: `reel-${Date.now()}`,
        key: key.toString('base64'), // base64 of the RAW key bytes (not hex)
        iv: iv.toString('base64'),
      }),
      signal,
    }),
    'create media',
  )
  const mediaId = created.media_id
  // add_path === finalize_path; both are region-prefixed (/us/v1/...) so we
  // concatenate host + returned path rather than hard-coding the region.
  const addPath = created.add_path
  const finalizePath = created.finalize_path
  if (!mediaId || !addPath || !finalizePath) {
    throw new HttpError(502, 'Snapchat create-media returned no media_id/upload paths')
  }

  // 2) Upload the ciphertext in 32MB multipart parts (action=ADD, 1-indexed).
  //    Don't set content-type manually — let fetch set the multipart boundary.
  const totalParts = Math.max(1, Math.ceil(enc.length / SNAP_CHUNK))
  for (let i = 0; i < totalParts; i++) {
    const slice = enc.subarray(i * SNAP_CHUNK, Math.min((i + 1) * SNAP_CHUNK, enc.length))
    const form = new FormData()
    form.append('action', 'ADD')
    form.append('part_number', String(i + 1))
    form.append('file', new Blob([slice]), `part_${i + 1}`)
    await snapExpectOk(
      await fetch(`${SNAP_API}${addPath}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: form,
        signal,
      }),
      `upload part ${i + 1}/${totalParts}`,
    )
  }

  // 3) Finalize the multipart upload (same URL as ADD, action=FINALIZE).
  const finalizeForm = new FormData()
  finalizeForm.append('action', 'FINALIZE')
  await snapExpectOk(
    await fetch(`${SNAP_API}${finalizePath}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: finalizeForm,
      signal,
    }),
    'finalize upload',
  )

  // 4) Create the Spotlight post referencing the finalized media.
  const spot = await snapExpectOk(
    await fetch(`${SNAP_API}/v1/public_profiles/${pid}/spotlights`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        media_id: mediaId,
        skip_save_to_profile: false, // also save it to the profile grid
        description: String(caption || '').slice(0, 160),
        locale: 'en_US',
      }),
      signal,
    }),
    'create spotlight',
  )

  return { spotlightId: spot.spotlight_id ?? null, mediaId, profileId: pid, parts: totalParts, videoSize: enc.length }
}

// WHY the worker (consistency): Instagram publishes Reels via the Graph API in a
// two-step container→publish flow. IG fetches the video from a public URL itself,
// so unlike Snapchat/TikTok there is NO encryption or chunking — but it still needs
// the container-status polling loop, which belongs here beside the other uploaders.
// Uses the IG business id (igUserId) + the IG/page access token.
const IG_GRAPH = 'https://graph.facebook.com/v25.0'
const IG_STATUS_TRIES = 60
const IG_STATUS_INTERVAL_MS = 3000

async function instagramAwaitContainer(creationId, token, { signal } = {}) {
  let last = 'UNKNOWN'
  for (let i = 0; i < IG_STATUS_TRIES; i++) {
    const res = await fetch(
      `${IG_GRAPH}/${creationId}?fields=status_code&access_token=${encodeURIComponent(token)}`,
      { signal },
    )
    const j = await res.json().catch(() => ({}))
    last = j.status_code || 'UNKNOWN'
    if (last === 'FINISHED') return last
    if (last === 'ERROR' || last === 'EXPIRED') throw new HttpError(502, `Instagram container ${last}`)
    await new Promise((r) => setTimeout(r, IG_STATUS_INTERVAL_MS))
  }
  return last
}

async function instagramUpload({ storageUrl, token, igUserId, caption }, { signal } = {}) {
  if (!storageUrl) throw new HttpError(400, 'storageUrl is required')
  if (!token) throw new HttpError(400, 'token is required')
  if (!igUserId) throw new HttpError(400, 'igUserId is required')

  // 1) Create a REELS container — IG fetches the video from storageUrl itself.
  const createRes = await fetch(`${IG_GRAPH}/${igUserId}/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      media_type: 'REELS',
      video_url: storageUrl,
      caption: String(caption || '').slice(0, 2200),
      access_token: token,
    }),
    signal,
  })
  const created = await createRes.json().catch(() => ({}))
  if (!createRes.ok || !created.id) {
    throw new HttpError(502, `Instagram create failed (${createRes.status}): ${JSON.stringify(created).slice(0, 300)}`)
  }
  const creationId = created.id

  // 2) Wait for IG to finish ingesting the video before publishing.
  const status = await instagramAwaitContainer(creationId, token, { signal })
  if (status !== 'FINISHED') throw new HttpError(502, `Instagram container not ready: ${status}`)

  // 3) Publish the container.
  const pubRes = await fetch(`${IG_GRAPH}/${igUserId}/media_publish`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ creation_id: creationId, access_token: token }),
    signal,
  })
  const pub = await pubRes.json().catch(() => ({}))
  if (!pubRes.ok || !pub.id) {
    throw new HttpError(502, `Instagram publish failed (${pubRes.status}): ${JSON.stringify(pub).slice(0, 300)}`)
  }
  return { mediaId: pub.id, creationId }
}

// Facebook page video — FB fetches the video from the URL itself (like IG), so no
// upload/encryption here. One call to /{pageId}/videos; needs the page id + token.
async function facebookUpload({ storageUrl, token, pageId, description }, { signal } = {}) {
  if (!storageUrl) throw new HttpError(400, 'storageUrl is required')
  if (!token) throw new HttpError(400, 'token is required')
  if (!pageId) throw new HttpError(400, 'pageId is required')
  const res = await fetch(`${IG_GRAPH}/${pageId}/videos`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      file_url: storageUrl,
      description: String(description || '').slice(0, 2200),
      access_token: token,
    }),
    signal,
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.id) {
    throw new HttpError(502, `Facebook publish failed (${res.status}): ${JSON.stringify(j).slice(0, 300)}`)
  }
  return { videoId: j.id }
}

const ROUTES = {
  'POST /download': download,
  'POST /clip': clip,
  'POST /cleanup': cleanup,
  'POST /tiktok-upload': tiktokUpload,
  'POST /youtube-upload': youtubeUpload,
  'POST /snapchat-upload': snapchatUpload,
  'POST /instagram-upload': instagramUpload,
  'POST /facebook-upload': facebookUpload,
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (c) => {
      data += c
      if (data.length > 5 * 1024 * 1024) reject(new HttpError(413, 'body too large'))
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

const server = createServer(async (req, res) => {
  const send = (status, obj) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(obj))
  }
  try {
    const key = `${req.method} ${req.url.split('?')[0]}`
    // `/health` is the only route reachable without the shared secret, so it
    // reports a BOOLEAN and never the paths it checked — an unauthenticated
    // caller does not get to learn this container's filesystem layout.
    // `youtubeCookies: false` is the early warning that downloads are about to
    // start failing, hours before a job actually does.
    if (key === 'GET /health') {
      // `youtubeCookieState` is one of ok | expired | missing. It names a
      // CONDITION, never a path, so it stays safe on this unauthenticated route
      // while letting a monitor tell "nobody ever signed in" apart from "the
      // session lapsed" — which are the same boolean but different call-outs.
      return send(200, {
        status: 'ok',
        service: 'rf-media-worker',
        youtubeCookies: hasYoutubeCookies(),
        youtubeCookieState: cookieState().state,
      })
    }
    if (!secretOk(req.headers['x-worker-secret'])) return send(401, { error: 'unauthorized' })

    const handler = ROUTES[key]
    if (!handler) return send(404, { error: 'not found' })

    // Tie all child processes to this request's lifetime: if the caller
    // disconnects, abort exactly this request's work (nothing else).
    // NOTE: must be the RESPONSE 'close' — `req.on('close')` fires as soon as
    // the request body is fully read (Node ≥16), which would abort every job
    // instantly. `res` closes only on completion or a torn connection.
    const ac = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) ac.abort()
    })

    const body = req.method === 'POST' ? JSON.parse((await readBody(req)) || '{}') : {}
    const result = await handler(body, { signal: ac.signal })
    send(200, result)
  } catch (err) {
    const named = err instanceof HttpError
    const status = named ? err.status : 500
    // `code` and `ar` are only ever emitted for errors WE named. Node attaches
    // its own `code` (ENOENT, ABORT_ERR…) to anything that throws, and passing
    // that through as if it were one of ours would put a machine identifier in
    // the field callers are meant to branch on — a lie with a stable name.
    send(status, {
      error: err.message ?? 'error',
      ...(named && err.code ? { code: err.code } : {}),
      ...(named && err.ar ? { ar: err.ar } : {}),
    })
  }
})

// n8n fires the 3 /clip requests at once but the mutex serializes them, so the
// LAST request stays open for (2 prior encodes + its own) ≈ up to ~24 min. Lift
// the request timeout well past that (and past the 15-min per-ffmpeg EXEC_LIMIT)
// so a queued /clip is never aborted mid-wait ("connection aborted").
server.requestTimeout = 40 * 60 * 1000
server.headersTimeout = 0

server.listen(PORT, () => {
  console.warn(`media-worker listening on :${PORT}`)
  /* Say it at boot, where a deploy log is actually read, instead of waiting for
     the first download to fail with an error that points somewhere else — and
     say WHICH of the two it is, because "sign in for the first time" and "your
     session lapsed" send someone to the same screen for different reasons.

     This warns rather than exits ON PURPOSE, and the reason is a deviation
     worth stating: the five upload routes (TikTok, YouTube, Snapchat, Instagram,
     Facebook) and /clip do not touch YouTube cookies at all. Killing the process
     over a missing YouTube session would take publishing down for an ingest
     problem — a bigger silent failure than the one being fixed. Ingest itself
     still fails CLOSED, per request, with a named code. */
  const { state } = cookieState()
  if (state !== 'ok') {
    console.warn(
      state === 'expired'
        ? '⚠ YouTube session EXPIRED (cookie file present, no session cookie) — ' +
            'every /download will be refused with COOKIES_EXPIRED until someone ' +
            'signs in again in the persistent Chromium.'
        : '⚠ no YouTube session at all — every /download will be refused with ' +
            'COOKIES_MISSING until someone signs in to YouTube once in the ' +
            'persistent Chromium.',
    )
  }
})
