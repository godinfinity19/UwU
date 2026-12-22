// yt-dlp's arguments, its error lines and its probe output, as the protocol reads them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { commonArgs, probeArgs, downloadArgs, classifyError, extractIpParams, parseProbe, redact, runYtDlp } from '../lib/ytdlp.mjs'

test('every run uses one proxy, no cookies, IPv4 and the sleep preset', () => {
  assert.deepEqual(commonArgs('http://127.0.0.1:18080'), [
    '--ignore-config', '--no-cookies', '--proxy', 'http://127.0.0.1:18080', '-4', '--no-playlist',
    '-t', 'sleep', '--retries', '3', '--fragment-retries', '3',
  ])
  assert.ok(!commonArgs('x').includes('--no-check-certificates'))
})

test('deno and ffmpeg can be named by path', () => {
  const args = commonArgs('http://p:1', { deno: 'C:\\uwu\\bin\\deno.exe', ffmpeg: 'C:\\uwu\\bin\\ffmpeg.exe' })
  assert.equal(args[args.indexOf('--js-runtimes') + 1], 'deno:C:\\uwu\\bin\\deno.exe')
  assert.equal(args[args.indexOf('--ffmpeg-location') + 1], 'C:\\uwu\\bin\\ffmpeg.exe')
  assert.ok(!commonArgs('http://p:1').includes('--js-runtimes'))
})

test('a probe prints four lines and downloads nothing', () => {
  const args = probeArgs('http://p:1', 'abc')
  assert.equal(args.filter((a) => a === '-O').length, 4)
  assert.equal(args.at(-1), 'https://www.youtube.com/watch?v=abc')
  assert.ok(!args.includes('--no-simulate'))
})

test('downloads carry their format and the throttle', () => {
  const long = downloadArgs('http://p:1', 'long', 'xyz', 'dl')
  assert.ok(long.includes('--limit-rate'))
  assert.equal(long[long.indexOf('-f') + 1], 'ba[abr<=70]/ba')
  assert.equal(downloadArgs('http://p:1', 'small', 'xyz', 'dl')[downloadArgs('http://p:1', 'small', 'xyz', 'dl').indexOf('-f') + 1], 'bv*[height<=360]+ba/b[height<=360]')
})

test('error classes come from the first ERROR line', () => {
  const cases = [
    ['ERROR: [youtube] abc: Sign in to confirm you’re not a bot. Use --cookies-from-browser', 'BOTCHECK'],
    ["ERROR: [youtube] abc: This content isn't available, try again later.", 'RATELIMIT'],
    ['ERROR: unable to download video data: HTTP Error 403: Forbidden', 'HTTP403'],
    ['ERROR: [youtube] abc: Unable to download API page: [SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed', 'TLS'],
    ["ERROR: Unable to download webpage: ('Unable to connect to proxy', OSError('Tunnel connection failed: 407'))", 'PROXY'],
    ['ERROR: [youtube] abc: Video unavailable', 'UNAVAILABLE'],
    ['ERROR: [youtube] ab-407-cdef: Video unavailable', 'UNAVAILABLE'],
    ['ERROR: [youtube] abc: Requested format is not available', 'TOOLING'],
    ['ERROR: something new', 'UNKNOWN'],
  ]
  for (const [line, expected] of cases) {
    assert.equal(classifyError(`WARNING: first\n${line}\nERROR: second`, 1).errorClass, expected, line)
  }
  assert.equal(classifyError('', 0).errorClass, null)
})

test('a stored error line loses credentials and signed URLs', () => {
  const line = 'ERROR: http://u:secret@198.51.100.5:1 https://rr1---sn-x.googlevideo.com/videoplayback?ip=203.0.113.7&sig=AB'
  const out = redact(line)
  assert.ok(!out.includes('secret'))
  assert.ok(!out.includes('sig=AB'))
  assert.equal(classifyError(line, 1).firstError, out)
})

test('ip= values are read from query and path forms', () => {
  const urls = JSON.stringify([
    'https://rr1.googlevideo.com/videoplayback?expire=1&ip=203.0.113.7&id=o',
    'https://rr2.googlevideo.com/videoplayback/expire/1/ip/2001%3Adb8%3A%3A1/id/o',
    'https://i.ytimg.com/sb/abc/storyboard3_L0/default.jpg',
  ])
  assert.deepEqual(extractIpParams(urls).sort(), ['2001:db8::1', '203.0.113.7'])
})

test('a probe output gives availability, the best height, ip values and the heatmap size', () => {
  const stdout = ['public', '[144, 360, null, 1080]', JSON.stringify(['https://x.googlevideo.com/v?ip=203.0.113.7&a=1']), '[0.1, 0.5, 1.0]'].join('\n')
  assert.deepEqual(parseProbe(stdout), { availability: 'public', maxHeight: 1080, ipParams: ['203.0.113.7'], heatmapPoints: 3 })
  assert.deepEqual(parseProbe(''), { availability: null, maxHeight: 0, ipParams: [], heatmapPoints: 0 })
  assert.equal(parseProbe('public\n[720]\n[]\nNA').heatmapPoints, 0)
})

test('a run that would reach YouTube is never started (ADR-173)', async () => {
  // a program that is not there: started, it would answer "cannot start"
  const bin = join(tmpdir(), 'no-such-yt-dlp')
  for (const args of [probeArgs('http://127.0.0.1:18080', 'Ab3_dE-6hJk'), ['--flat-playlist', '-J', 'https://youtu.be/Ab3_dE-6hJk'],
    ['--load-info-json', 'x', 'https://rr1---sn-ab.googlevideo.com/videoplayback'], ['ytsearch5:a channel']]) {
    const run = await runYtDlp({ bin, args })
    assert.equal(run.code, -1)
    assert.match(run.stderr, /^ERROR: refused: youtube-official-only/)
  }
  const other = await runYtDlp({ bin, args: ['--version', 'https://www.youtube.com.example.net/', 'https://www.facebook.com/watch'] })
  assert.match(other.stderr, /cannot start/, 'anything else is started as before')
})
