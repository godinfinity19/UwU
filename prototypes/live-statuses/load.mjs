// PROTOTYPE — throwaway load generator (PRD-20). Plays ORGS organisations with TABS open
// pages each, publishes events into their rooms, and measures what the pages receive.
// Phases: connect → active → burst → idle (rooms hibernate) → wake → close.
import { writeFileSync } from 'node:fs';

const env = (k, d) => (process.env[k] ?? d);
const BASE = env('BASE', 'http://127.0.0.1:8787');
const KEY = env('KEY', 'local');
const ORGS = +env('ORGS', 100);
const TABS = +env('TABS', 2);
const CONNECT_PER_S = +env('CONNECT_PER_S', 100);
const RATE = +env('RATE', 20);
const ACTIVE_S = +env('ACTIVE_S', 30);
const BURST_RATE = +env('BURST_RATE', 100);
const BURST_S = +env('BURST_S', 10);
const IDLE_S = +env('IDLE_S', 30);
const WAKE_ORGS = +env('WAKE_ORGS', 50);
const COLD_SHARE = +env('COLD_SHARE', 0.2); // events for organisations with no page open
const BATCH = +env('BATCH', 10);
const PING_S = +env('PING_S', 30);
const NOPING = +env('NOPING', 10); // sockets that never ping, to see whether idle ones are cut
const OUT = env('OUT', 'result.json');
const PREFIX = env('ORG_PREFIX', 'o'); // two generators at once must not share rooms

const wsBase = BASE.replace(/^http/, 'ws');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now();
const t0 = now();
const log = (...a) => console.log(`[${((now() - t0) / 1000).toFixed(1)}s]`, ...a);

let phase = 'connect';
const lat = { active: [], burst: [], wake: [] };
const expected = { active: 0, burst: 0, wake: 0 };
const received = { active: 0, burst: 0, wake: 0 };
const serverDelivered = { active: 0, burst: 0, wake: 0 };
const publishErrors = [];
const closes = [];
let opened = 0;
let failed = 0;
let pongs = 0;
const pongRtt = [];
const sockets = [];

function openSocket(org, tab, pings) {
  return new Promise((resolve) => {
    const started = now();
    const ws = new WebSocket(`${wsBase}/live?org=${PREFIX}${org}&t=h.p`);
    const s = { ws, org, tab, openedAt: 0, lastPing: 0, pings, closed: false };
    ws.addEventListener('open', () => {
      s.openedAt = now();
      opened += 1;
      resolve({ ok: true, ms: s.openedAt - started });
    });
    ws.addEventListener('message', (m) => {
      if (m.data === 'pong') {
        pongs += 1;
        if (s.lastPing) pongRtt.push(now() - s.lastPing);
        return;
      }
      const ev = JSON.parse(m.data);
      received[ev.p] += 1;
      lat[ev.p].push(now() - ev.s);
    });
    ws.addEventListener('close', (c) => {
      if (!s.openedAt) {
        failed += 1;
        resolve({ ok: false });
      } else if (phase !== 'closing') {
        closes.push({ code: c.code, org: s.org, tab: s.tab, atS: Math.round((now() - t0) / 1000), afterS: Math.round((now() - s.openedAt) / 1000), pings: s.pings });
      }
      s.closed = true;
    });
    ws.addEventListener('error', () => {});
    sockets.push(s);
  });
}

async function publish(events, p) {
  try {
    const res = await fetch(`${BASE}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-proto-key': KEY },
      body: JSON.stringify(events),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    serverDelivered[p] += body.delivered;
  } catch (e) {
    publishErrors.push(String(e).slice(0, 120));
  }
}

let seq = 0;
function makeEvents(n, p, coldShare) {
  const events = [];
  for (let i = 0; i < n; i++) {
    const cold = Math.random() < coldShare;
    const org = cold ? `${PREFIX}cold-${Math.floor(Math.random() * ORGS)}` : `${PREFIX}${Math.floor(Math.random() * ORGS)}`;
    if (!cold) expected[p] += TABS;
    events.push({ org, e: { id: ++seq, p, s: now(), kind: 'run.finished', status: 'succeeded' } });
  }
  return events;
}

async function drive(p, rate, seconds) {
  phase = p;
  const tickMs = (1000 * BATCH) / rate;
  const end = now() + seconds * 1000;
  const inflight = [];
  while (now() < end) {
    inflight.push(publish(makeEvents(BATCH, p, COLD_SHARE), p));
    await sleep(tickMs);
  }
  await Promise.all(inflight);
}

const pinger = setInterval(() => {
  for (const s of sockets) {
    if (s.pings && !s.closed && s.ws.readyState === 1) {
      s.lastPing = now();
      s.ws.send('ping');
    }
  }
}, PING_S * 1000);

function pct(a, q) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}
const summary = (a) => ({ n: a.length, p50: pct(a, 0.5), p95: pct(a, 0.95), p99: pct(a, 0.99), max: a.length ? Math.max(...a) : null });

log(`connecting ${ORGS * TABS} sockets to ${wsBase} …`);
const connectTimes = [];
const pending = [];
let index = 0;
for (let org = 0; org < ORGS; org++) {
  for (let tab = 0; tab < TABS; tab++) {
    pending.push(openSocket(org, tab, index >= NOPING).then((r) => r.ok && connectTimes.push(r.ms)));
    index += 1;
    if (index % CONNECT_PER_S === 0) await sleep(1000);
  }
}
await Promise.all(pending);
log(`open ${opened}, failed ${failed}; connect ${JSON.stringify(summary(connectTimes))}`);

log(`active: ${RATE}/s for ${ACTIVE_S}s`);
await drive('active', RATE, ACTIVE_S);
log(`burst: ${BURST_RATE}/s for ${BURST_S}s`);
await drive('burst', BURST_RATE, BURST_S);
await sleep(3000);

phase = 'idle';
log(`idle ${IDLE_S}s (rooms should hibernate; ${NOPING} sockets send no keepalive)`);
await sleep(IDLE_S * 1000);

phase = 'wake';
const wake = [];
for (let i = 0; i < Math.min(WAKE_ORGS, ORGS); i++) {
  expected.wake += TABS;
  wake.push({ org: `${PREFIX}${i}`, e: { id: ++seq, p: 'wake', s: now(), kind: 'engine.status', status: 'unreachable' } });
}
await publish(wake, 'wake');
await sleep(3000);

phase = 'closing';
clearInterval(pinger);
const stillOpen = sockets.filter((s) => s.ws.readyState === 1).length;
for (const s of sockets) s.ws.close(1000, 'done');
await sleep(1500);

const result = {
  params: { BASE, ORGS, TABS, RATE, ACTIVE_S, BURST_RATE, BURST_S, IDLE_S, COLD_SHARE, BATCH, PING_S, NOPING },
  sockets: { opened, failed, stillOpenAtEnd: stillOpen, connectMs: summary(connectTimes) },
  unexpectedCloses: closes,
  pongs,
  pongRttMs: summary(pongRtt),
  phases: Object.fromEntries(
    ['active', 'burst', 'wake'].map((p) => [p, { expected: expected[p], received: received[p], serverDelivered: serverDelivered[p], latencyMs: summary(lat[p]) }]),
  ),
  publishErrors: publishErrors.slice(0, 10),
  publishErrorCount: publishErrors.length,
};
writeFileSync(OUT, JSON.stringify(result, null, 2));
log('done →', OUT);
console.log(JSON.stringify(result, null, 2));
process.exit(0);
