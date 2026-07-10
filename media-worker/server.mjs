// Reels Factory media-worker — a small, secure HTTP API around yt-dlp + ffmpeg.
// No shell: every external tool runs via execFile with an argument array (no
// command injection). Auth via a shared secret header. Server-only.
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const run = promisify(execFile)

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

function ytBase() {
  // --remote-components ejs:github lets yt-dlp fetch the official signature/nsig
  // challenge-solver scripts (run via Deno). Required for YouTube formats now.
  const args = ['--no-warnings', '--no-playlist', '--remote-components', 'ejs:github']
  if (POT_BASE_URL) {
    args.push('--extractor-args', `youtubepot-bgutilhttp:base_url=${POT_BASE_URL}`)
  }
  // Prefer live cookies from the persistent browser; fall back to a cookies file.
  if (BROWSER_PROFILE && existsSync(path.join(BROWSER_PROFILE, 'Default', 'Cookies'))) {
    args.push('--cookies-from-browser', `chromium:${BROWSER_PROFILE}`)
  } else if (existsSync(COOKIES)) {
    args.push('--cookies', COOKIES)
  }
  return args
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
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

async function download({ url }) {
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new HttpError(400, 'bad url')

  const { stdout } = await run('yt-dlp', [...ytBase(), '-J', url], EXEC_LIMIT)
  const meta = JSON.parse(stdout)
  const id = meta.id
  if (!isId(id)) throw new HttpError(400, 'bad video id')

  const dir = path.join(DATA, id)
  await mkdir(dir, { recursive: true })

  await run(
    'yt-dlp',
    [
      ...ytBase(),
      '-f',
      'bv*[height<=1080]+ba/b[height<=1080]/b',
      '--merge-output-format',
      'mp4',
      '--write-auto-subs',
      '--sub-langs',
      'ar.*,en.*',
      '--sub-format',
      'vtt',
      '-o',
      path.join(dir, 'source.%(ext)s'),
      url,
    ],
    EXEC_LIMIT,
  )

  const files = await readdir(dir)
  const video = files.find((f) => f.startsWith('source') && f.endsWith('.mp4'))
  const vttFile = files.find((f) => f.endsWith('.vtt'))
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

async function clip({ id, start, end, index }) {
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
  await run(
    'ffmpeg',
    [
      '-y',
      '-ss',
      String(s),
      '-i',
      path.join(dir, src),
      '-t',
      String(e - s),
      '-vf',
      'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      out,
    ],
    EXEC_LIMIT,
  )

  return { id, index: idx, path: out, duration: e - s }
}

async function cleanup({ id }) {
  if (!isId(id)) throw new HttpError(400, 'bad id')
  await rm(path.join(DATA, id), { recursive: true, force: true })
  return { id, cleaned: true }
}

const ROUTES = {
  'POST /download': download,
  'POST /clip': clip,
  'POST /cleanup': cleanup,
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
    if (key === 'GET /health') return send(200, { status: 'ok', service: 'rf-media-worker' })
    if (!secretOk(req.headers['x-worker-secret'])) return send(401, { error: 'unauthorized' })

    const handler = ROUTES[key]
    if (!handler) return send(404, { error: 'not found' })

    const body = req.method === 'POST' ? JSON.parse((await readBody(req)) || '{}') : {}
    const result = await handler(body)
    send(200, result)
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500
    send(status, { error: err.message ?? 'error' })
  }
})

server.listen(PORT, () => console.warn(`media-worker listening on :${PORT}`))
