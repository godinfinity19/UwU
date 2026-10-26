// PROTOTYPE — the load and cost model for live statuses (PRD-20) at N customers.
// Prices: Cloudflare's published rates (workers/platform/pricing, 2026-10-02). Per-operation
// costs: MEASURED on Cloudflare on 2026-10-26 with `wrangler tail` (wall/CPU per invocation).
// Customer behaviour: ASSUMED, three scenarios — change them and run again: `node model.mjs`.

const N = Number(process.env.CUSTOMERS ?? 1000);
const DAYS = 30;

const PRICE = {
  workers: { base: 5, includedReq: 10e6, perMReq: 0.3, includedCpuMs: 30e6, perMCpuMs: 0.02 },
  // Durable Objects: billable usage is rounded UP to the next million before the rate applies
  do: { includedReq: 1e6, perMReq: 0.15, includedGBs: 400e3, perMGBs: 12.5, incomingPerRequest: 20, gb: 0.128 },
  queues: { includedOps: 1e6, perMOps: 0.4, opsPerMessage: 3 },
};

const MEASURED = {
  roomWallMsWithPages: 24.4, // mean wall time of publish() into a room with 2 open pages (n=2181)
  roomWallMsEmpty: 34.4, // mean wall time of publish() into a room with none (n=676)
  roomWallMsUpgrade: 1.0, // room side of opening a connection
  checkCpuMs: 0.225, // 40 health checks cost 9 ms of CPU in one invocation
  publishCpuMsPerEvent: 0.125, // the Worker side of publishing (1.25 ms per 10 events)
};

const ASSUMED_CPU = {
  ingestMs: 2, // the real ingest: verify the signature, write the run, publish — 16× the measured publish
  upgradeMs: 1, // the real upgrade: session + membership — 12× the measured 0.08 ms
  cronMs: 1,
};

const SCENARIOS = {
  light: { engines: 1.2, checkEverySec: 60, pageHoursPerDay: 1, pagesWhenOpen: 1.2, sessionsPerDay: 3, runsPerDay: 20, eventsPerRun: 2 },
  expected: { engines: 1.5, checkEverySec: 60, pageHoursPerDay: 3, pagesWhenOpen: 1.5, sessionsPerDay: 6, runsPerDay: 100, eventsPerRun: 2 },
  heavy: { engines: 3, checkEverySec: 60, pageHoursPerDay: 8, pagesWhenOpen: 2, sessionsPerDay: 15, runsPerDay: 2000, eventsPerRun: 3 },
};
const RECONNECTS_PER_OPEN_HOUR = 1; // measured: 3–6.5% of fresh connections dropped in 5 min, in bursts
const PING_EVERY_SEC = 30;
const CHECKS_PER_BATCH = 50;
const PEAK_FACTOR = 5; // busiest hour vs the day's average

const overMillions = (used, included) => Math.ceil(Math.max(0, used - included) / 1e6);
const over = (used, included) => Math.max(0, used - included) / 1e6;
const money = (x) => `$${x.toFixed(2)}`;
const big = (x) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(1)}k` : x.toFixed(1));

function run(name, s) {
  const pageHours = N * s.pageHoursPerDay * s.pagesWhenOpen * DAYS;
  const connections = N * s.sessionsPerDay * DAYS + pageHours * RECONNECTS_PER_OPEN_HOUR;
  const pings = (pageHours * 3600) / PING_EVERY_SEC;
  const events = N * s.runsPerDay * s.eventsPerRun * DAYS;
  const shareWithPages = Math.min(1, s.pageHoursPerDay / 24);
  const checks = (N * s.engines * DAYS * 86400) / s.checkEverySec;
  const batches = checks / CHECKS_PER_BATCH;
  const crons = DAYS * 24 * 60;

  const wReq = events + connections + batches + crons;
  const wCpu = events * ASSUMED_CPU.ingestMs + connections * ASSUMED_CPU.upgradeMs + checks * MEASURED.checkCpuMs + crons * ASSUMED_CPU.cronMs;
  const dReq = events + connections + pings / PRICE.do.incomingPerRequest;
  const dGBs =
    (events * shareWithPages * MEASURED.roomWallMsWithPages + events * (1 - shareWithPages) * MEASURED.roomWallMsEmpty + connections * MEASURED.roomWallMsUpgrade) /
    1000 * PRICE.do.gb;
  const qOps = batches * PRICE.queues.opsPerMessage;

  const cost = {
    'Workers plan (shared with the whole site)': PRICE.workers.base,
    'Workers requests': over(wReq, PRICE.workers.includedReq) * PRICE.workers.perMReq,
    'Workers CPU': over(wCpu, PRICE.workers.includedCpuMs) * PRICE.workers.perMCpuMs,
    'Rooms: requests': overMillions(dReq, PRICE.do.includedReq) * PRICE.do.perMReq,
    'Rooms: duration': overMillions(dGBs, PRICE.do.includedGBs) * PRICE.do.perMGBs,
    'Queues (health-check batches)': over(qOps, PRICE.queues.includedOps) * PRICE.queues.perMOps,
  };
  const total = Object.values(cost).reduce((a, b) => a + b, 0);

  const onlineShare = Math.min(1, s.pageHoursPerDay / 8); // pages open during an 8-hour working day
  const peak = {
    openPages: Math.round(N * onlineShare * s.pagesWhenOpen),
    eventsPerSec: (N * s.runsPerDay * s.eventsPerRun / 86400) * PEAK_FACTOR,
    dbWritesPerSec: (N * s.runsPerDay * 2 / 86400) * PEAK_FACTOR, // a run is written when it starts and when it ends
    checksPerSec: (N * s.engines) / s.checkEverySec,
  };

  // the alternative: every open page asks the server every 5 seconds
  const polls = pageHours * 720;
  const pollCpuMs = 15; // ASSUMED: one dashboard read through Next and Supabase
  const pollCost = over(polls, PRICE.workers.includedReq) * PRICE.workers.perMReq + over(polls * pollCpuMs, PRICE.workers.includedCpuMs) * PRICE.workers.perMCpuMs;

  console.log(`\n=== ${name} — ${N} customers, ${DAYS} days ===`);
  console.log(
    `volumes: events ${big(events)} · connections ${big(connections)} · keepalives ${big(pings)} · health checks ${big(checks)} · Worker requests ${big(wReq)} · Worker CPU ${big(wCpu)} ms · room requests ${big(dReq)} · room duration ${big(dGBs)} GB-s · queue ops ${big(qOps)}`,
  );
  for (const [k, v] of Object.entries(cost)) console.log(`  ${k.padEnd(44)} ${money(v)}`);
  console.log(`  ${'TOTAL a month'.padEnd(44)} ${money(total)}   (${money(total / N)} a customer; ${money(total - PRICE.workers.base)} beyond the plan the site already needs)`);
  console.log(
    `peak: ${peak.openPages} pages open · ${peak.eventsPerSec.toFixed(1)} events/s · ${peak.dbWritesPerSec.toFixed(1)} run writes/s to Supabase · ${peak.checksPerSec.toFixed(1)} health checks/s`,
  );
  console.log(`instead, polling every 5 s: ${big(polls)} requests/month ≈ ${money(pollCost)} in Workers alone, and ${(polls / (DAYS * 86400) * 3).toFixed(1)} reads/s on Supabase at peak`);
  return { name, total, cost, peak };
}

for (const [name, s] of Object.entries(SCENARIOS)) run(name, s);
