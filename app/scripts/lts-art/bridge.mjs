// Drives the owner's open Blender through the BlenderMCP add-on's socket (127.0.0.1:9876), the same server the
// blender-mcp MCP server talks to: one JSON command in, one JSON answer out (ISSUES §3, "Blender على جهاز المالك").
// The owner starts the server inside Blender (3D view sidebar, BlenderMCP, "Connect"); nothing here launches Blender.
//
//   node app/scripts/lts-art/bridge.mjs info                    what the open file holds
//   node app/scripts/lts-art/bridge.mjs piece <piece> <outDir>  every platform of hero | stack | screen, and lts-art.json
//   node app/scripts/lts-art/bridge.mjs measure <piece>         lts-art.json alone: the plate or the timeline, nothing rendered
//   node app/scripts/lts-art/bridge.mjs cleanup                 remove every scene and block render.py made
//   node app/scripts/lts-art/bridge.mjs exec <file.py>          run a Python file inside Blender
import net from 'node:net';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HOST = '127.0.0.1';
const PORT = 9876;
/** One piece is six pictures of a few seconds each; anything longer means Blender is stuck. */
const TIMEOUT_MS = 15 * 60_000;

const RENDER = fileURLToPath(new URL('./render.py', import.meta.url));
const ANCHORS = fileURLToPath(new URL('../../src/app/(dashboard)/workflows/long-to-shorts/lts-art.json', import.meta.url));

/** A Python string literal for a Windows or POSIX path. */
const py = (path) => `r'${path.replace(/'/g, "\\'")}'`;
const art = (call) => `import runpy\nart = runpy.run_path(${py(RENDER)})\n${call}\n`;

function commandOf([kind, a, b]) {
  if (kind === 'info') return { type: 'get_scene_info', params: {} };
  if (kind === 'exec' && a) return { type: 'execute_code', params: { code: readFileSync(a, 'utf8') } };
  if (kind === 'piece' && a && b) return { type: 'execute_code', params: { code: art(`art['render_piece'](${py(a)}, ${py(b)}, ${py(ANCHORS)})`) } };
  if (kind === 'measure' && a) return { type: 'execute_code', params: { code: art(`art['measure'](${py(a)}, ${py(ANCHORS)})`) } };
  if (kind === 'cleanup') return { type: 'execute_code', params: { code: art(`art['cleanup']()`) } };
  throw new Error('usage: info | piece <hero|stack|screen> <outDir> | measure <piece> | cleanup | exec <file.py>');
}

const command = commandOf(process.argv.slice(2));
const socket = net.createConnection({ host: HOST, port: PORT });
let buffer = '';
const timer = setTimeout(() => {
  console.error(`Blender gave no answer in ${TIMEOUT_MS / 60_000} minutes`);
  socket.destroy();
  process.exit(2);
}, TIMEOUT_MS);

socket.on('connect', () => socket.write(JSON.stringify(command)));
socket.on('data', (chunk) => {
  buffer += chunk.toString('utf8');
  let reply;
  try {
    reply = JSON.parse(buffer);
  } catch {
    return; // the answer is still arriving
  }
  clearTimeout(timer);
  socket.end();
  if (reply.status !== 'success') {
    console.error(reply.message ?? JSON.stringify(reply));
    process.exit(1);
  }
  const result = reply.result;
  const printed = result && typeof result === 'object' && 'result' in result ? String(result.result) : JSON.stringify(result, null, 1);
  process.stdout.write(printed.endsWith('\n') ? printed : `${printed}\n`);
  process.exit(0);
});
socket.on('error', (error) => {
  clearTimeout(timer);
  console.error(`could not reach Blender on ${HOST}:${PORT} (is BlenderMCP connected inside Blender?): ${error.message}`);
  process.exit(3);
});
