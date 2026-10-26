// PROTOTYPE — throwaway: read `wrangler tail --format json` (concatenated objects) and
// summarise CPU and wall time per kind of invocation.
import { readFileSync } from 'node:fs';

const text = readFileSync(process.argv[2] ?? 'tail.jsonl', 'utf8');
const events = [];
let depth = 0;
let start = -1;
let inString = false;
let escaped = false;
for (let i = 0; i < text.length; i++) {
  const c = text[i];
  if (inString) {
    if (escaped) escaped = false;
    else if (c === '\\') escaped = true;
    else if (c === '"') inString = false;
    continue;
  }
  if (c === '"') inString = true;
  else if (c === '{') {
    if (depth === 0) start = i;
    depth += 1;
  } else if (c === '}') {
    depth -= 1;
    if (depth === 0 && start >= 0) {
      try {
        events.push(JSON.parse(text.slice(start, i + 1)));
      } catch {
        /* a truncated object at the cut */
      }
      start = -1;
    }
  }
}

function kindOf(e) {
  const ev = e.event ?? {};
  if (e.executionModel === 'durableObject') {
    if (ev.rpcMethod) {
      const log = (e.logs ?? []).map((l) => l.message.join(' ')).find((m) => m.startsWith('pub '));
      return `room.rpc.${ev.rpcMethod}${log ? ` (${log.slice(4)} pages)` : ''}`;
    }
    if (ev.request) return 'room.fetch (upgrade)';
    return `room.${Object.keys(ev).join('+') || 'other'}`;
  }
  if (ev.request) return `worker.fetch ${new URL(ev.request.url).pathname}`;
  return `worker.${Object.keys(ev).join('+') || 'other'}`;
}

const pct = (a, q) => (a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : null);
const groups = new Map();
const outcomes = new Map();
const wsEvents = new Map();
for (const e of events) {
  const k = kindOf(e);
  if (!groups.has(k)) groups.set(k, { cpu: [], wall: [] });
  groups.get(k).cpu.push(e.cpuTime ?? 0);
  groups.get(k).wall.push(e.wallTime ?? 0);
  outcomes.set(e.outcome, (outcomes.get(e.outcome) ?? 0) + 1);
  const ev = e.event ?? {};
  if (e.executionModel === 'durableObject' && !ev.rpcMethod && !ev.request) {
    const key = JSON.stringify(ev).slice(0, 120);
    wsEvents.set(key, (wsEvents.get(key) ?? 0) + 1);
  }
}

console.log(`events parsed: ${events.length}`);
console.log('outcomes:', Object.fromEntries(outcomes));
const rows = [...groups.entries()].sort((a, b) => b[1].cpu.length - a[1].cpu.length);
for (const [k, g] of rows) {
  const cpu = [...g.cpu].sort((x, y) => x - y);
  const wall = [...g.wall].sort((x, y) => x - y);
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  console.log(
    `${k.padEnd(34)} n=${String(cpu.length).padStart(6)} | cpu ms mean ${(sum(cpu) / cpu.length).toFixed(2)} p50 ${pct(cpu, 0.5)} p95 ${pct(cpu, 0.95)} p99 ${pct(cpu, 0.99)} max ${cpu.at(-1)} | wall ms mean ${(sum(wall) / wall.length).toFixed(1)} p50 ${pct(wall, 0.5)} p95 ${pct(wall, 0.95)} p99 ${pct(wall, 0.99)} max ${wall.at(-1)}`,
  );
}
console.log('room events other than rpc/fetch (first 8 shapes):');
for (const [k, n] of [...wsEvents.entries()].slice(0, 8)) console.log(`  ${n} × ${k}`);
