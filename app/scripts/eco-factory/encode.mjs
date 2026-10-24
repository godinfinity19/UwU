/**
 * Encodes the eco-factory Blender render into the web assets.
 *
 * The render is a folder of RGBA PNG frames (straight alpha) and a manifest.json. This writes,
 * only when every step has succeeded: a transparent WebP still per size, from the first frame
 * (what a visitor sees first); a transparent VP9 WebM loop with alpha, which desktop browsers
 * play over the still; optionally two opaque MP4 previews on a light and a dark background; and
 * the stamp that ties the still module's text to this render, written last.
 * Resizing happens in premultiplied space, so transparent pixels cannot leak a dark or bright
 * fringe into the edges. Outputs are encoded under temporary names and renamed together at the
 * end, so a failed run leaves the previous files untouched.
 *
 * Run from the repository root:
 *   node app/scripts/eco-factory/encode.mjs --frames <dir> [--preview-dir <dir>] [--dry-run]
 * Paths you give are resolved from the current directory; the defaults for --out, --stamp-out
 * and --still-module sit inside app/. Exit code 0 on success, 1 on failure.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const APP_DIR = fileURLToPath(new URL('../../', import.meta.url));
const DEFAULTS = {
  out: path.join(APP_DIR, 'public', 'brand'),
  stamp: path.join(APP_DIR, 'scripts', 'eco-factory', 'stamp.json'),
  stillModule: path.join(APP_DIR, 'src', 'app', '_site', 'eco', 'still.ts'),
  reportDir: path.join(os.tmpdir(), 'opencode', 'eco-factory'),
};
const OPTION_SPEC = {
  frames: { type: 'string' },
  out: { type: 'string' },
  'preview-dir': { type: 'string' },
  'still-sizes': { type: 'string', default: '1120,640' },
  'still-budgets-kb': { type: 'string', default: '220,100' },
  'still-names': { type: 'string', default: 'eco-hero.webp,eco-hero-640.webp' },
  'video-name': { type: 'string', default: 'eco-hero.webm' },
  'video-size': { type: 'string', default: '960' },
  'video-fps': { type: 'string', default: '30' },
  'max-video-kb': { type: 'string', default: '2048' },
  'stamp-out': { type: 'string' },
  'still-module': { type: 'string' },
  start: { type: 'string' },
  'dry-run': { type: 'boolean', default: false },
};
// The loop frame the web assets start on; the still module names it, so the still and the video's
// first frame cannot drift apart (`fromFrame: 168` in still.ts).
const START_IN_MODULE = /fromFrame:\s*(\d+)/;
const REPORT_NAME = 'encode-report.json';
const TEMP_PREFIX = '.encode-';
const KB = 1024;
const STILL_QUALITIES = [90, 85, 80, 75, 70, 65, 60, 55, 50];
const STILL_COMPRESSION_LEVEL = 6;
const VIDEO_CRFS = [30, 33, 36, 39, 42];
const VP9_CPU_USED = 2;
const PREVIEW_CRF = 18;
const PREVIEW_BACKGROUNDS = { light: '0xF7F8FC', dark: '0x11151B' };
const ALPHA_PIXEL_FORMAT = /^(rgba|bgra|argb|abgr|ya|yuva|gbrap|rgba64|bgra64)/;
const FRAME_FILE = /^frame_.*\.png$/;
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MOOD_WORD = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const SHA256_HEX = /^[0-9a-f]{64}$/i;
const MAX_LISTED = 5;

class EncodeError extends Error {}

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;
const kilobytes = (bytes) => (bytes / KB).toFixed(1);
const frameName = (index) => `frame_${String(index).padStart(4, '0')}.png`;
const range = (first, last) => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
const divisors = (value) => range(1, value).filter((divisor) => value % divisor === 0);
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const splitList = (text) => text.split(',').map((item) => item.trim());
const resolveOr = (given, fallback) => (given ? path.resolve(given) : fallback);
const summarise = (names) =>
  names.slice(0, MAX_LISTED).join(', ') + (names.length > MAX_LISTED ? ` and ${names.length - MAX_LISTED} more` : '');

// --- options and manifest ------------------------------------------------------

function positive(text, flag, integer) {
  const value = Number(text);
  const valid = integer ? isPositiveInteger(value) : Number.isFinite(value) && value > 0;
  if (!valid) throw new EncodeError(`--${flag} needs a positive ${integer ? 'whole number' : 'number'}, got "${text}"`);
  return value;
}

function plainName(name, extension, flag) {
  if (!PLAIN_NAME.test(name) || !name.endsWith(extension)) {
    throw new EncodeError(`--${flag} "${name}" must be a plain file name ending in ${extension}`);
  }
  return name;
}

function parseOptions(argv) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: OPTION_SPEC, strict: true, allowPositionals: false }));
  } catch (error) {
    throw new EncodeError(error.message);
  }
  if (!values.frames) throw new EncodeError('--frames <dir> is required');
  const stillSizes = splitList(values['still-sizes']).map((text) => positive(text, 'still-sizes', true));
  const stillBudgets = splitList(values['still-budgets-kb']).map((text) => positive(text, 'still-budgets-kb', false));
  const stillNames = splitList(values['still-names']).map((name) => plainName(name, '.webp', 'still-names'));
  const videoName = plainName(values['video-name'], '.webm', 'video-name');
  if (new Set([stillSizes.length, stillBudgets.length, stillNames.length]).size > 1) {
    throw new EncodeError('--still-sizes, --still-budgets-kb and --still-names need the same number of entries');
  }
  if (new Set([...stillNames, videoName]).size !== stillNames.length + 1) {
    throw new EncodeError('the output file names must be unique');
  }
  return {
    frames: path.resolve(values.frames),
    outDir: resolveOr(values.out, DEFAULTS.out),
    previewDir: resolveOr(values['preview-dir'], null),
    stillSizes,
    stillBudgets,
    stillNames,
    videoName,
    videoSize: positive(values['video-size'], 'video-size', true),
    videoFps: positive(values['video-fps'], 'video-fps', true),
    maxVideoKb: positive(values['max-video-kb'], 'max-video-kb', false),
    stampPath: resolveOr(values['stamp-out'], DEFAULTS.stamp),
    stillModule: resolveOr(values['still-module'], DEFAULTS.stillModule),
    start: values.start === undefined ? undefined : positiveOrZero(values.start),
    dryRun: values['dry-run'],
  };
}

function positiveOrZero(text) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) throw new EncodeError(`--start needs a whole number, 0 or more, got "${text}"`);
  return value;
}

// --start wins; otherwise the still module's fromFrame; otherwise the loop's own first frame.
function startFrame(options, frameCount) {
  const named = options.start ?? Number(START_IN_MODULE.exec(fs.readFileSync(options.stillModule, 'utf8'))?.[1] ?? 0);
  if (named >= frameCount) throw new EncodeError(`the start frame ${named} is outside the loop (0–${frameCount - 1})`);
  return named;
}

function validateManifest(raw) {
  if (!isPlainObject(raw)) throw new EncodeError('manifest.json must be a JSON object');
  const validation = raw.validation_frame ?? (Number.isInteger(raw.frame_last) ? raw.frame_last + 1 : undefined);
  const sources = isPlainObject(raw.sources) ? raw.sources : {};
  const problems = [
    [!isPositiveInteger(raw.fps), 'fps must be a positive whole number'],
    [raw.frame_first !== 0, 'frame_first must be 0'],
    [!Number.isInteger(raw.frame_last) || raw.frame_last < 0, 'frame_last must be a whole number, 0 or more'],
    [!Number.isInteger(validation) || validation <= raw.frame_last, 'validation_frame must come after frame_last'],
    [!isPositiveInteger(raw.size), 'size must be a positive whole number of pixels'],
    [typeof raw.mood !== 'string' || !MOOD_WORD.test(raw.mood), 'mood must be a plain word such as "white"'],
    [Object.keys(sources).length === 0, 'sources must be a non-empty object'],
    ...Object.entries(sources)
      .filter(([, hash]) => typeof hash !== 'string' || !SHA256_HEX.test(hash))
      .map(([key]) => [true, `sources["${key}"] is not a sha256 hex digest`]),
  ]
    .filter(([failed]) => failed)
    .map(([, message]) => message);
  if (problems.length > 0) throw new EncodeError(`manifest.json: ${problems.join('; ')}`);
  return { fps: raw.fps, first: 0, last: raw.frame_last, validation, size: raw.size, mood: raw.mood, sources };
}

function readManifest(framesDir) {
  const file = path.join(framesDir, 'manifest.json');
  if (!fs.existsSync(file)) throw new EncodeError(`no manifest.json in ${framesDir}`);
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new EncodeError(`manifest.json is not valid JSON: ${error.message}`);
  }
  return validateManifest(raw);
}

// Every expected frame must exist, and nothing else may be a frame except the validation frame.
function checkFrameFiles(framesDir, manifest) {
  if (!fs.existsSync(framesDir) || !fs.statSync(framesDir).isDirectory()) {
    throw new EncodeError(`--frames is not a folder: ${framesDir}`);
  }
  const present = new Set(
    fs.readdirSync(framesDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && FRAME_FILE.test(entry.name))
      .map((entry) => entry.name),
  );
  const expected = range(manifest.first, manifest.last).map(frameName);
  const allowed = new Set([...expected, frameName(manifest.validation)]);
  const missing = expected.filter((name) => !present.has(name));
  const stray = [...present].filter((name) => !allowed.has(name)).sort();
  const problems = [];
  if (missing.length > 0) problems.push(`missing ${summarise(missing)}`);
  if (stray.length > 0) problems.push(`unexpected ${summarise(stray)}; only the loop and the validation frame may be here`);
  if (problems.length > 0) throw new EncodeError(`frames in ${framesDir}: ${problems.join('; ')}`);
}

// --- plan ----------------------------------------------------------------------

function stillModuleStamp(stillModule) {
  if (!fs.existsSync(stillModule)) throw new EncodeError(`--still-module not found: ${stillModule}`);
  const text = fs.readFileSync(stillModule, 'utf8').replace(/\r\n/g, '\n');
  return { key: path.relative(APP_DIR, stillModule).split(path.sep).join('/'), hash: sha256(text) };
}

function previewsFor(manifest, dir) {
  const size = manifest.size - (manifest.size % 2); // yuv420p needs even sides
  return Object.entries(PREVIEW_BACKGROUNDS).map(([tone, colour]) => {
    const file = `factory-${manifest.mood}-on-${tone}.mp4`;
    return { file, path: path.join(dir, file), colour, size };
  });
}

function buildPlan(options, manifest) {
  const frameCount = manifest.last - manifest.first + 1;
  const ratio = manifest.fps / options.videoFps;
  if (!Number.isInteger(ratio)) {
    throw new EncodeError(
      `--video-fps ${options.videoFps} must be a divisor of the input rate ${manifest.fps} fps (${divisors(manifest.fps).join(', ')})`,
    );
  }
  return {
    frames: options.frames,
    pattern: path.join(options.frames, 'frame_%04d.png'),
    start: startFrame(options, frameCount),
    dryRun: options.dryRun,
    inputFps: manifest.fps,
    first: manifest.first,
    last: manifest.last,
    frameCount,
    validationName: frameName(manifest.validation),
    size: manifest.size,
    mood: manifest.mood,
    stills: options.stillNames.map((name, index) => ({
      name,
      size: options.stillSizes[index],
      budgetKb: options.stillBudgets[index],
      path: path.join(options.outDir, name),
    })),
    video: {
      name: options.videoName,
      path: path.join(options.outDir, options.videoName),
      size: options.videoSize,
      fps: options.videoFps,
      ratio,
      frameCount: Math.ceil(frameCount / ratio),
      budgetKb: options.maxVideoKb,
    },
    previews: options.previewDir ? previewsFor(manifest, options.previewDir) : [],
    reportPath: path.join(options.previewDir ?? DEFAULTS.reportDir, REPORT_NAME),
    stamp: { path: options.stampPath, sources: manifest.sources, ...stillModuleStamp(options.stillModule) },
  };
}

// --- ffmpeg arguments ----------------------------------------------------------

// Weight colour by alpha before the resize and divide it back after, so a transparent pixel
// (whatever colour it holds) adds nothing to the colour of an edge pixel.
function scaleChain(size, outputFormat) {
  return ['format=rgba', 'premultiply=inplace=1', `scale=${size}:${size}:flags=lanczos`,
    'unpremultiply=inplace=1', `format=${outputFormat}`].join(',');
}

function stillArgs(plan, still, quality, target) {
  return [
    '-start_number', String(plan.first), '-i', plan.pattern, '-frames:v', '1',
    '-vf', scaleChain(still.size, 'rgba'),
    '-c:v', 'libwebp', '-lossless', '0', '-compression_level', String(STILL_COMPRESSION_LEVEL),
    '-q:v', String(quality), target,
  ];
}

// The video fades in over the still, so both must decode to the same colours: convert with the
// BT.709 matrix and say so in the file. Untagged, a browser picks a matrix itself and the hue shifts.
const VIDEO_COLOUR = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-color_range', 'tv'];

function videoArgs(plan, crf, target) {
  const filters = plan.video.ratio > 1 ? [`fps=${plan.video.fps}`] : [];
  filters.push(scaleChain(plan.video.size, 'rgba'), 'scale=out_color_matrix=bt709:out_range=tv', 'format=yuva420p');
  return [
    '-framerate', String(plan.inputFps), '-start_number', String(plan.first), '-i', plan.pattern,
    '-frames:v', String(plan.video.frameCount), '-vf', filters.join(','), '-an',
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', ...VIDEO_COLOUR, '-b:v', '0', '-crf', String(crf),
    '-deadline', 'good', '-cpu-used', String(VP9_CPU_USED), '-row-mt', '1', '-auto-alt-ref', '0',
    target,
  ];
}

function previewArgs(plan, preview, target) {
  return [
    '-f', 'lavfi', '-i', `color=c=${preview.colour}:s=${preview.size}x${preview.size}:r=${plan.inputFps}`,
    '-framerate', String(plan.inputFps), '-start_number', String(plan.first), '-i', plan.pattern,
    '-filter_complex', '[0:v][1:v]overlay=shortest=1:format=auto,format=yuv420p',
    '-frames:v', String(plan.frameCount),
    '-c:v', 'libx264', '-crf', String(PREVIEW_CRF), '-preset', 'slow', '-movflags', '+faststart',
    target,
  ];
}

// --- running tools and checking what they wrote --------------------------------

function execTool(tool, args) {
  const result = spawnSync(tool, args, { encoding: 'utf8' });
  if (result.error) {
    throw new EncodeError(result.error.code === 'ENOENT'
      ? `${tool} was not found on PATH`
      : `${tool} could not start: ${result.error.message}`);
  }
  if (result.status !== 0) throw new EncodeError(`${tool} exited with ${result.status}: ${result.stderr.trim() || 'no message'}`);
  return result.stdout;
}

const runFfmpeg = (args) => execTool('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const probe = (file) => JSON.parse(execTool('ffprobe', ['-v', 'error', '-of', 'json', '-show_format', '-show_streams', file]));

function videoStreamOf(info, name) {
  const stream = info.streams.find((candidate) => candidate.codec_type === 'video');
  if (!stream) throw new EncodeError(`${name} has no video stream`);
  return stream;
}

function assertSquare(stream, size, name) {
  if (stream.width !== size || stream.height !== size) {
    throw new EncodeError(`${name} is ${stream.width}×${stream.height}, expected ${size}×${size}`);
  }
}

function checkFrameSize(plan) {
  const name = frameName(plan.first);
  assertSquare(videoStreamOf(probe(path.join(plan.frames, name)), name), plan.size, name);
}

function verifyStill(file, still) {
  const stream = videoStreamOf(probe(file), still.name);
  assertSquare(stream, still.size, still.name);
  if (!ALPHA_PIXEL_FORMAT.test(stream.pix_fmt ?? '')) {
    throw new EncodeError(`${still.name} has no alpha channel (it decodes as ${stream.pix_fmt}): the first frame has no transparent pixels`);
  }
}

function verifyWebm(file, plan) {
  const info = probe(file);
  const { name, size, fps } = plan.video;
  const stream = videoStreamOf(info, name);
  if (stream.codec_name !== 'vp9') throw new EncodeError(`${name} is ${stream.codec_name}, expected vp9`);
  assertSquare(stream, size, name);
  if (stream.tags?.alpha_mode !== '1') throw new EncodeError(`${name} carries no alpha channel (no alpha_mode tag)`);
  const seconds = Number(info.format.duration);
  const expected = plan.frameCount / plan.inputFps;
  if (!(Math.abs(seconds - expected) <= 1 / fps)) {
    throw new EncodeError(`${name} runs ${seconds} s, expected ${expected} s (within one frame)`);
  }
}

// --- staging: every output is encoded under a temporary name first -------------

const tempNameFor = (finalPath) =>
  path.join(path.dirname(finalPath), `${TEMP_PREFIX}${process.pid}-${path.basename(finalPath)}`);

// Returns the temporary name to encode into, and remembers it for promote or discard.
function stage(pending, finalPath) {
  fs.mkdirSync(path.dirname(finalPath), { recursive: true });
  const temp = tempNameFor(finalPath);
  pending.push({ temp, finalPath });
  return temp;
}

function promote(pending) {
  for (const { temp, finalPath } of pending) fs.renameSync(temp, finalPath);
}

function discard(pending) {
  for (const { temp } of pending) fs.rmSync(temp, { force: true });
}

function writeAtomic(target, text) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = tempNameFor(target);
  try {
    fs.writeFileSync(temp, text);
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

// Tries each setting in turn (best quality first) and keeps the first output within budget.
function searchSetting({ name, unit, ladder, budgetKb, target, encodeWith }) {
  let last;
  for (const setting of ladder) {
    encodeWith(setting, target);
    last = { setting, bytes: fs.statSync(target).size };
    if (last.bytes <= budgetKb * KB) return last;
  }
  throw new EncodeError(`${name}: ${unit} ${last.setting} gives ${kilobytes(last.bytes)} kB, still over the ${budgetKb} kB budget`);
}

function encodeStills(plan, pending) {
  return plan.stills.map((still) => {
    const target = stage(pending, still.path);
    const found = searchSetting({
      name: still.name,
      unit: 'q',
      ladder: STILL_QUALITIES,
      budgetKb: still.budgetKb,
      target,
      encodeWith: (quality, file) => runFfmpeg(stillArgs(plan, still, quality, file)),
    });
    verifyStill(target, still);
    return { file: still.name, path: still.path, bytes: found.bytes, setting: `q ${found.setting}` };
  });
}

function encodeVideo(plan, pending) {
  const target = stage(pending, plan.video.path);
  const found = searchSetting({
    name: plan.video.name,
    unit: 'crf',
    ladder: VIDEO_CRFS,
    budgetKb: plan.video.budgetKb,
    target,
    encodeWith: (crf, file) => runFfmpeg(videoArgs(plan, crf, file)),
  });
  verifyWebm(target, plan);
  return { file: plan.video.name, path: plan.video.path, bytes: found.bytes, setting: `crf ${found.setting}` };
}

function encodePreviews(plan, pending) {
  return plan.previews.map((preview) => {
    const target = stage(pending, preview.path);
    runFfmpeg(previewArgs(plan, preview, target));
    return { file: preview.file, path: preview.path, bytes: fs.statSync(target).size, setting: `crf ${PREVIEW_CRF}` };
  });
}

function reportText(plan, rows) {
  const frames = { dir: plan.frames, first: plan.first, last: plan.last, start: plan.start, fps: plan.inputFps, size: plan.size, mood: plan.mood };
  return `${JSON.stringify({ generatedAt: new Date().toISOString(), frames, stillModule: plan.stamp.key, outputs: rows }, null, 2)}\n`;
}

function stampText(plan) {
  const sources = { ...plan.stamp.sources, [plan.stamp.key]: plan.stamp.hash };
  const sorted = Object.fromEntries(Object.keys(sources).sort().map((key) => [key, sources[key]]));
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

// The loop is cyclic, so starting it on another frame is the same frames in another order:
// link (or copy) them, renumbered, into a scratch folder that ffmpeg reads in sequence.
function rotatedFrames(plan) {
  if (plan.start === 0) return { pattern: plan.pattern, cleanup: () => {} };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-rotated-'));
  for (let index = 0; index < plan.frameCount; index += 1) {
    const from = path.join(plan.frames, frameName(plan.first + ((index + plan.start) % plan.frameCount)));
    const to = path.join(dir, frameName(plan.first + index));
    try {
      fs.linkSync(from, to);
    } catch {
      fs.copyFileSync(from, to);
    }
  }
  return { pattern: path.join(dir, 'frame_%04d.png'), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// The report and the stamp come last of all: the stamp is written only after every output passed.
function encodeAll(plan) {
  const pending = [];
  const rotated = rotatedFrames(plan);
  const ordered = { ...plan, pattern: rotated.pattern };
  try {
    const rows = [...encodeStills(ordered, pending), encodeVideo(ordered, pending), ...encodePreviews(ordered, pending)];
    promote(pending);
    writeAtomic(plan.reportPath, reportText(plan, rows));
    writeAtomic(plan.stamp.path, stampText(plan));
    return rows;
  } catch (error) {
    discard(pending);
    throw error;
  } finally {
    rotated.cleanup();
  }
}

// --- output --------------------------------------------------------------------

// Quotes what a shell would split or expand (PowerShell splits on commas too).
function describeCommand(args) {
  const shown = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', ...args];
  return shown.map((arg) => (/[\s"'[\];,()&|<>$]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg)).join(' ');
}

function printDryRun(plan) {
  console.log('Dry run: inputs checked; nothing is encoded or written.');
  console.log(`frames ${plan.first}–${plan.last} at ${plan.inputFps} fps, ${plan.size} px; ${plan.validationName} is never encoded`);
  console.log(`the web assets start on loop frame ${plan.start}`);
  for (const still of plan.stills) {
    console.log(`still ${still.name}: ${still.size} px, budget ${still.budgetKb} kB, q ${STILL_QUALITIES.join(' → ')}`);
    console.log(`  first try: ${describeCommand(stillArgs(plan, still, STILL_QUALITIES[0], still.path))}`);
  }
  console.log(`video ${plan.video.name}: ${plan.video.size} px at ${plan.video.fps} fps, budget ${plan.video.budgetKb} kB, crf ${VIDEO_CRFS.join(' → ')}`);
  console.log(`  first try: ${describeCommand(videoArgs(plan, VIDEO_CRFS[0], plan.video.path))}`);
  for (const preview of plan.previews) {
    console.log(`preview ${preview.file}: ${preview.size} px at ${plan.inputFps} fps`);
    console.log(`  ${describeCommand(previewArgs(plan, preview, preview.path))}`);
  }
  console.log(`stamp: ${plan.stamp.path} (key ${plan.stamp.key})`);
  return 0;
}

function printTable(rows, reportPath) {
  const width = Math.max(...rows.map((row) => row.file.length)) + 2;
  console.log(`${'file'.padEnd(width)}${'kB'.padStart(10)}  setting`);
  for (const row of rows) console.log(`${row.file.padEnd(width)}${kilobytes(row.bytes).padStart(10)}  ${row.setting}`);
  console.log(`report: ${reportPath}`);
}

function main(argv) {
  const options = parseOptions(argv);
  const manifest = readManifest(options.frames);
  checkFrameFiles(options.frames, manifest);
  const plan = buildPlan(options, manifest);
  if (plan.dryRun) return printDryRun(plan);
  checkFrameSize(plan);
  printTable(encodeAll(plan), plan.reportPath);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof EncodeError ? `encode: ${error.message}` : error.stack);
  process.exitCode = 1;
}
