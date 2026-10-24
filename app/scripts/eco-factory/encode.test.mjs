/**
 * Tests for encode.mjs. Run from the repository root:
 *   node --test app/scripts/eco-factory/encode.test.mjs
 * Frames are rendered with ffmpeg itself; every test works in its own temporary folder.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ENCODER = fileURLToPath(new URL('./encode.mjs', import.meta.url));
const APP_DIR = fileURLToPath(new URL('../../', import.meta.url));
const FPS = 24;
const SIZE = 64;
const LOOP_FRAMES = 24;
const VALIDATION_INDEX = LOOP_FRAMES;
const HAVE_FFMPEG = ['ffmpeg', 'ffprobe'].every((tool) => spawnSync(tool, ['-version']).status === 0);
const SKIP = HAVE_FFMPEG ? false : 'ffmpeg and ffprobe are not on PATH, so the encoder tests are skipped';

// A semi-transparent square that loops every 24 frames, so frame 24 would equal frame 0.
const SQUARE_FILTER =
  "geq=r='255':g='255':b='255':a='160*between(X,8+mod(N,24),23+mod(N,24))*between(Y,24,39)'";
// An opaque white disc on transparent black: the case that exposes a dark fringe.
const DISC_EXPRESSION = '255*lt(hypot(X-32,Y-32),20)';
const DISC_FILTER = `geq=r='${DISC_EXPRESSION}':g='${DISC_EXPRESSION}':b='${DISC_EXPRESSION}':a='${DISC_EXPRESSION}'`;
// Random colour inside a disc, so the WebP size depends strongly on quality (about 8.6 kB at q 90, 5.8 kB at q 50).
const NOISE_MASK = 'lt(hypot(X-64,Y-64),60)';
const NOISE_FILTER = `geq=r='255*random(0)*${NOISE_MASK}':g='255*random(1)*${NOISE_MASK}':b='255*random(2)*${NOISE_MASK}':a='255*${NOISE_MASK}'`;
const OPAQUE_FILTER = "geq=r='255':g='255':b='255':a='255'";
const ALPHA_FORMAT = /^(rgba|bgra|argb|abgr|yuva)/;
const STILL_MODULE_TEXT = "export const ECO_STILL = 'eco-hero.webp';\nexport const ECO_WIDTH = 48;\n";

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const sha256OfFile = (file) => sha256(fs.readFileSync(file, 'utf8'));
const stillKey = (ws) => path.relative(APP_DIR, ws.still).split(path.sep).join('/');
const videoStream = (info) => info.streams.find((stream) => stream.codec_type === 'video');

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-encode-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return {
    dir,
    frames: path.join(dir, 'frames'),
    out: path.join(dir, 'out'),
    previews: path.join(dir, 'preview'),
    stamp: path.join(dir, 'stamp.json'),
    still: path.join(dir, 'still.ts'),
  };
}

function renderFrames(frames, filter, size = SIZE) {
  fs.mkdirSync(frames, { recursive: true });
  const result = spawnSync(
    'ffmpeg',
    [
      '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
      `color=c=black@0.0:s=${size}x${size}:r=${FPS},format=rgba,${filter}`,
      '-frames:v', String(LOOP_FRAMES + 1), '-start_number', '0', path.join(frames, 'frame_%04d.png'),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
}

function writeManifest(frames, changes = {}) {
  const manifest = {
    fps: FPS,
    frame_first: 0,
    frame_last: LOOP_FRAMES - 1,
    validation_frame: VALIDATION_INDEX,
    size: SIZE,
    mood: 'test',
    engine: 'TEST',
    blender: 'none',
    sources: { 'src/app/example.ts': sha256('example') },
    ...changes,
  };
  fs.writeFileSync(path.join(frames, 'manifest.json'), JSON.stringify(manifest, null, 2));
}

// Written with CRLF on purpose: the stamp must hash the LF-normalised text.
function writeStillModule(file) {
  fs.writeFileSync(file, STILL_MODULE_TEXT.replace(/\n/g, '\r\n'));
}

function fixture(t, { filter = SQUARE_FILTER, size = SIZE, manifest = {} } = {}) {
  const ws = workspace(t);
  renderFrames(ws.frames, filter, size);
  writeManifest(ws.frames, { size, ...manifest });
  writeStillModule(ws.still);
  return ws;
}

function reportRow(ws, file) {
  const report = JSON.parse(fs.readFileSync(path.join(ws.previews, 'encode-report.json'), 'utf8'));
  return report.outputs.find((row) => row.file === file);
}

function encoderArgs(ws, overrides = {}) {
  const defaults = {
    '--frames': ws.frames,
    '--out': ws.out,
    '--preview-dir': ws.previews,
    '--stamp-out': ws.stamp,
    '--still-module': ws.still,
    '--still-sizes': '48,32',
    '--still-budgets-kb': '50,50',
    '--still-names': 'a.webp,b.webp',
    '--video-size': '32',
    '--video-fps': '12',
    '--max-video-kb': '500',
  };
  return Object.entries({ ...defaults, ...overrides })
    .filter(([, value]) => value !== null)
    .flatMap(([flag, value]) => (value === true ? [flag] : [flag, String(value)]));
}

function runEncoder(args) {
  return spawnSync(process.execPath, [ENCODER, ...args], { encoding: 'utf8' });
}

function probe(file, extra = []) {
  const result = spawnSync(
    'ffprobe',
    ['-v', 'error', ...extra, '-of', 'json', '-show_format', '-show_streams', file],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function decodeRgba(file, extra = []) {
  const result = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', ...extra, '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-',
  ]);
  assert.equal(result.status, 0, String(result.stderr));
  return result.stdout;
}

function decodeToPng(file, png) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-frames:v', '1', png], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
}

// PNG IHDR: the colour type is the byte after the bit depth, at offset 25.
function pngColourType(file) {
  const bytes = fs.readFileSync(file);
  assert.deepEqual([...bytes.subarray(1, 4)], [0x50, 0x4e, 0x47], 'not a PNG');
  return bytes[25];
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

describe('encode.mjs', { skip: SKIP }, () => {
  test('encodes stills, a loop, previews and a stamp from a clean render', (t) => {
    const ws = fixture(t);
    const result = runEncoder(encoderArgs(ws));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /a\.webp/);

    const a = videoStream(probe(path.join(ws.out, 'a.webp')));
    const b = videoStream(probe(path.join(ws.out, 'b.webp')));
    assert.deepEqual([a.width, a.height], [48, 48]);
    assert.deepEqual([b.width, b.height], [32, 32]);

    const webm = probe(path.join(ws.out, 'eco-hero.webm'), ['-count_frames']);
    const loop = videoStream(webm);
    assert.equal(loop.codec_name, 'vp9');
    assert.deepEqual([loop.width, loop.height], [32, 32]);
    assert.equal(loop.tags.alpha_mode, '1');
    assert.equal(loop.nb_read_frames, '12', '24 frames at 24 fps give 12 at 12 fps; 13 would mean the validation frame leaked');
    assert.ok(Math.abs(Number(webm.format.duration) - 1) < 0.001, `duration ${webm.format.duration}`);

    for (const mp4 of ['factory-test-on-light.mp4', 'factory-test-on-dark.mp4']) {
      const preview = videoStream(probe(path.join(ws.previews, mp4), ['-count_frames']));
      assert.equal(preview.codec_name, 'h264');
      assert.deepEqual([preview.width, preview.height], [SIZE, SIZE]);
      assert.equal(preview.nb_read_frames, String(LOOP_FRAMES));
    }

    const stampText = fs.readFileSync(ws.stamp, 'utf8');
    const stamp = JSON.parse(stampText);
    assert.deepEqual(Object.keys(stamp), Object.keys(stamp).sort(), 'stamp keys are sorted');
    assert.equal(stamp['src/app/example.ts'], sha256('example'));
    assert.equal(stamp[stillKey(ws)], sha256(STILL_MODULE_TEXT));
    assert.notEqual(stamp[stillKey(ws)], sha256OfFile(ws.still), 'CRLF is normalised before hashing');
    assert.equal(stampText, `${JSON.stringify(stamp, null, 2)}\n`);

    const report = JSON.parse(fs.readFileSync(path.join(ws.previews, 'encode-report.json'), 'utf8'));
    assert.deepEqual(report.outputs.map((row) => row.file), [
      'a.webp', 'b.webp', 'eco-hero.webm', 'factory-test-on-light.mp4', 'factory-test-on-dark.mp4',
    ]);
  });

  test('keeps alpha in the WebP still, and the still is the first frame', (t) => {
    const ws = fixture(t);
    assert.equal(runEncoder(encoderArgs(ws)).status, 0);
    const still = path.join(ws.out, 'a.webp');
    assert.match(videoStream(probe(still)).pix_fmt, ALPHA_FORMAT);

    const png = path.join(ws.dir, 'a-decoded.png');
    decodeToPng(still, png);
    assert.equal(pngColourType(png), 6, 'the decoded still is RGBA');

    const raw = decodeRgba(still);
    const alphas = raw.filter((_, index) => index % 4 === 3);
    assert.equal(Math.min(...alphas), 0);
    assert.ok(Math.max(...alphas) >= 150, 'the square keeps its alpha');

    // Frame 0 has the square's left edge at x = 8 (6 px in the 48 px still); frame 12 would be at 20 (15 px).
    const row = 24;
    const firstOpaqueColumn = [...Array(48).keys()].find((x) => raw[(row * 48 + x) * 4 + 3] >= 80);
    assert.ok(firstOpaqueColumn >= 5 && firstOpaqueColumn <= 7, `the square starts at column ${firstOpaqueColumn}`);
  });

  test('starts the still and the loop on the still module\'s fromFrame', (t) => {
    const ws = fixture(t);
    fs.writeFileSync(ws.still, 'export const ECO_STILL = { fromFrame: 12 } as const;\n');
    const result = runEncoder(encoderArgs(ws));
    assert.equal(result.status, 0, result.stderr);
    // frame 12 has the square's left edge at x = 20, which is column 15 of the 48 px still
    const raw = decodeRgba(path.join(ws.out, 'a.webp'));
    const firstOpaqueColumn = [...Array(48).keys()].find((x) => raw[(24 * 48 + x) * 4 + 3] >= 80);
    assert.ok(firstOpaqueColumn >= 14 && firstOpaqueColumn <= 16, `the square starts at column ${firstOpaqueColumn}`);
    const loop = videoStream(probe(path.join(ws.out, 'eco-hero.webm'), ['-count_frames']));
    assert.equal(loop.nb_read_frames, '12', 'a rotated loop has the same number of frames');
    assert.equal(reportRow(ws, 'a.webp').file, 'a.webp');
    assert.equal(JSON.parse(fs.readFileSync(path.join(ws.previews, 'encode-report.json'), 'utf8')).frames.start, 12);
  });

  test('refuses a start frame outside the loop', (t) => {
    const ws = fixture(t);
    const result = runEncoder(encoderArgs(ws, { '--start': 24 }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /start frame 24 is outside the loop/);
    assert.equal(fs.existsSync(ws.stamp), false);
  });

  test('scales transparent edges without a dark fringe', (t) => {
    const ws = fixture(t, { filter: DISC_FILTER });
    const result = runEncoder(encoderArgs(ws, {
      '--still-sizes': '48', '--still-budgets-kb': '200', '--still-names': 'fringe.webp',
    }));
    assert.equal(result.status, 0, result.stderr);

    const raw = decodeRgba(path.join(ws.out, 'fringe.webp'));
    let rimPixels = 0;
    let darkest = 255;
    for (let index = 0; index < raw.length; index += 4) {
      const alpha = raw[index + 3];
      if (alpha < 32 || alpha > 223) continue;
      rimPixels += 1;
      darkest = Math.min(darkest, raw[index], raw[index + 1], raw[index + 2]);
    }
    assert.ok(rimPixels >= 10, `the disc needs a visible rim to test (found ${rimPixels} pixels)`);
    assert.ok(darkest >= 200, `a rim pixel is as dark as ${darkest}: the scaling darkened the edge`);
  });

  test('the WebM loop stores real alpha, not only a tag', (t) => {
    const ws = fixture(t);
    assert.equal(runEncoder(encoderArgs(ws)).status, 0);
    // The native VP9 decoder drops the alpha side data; the libvpx decoder keeps it.
    const raw = decodeRgba(path.join(ws.out, 'eco-hero.webm'), ['-c:v', 'libvpx-vp9']);
    assert.equal(raw.length, 32 * 32 * 4, 'one 32×32 RGBA frame');
    const alpha = raw.filter((_, index) => index % 4 === 3);
    assert.equal(Math.min(...alpha), 0);
    assert.ok(Math.max(...alpha) >= 100, 'the square is visible in the alpha plane');
  });

  test('previews sit on the light and the dark background', (t) => {
    const ws = fixture(t);
    assert.equal(runEncoder(encoderArgs(ws)).status, 0);
    const corner = (file) => [...decodeRgba(file).subarray(0, 3)];
    const light = corner(path.join(ws.previews, 'factory-test-on-light.mp4'));
    const dark = corner(path.join(ws.previews, 'factory-test-on-dark.mp4'));
    const near = (actual, expected) => actual.every((value, index) => Math.abs(value - expected[index]) <= 6);
    assert.ok(near(light, [0xf7, 0xf8, 0xfc]), `the light corner is ${light}`);
    assert.ok(near(dark, [0x11, 0x15, 0x1b]), `the dark corner is ${dark}`);
  });

  test('refuses a missing frame and writes nothing', (t) => {
    const ws = fixture(t);
    fs.rmSync(path.join(ws.frames, 'frame_0010.png'));
    const result = runEncoder(encoderArgs(ws));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /frame_0010\.png/);
    assert.equal(fs.existsSync(ws.out), false);
    assert.equal(fs.existsSync(ws.stamp), false);
  });

  test('refuses a stray frame that is not part of the loop', (t) => {
    const ws = fixture(t);
    fs.copyFileSync(path.join(ws.frames, 'frame_0000.png'), path.join(ws.frames, 'frame_0099.png'));
    const result = runEncoder(encoderArgs(ws));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /unexpected frame_0099\.png/);
  });

  test('refuses a video rate that does not divide the input rate', (t) => {
    const ws = fixture(t);
    const result = runEncoder(encoderArgs(ws, { '--video-fps': '10' }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /must be a divisor of the input rate 24 fps/);
  });

  test('an over-budget loop fails cleanly: no WebM, no temporary files, no stamp', (t) => {
    const ws = fixture(t);
    const result = runEncoder(encoderArgs(ws, { '--max-video-kb': '1' }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /crf 42 gives .* kB, still over the 1 kB budget/);
    assert.deepEqual(listFiles(ws.out), [], 'the stills were encoded and then discarded too');
    assert.equal(fs.existsSync(ws.stamp), false);
    assert.deepEqual(listFiles(ws.dir).filter((file) => path.basename(file).startsWith('.encode-')), []);
  });

  test('a failed run leaves the previous stamp and outputs untouched', (t) => {
    const ws = fixture(t);
    assert.equal(runEncoder(encoderArgs(ws)).status, 0);
    const stampBefore = fs.readFileSync(ws.stamp, 'utf8');
    const stillBefore = sha256OfFile(path.join(ws.out, 'a.webp'));
    const result = runEncoder(encoderArgs(ws, { '--max-video-kb': '1' }));
    assert.equal(result.status, 1);
    assert.equal(fs.readFileSync(ws.stamp, 'utf8'), stampBefore);
    assert.equal(sha256OfFile(path.join(ws.out, 'a.webp')), stillBefore);
  });

  test('dry run prints the plan and writes nothing', (t) => {
    const ws = fixture(t);
    const framesBefore = listFiles(ws.frames).length;
    const result = runEncoder(encoderArgs(ws, { '--dry-run': true }));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /nothing is encoded or written/);
    assert.match(result.stdout, /ffmpeg .*libwebp/);
    assert.equal(fs.existsSync(ws.out), false);
    assert.equal(fs.existsSync(ws.previews), false);
    assert.equal(fs.existsSync(ws.stamp), false);
    assert.equal(listFiles(ws.frames).length, framesBefore);
  });

  test('previews round an odd frame size down to an even one', (t) => {
    const ws = fixture(t, { size: 65 });
    assert.equal(runEncoder(encoderArgs(ws)).status, 0);
    const preview = videoStream(probe(path.join(ws.previews, 'factory-test-on-dark.mp4')));
    assert.deepEqual([preview.width, preview.height], [64, 64]);
  });

  test('the default output and still-module paths sit inside app/', (t) => {
    const ws = fixture(t);
    // The real still module names a frame of the real 720-frame loop, past this fixture's 24.
    const result = runEncoder(encoderArgs(ws, {
      '--dry-run': true, '--out': null, '--stamp-out': null, '--still-module': null, '--start': '0',
    }));
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(path.join(APP_DIR, 'public', 'brand', 'a.webp')), result.stdout);
    assert.ok(result.stdout.includes(`stamp: ${path.join(APP_DIR, 'scripts', 'eco-factory', 'stamp.json')}`), result.stdout);
    assert.ok(result.stdout.includes('key src/app/_site/eco/still.ts'), result.stdout);
  });

  test('refuses a manifest with a bad rate and a bad source hash', (t) => {
    const ws = fixture(t, { manifest: { fps: 0, sources: { 'x.ts': 'not-a-hash' } } });
    const result = runEncoder(encoderArgs(ws));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /fps must be a positive whole number/);
    assert.match(result.stderr, /sources\["x\.ts"\] is not a sha256 hex digest/);
  });

  test('steps the still quality down until it fits its budget', (t) => {
    const ws = fixture(t, { filter: NOISE_FILTER, size: 128 });
    const still = { '--still-sizes': '128', '--still-names': 'noise.webp' };
    assert.equal(runEncoder(encoderArgs(ws, { ...still, '--still-budgets-kb': '100000' })).status, 0);
    assert.equal(reportRow(ws, 'noise.webp').setting, 'q 90');

    const budgetKb = 7;
    const result = runEncoder(encoderArgs(ws, { ...still, '--still-budgets-kb': String(budgetKb) }));
    assert.equal(result.status, 0, result.stderr);
    const row = reportRow(ws, 'noise.webp');
    const quality = Number(row.setting.replace('q ', ''));
    assert.ok(quality < 90 && quality >= 50 && quality % 5 === 0, `chose ${row.setting}`);
    assert.ok(row.bytes <= budgetKb * 1024, `${row.bytes} bytes is over the ${budgetKb} kB budget`);
  });

  test('a still that cannot fit even at quality 50 fails, naming the file and its size', (t) => {
    const ws = fixture(t, { filter: NOISE_FILTER, size: 128 });
    const result = runEncoder(encoderArgs(ws, {
      '--still-sizes': '128', '--still-names': 'noise.webp', '--still-budgets-kb': '0.01',
    }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /noise\.webp: q 50 gives [\d.]+ kB, still over the 0\.01 kB budget/);
    assert.deepEqual(listFiles(ws.out), []);
  });

  test('refuses a still with no transparent pixels', (t) => {
    const ws = fixture(t, { filter: OPAQUE_FILTER });
    const result = runEncoder(encoderArgs(ws));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /a\.webp has no alpha channel .*no transparent pixels/);
  });
});
