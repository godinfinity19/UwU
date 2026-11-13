// yt-dlp for the acceptance rounds: the exact arguments, the error classes, and what a probe says.
// Spawned with an argument array, never through a shell, so format selectors need no quoting.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

/**
 * One proxy URL for the whole run, no cookies, IPv4 to the proxy, the README's polite sleeps.
 * `tools` names deno and ffmpeg by path: a scheduled task may not see a PATH changed after the
 * Task Scheduler started.
 */
export function commonArgs(proxy, tools = {}) {
  return [
    '--ignore-config', '--no-cookies', '--proxy', proxy, '-4', '--no-playlist',
    '-t', 'sleep', '--retries', '3', '--fragment-retries', '3',
    ...(tools.deno ? ['--js-runtimes', `deno:${tools.deno}`] : []),
    ...(tools.ffmpeg ? ['--ffmpeg-location', tools.ffmpeg] : []),
  ]
}

const watch = (id) => `https://www.youtube.com/watch?v=${id}`

/** A metadata probe: four lines on stdout, nothing downloaded (--print implies --simulate). */
export function probeArgs(proxy, id, tools) {
  return [
    ...commonArgs(proxy, tools),
    '-O', '%(availability)s',
    '-O', '%(formats.:.height)j',
    '-O', '%(formats.:.url)j',
    '-O', '%(heatmap.:.value)j',
    watch(id),
  ]
}

/** The three download kinds of the protocol. */
export const DOWNLOADS = {
  small: ['-f', 'bv*[height<=360]+ba/b[height<=360]'],
  production: ['-f', 'bv*[height<=1080]+ba/b[height<=1080]'],
  // Throttled so that one IP-bound media URL stays in use for half an hour or more.
  long: ['-f', 'ba[abr<=70]/ba', '--limit-rate', '20K'],
}

export function downloadArgs(proxy, kind, id, dir, tools) {
  return [...commonArgs(proxy, tools), ...DOWNLOADS[kind], '-o', join(dir, '%(id)s.%(ext)s'), '--print', 'after_move:filepath', watch(id)]
}

// Judged from the first ERROR line, in this order (the protocol's ERROR CLASSES).
const CLASSES = [
  ['BOTCHECK', /confirm you.?re not a bot|LOGIN_REQUIRED|Sign in to confirm/i],
  ['RATELIMIT', /try again later|rate-?limited|HTTP Error 429/i],
  ['HTTP403', /HTTP Error 403/i],
  ['TLS', /CERTIFICATE_VERIFY_FAILED|certificate verify failed|SSLError|\[SSL[:\]]/i],
  ['UNAVAILABLE', /Video unavailable|Private video|This video is private|has been removed/i],
  // Phrases only: a bare "407" would also match a video id such as ab-407-cdef.
  ['PROXY', /Unable to connect to proxy|ProxyError|Tunnel connection failed|Proxy Authentication Required|HTTP Error 407|Connection refused|Remote end closed|timed out|getaddrinfo|Max retries exceeded|WinError 100(53|54|60|61)/i],
  ['TOOLING', /Requested format is not available|Signature extraction failed|nsig|n challenge|Unsupported URL|Unable to extract|JavaScript runtime|JS runtime|ffmpeg|ffprobe/i],
]

/** The class of a failed run: BOTCHECK, RATELIMIT, HTTP403, TLS, PROXY, UNAVAILABLE, TOOLING or UNKNOWN. */
export function classifyError(stderr, exitCode) {
  if (exitCode === 0) return { errorClass: null, firstError: null }
  const lines = String(stderr || '').split(/\r?\n/).filter(Boolean)
  const firstError = lines.find((l) => l.startsWith('ERROR:')) || lines[lines.length - 1] || `exit code ${exitCode}`
  const hit = CLASSES.find(([, re]) => re.test(firstError))
  return { errorClass: hit ? hit[0] : 'UNKNOWN', firstError: redact(firstError) }
}

/** Every value YouTube signed into the media URLs as ip= (query or path form). */
export function extractIpParams(text) {
  const found = new Set()
  for (const m of String(text).matchAll(/[?&]ip=([0-9A-Fa-f:.%]+)/g)) found.add(decodeURIComponent(m[1]))
  for (const m of String(text).matchAll(/\/ip\/([0-9A-Fa-f:.%]+)\//g)) found.add(decodeURIComponent(m[1]))
  return [...found]
}

/** What a probe's four lines say. The signed URLs are reduced to their ip= values here. */
export function parseProbe(stdout) {
  const [availability = null, heights = 'null', urls = '', heatmap = 'null'] = String(stdout).split(/\r?\n/)
  const safe = (s) => {
    try {
      return JSON.parse(s)
    } catch {
      return null
    }
  }
  const h = safe(heights)
  const hm = safe(heatmap)
  return {
    availability: availability && availability !== 'NA' ? availability : null,
    maxHeight: Array.isArray(h) ? Math.max(0, ...h.filter((x) => typeof x === 'number')) : 0,
    ipParams: extractIpParams(urls),
    heatmapPoints: Array.isArray(hm) ? hm.length : 0,
  }
}

/** A proxy credential and any signed media URL out of a line that will be stored. */
export function redact(line) {
  return String(line)
    .replace(/:\/\/[^/@\s]+@/g, '://REDACTED@')
    .replace(/https?:\/\/[^\s"']*googlevideo\.com[^\s"']*/gi, 'https://REDACTED.googlevideo.com/')
}

/** Run yt-dlp and collect its output. Never through a shell. */
export function runYtDlp({ bin = 'yt-dlp', args, timeoutMs = 90 * 60_000 }) {
  const started = Date.now()
  return new Promise((resolve) => {
    const child = spawn(bin, args, { windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.on('error', (e) => {
      clearTimeout(timer)
      resolve({ code: -1, stdout, stderr: `ERROR: cannot start ${bin}: ${e.message}`, ms: Date.now() - started })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? -1, stdout, stderr, ms: Date.now() - started })
    })
  })
}
