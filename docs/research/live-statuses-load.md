# Live statuses at 1000 customers: measured on Cloudflare, priced at the published rates

> Measurement note, 2026-10-26, for `PRD-20` and `ADR-091`. The owner approved the live-status design
> on one condition: "measure it and simulate it: if we have 1000 customers, what will the load be,
> and how much will we pay." The prototype, the load generator, the tail analysis, the cost model
> and every raw result are on the branch **`proto/live-statuses`** (`prototypes/live-statuses/`);
> `main` keeps the answer.

## The answer

- **It holds.** On Cloudflare itself, 1000 customers with two pages each (2,000 open connections) and
  up to 300 events a second: every event reached every page that was connected when it was sent.
  From a datacenter (the AWS server) an event reached its pages in **17 ms** at the median, 38 ms at
  the 95th percentile.
- **It costs almost nothing at the expected load:** about **$2.21 a month beyond the $5 Workers plan**
  the site already needs, for all 1000 customers. Under a heavy load (every customer running an
  automation every 45 seconds) about **$107 a month**, $0.11 a customer. Polling every 5 seconds
  instead would cost $55 and $204 in Workers alone, and put 112 and 400 reads a second on Supabase.
- **Connections drop, in bursts, on Cloudflare's side**, so the page must reconnect by itself and
  re-read the current state after every reconnect. This is now a rule of the design (`ADR-091`).
- **Under heavy load the bottleneck is the database, not the live layer:** ~230 run writes a second
  at the peak. That is where the run history moves to ClickHouse and Supabase keeps the current state.

## What was measured, and how

The prototype is the design in miniature: a Worker, a Durable Object room per organisation, pages
holding **hibernating WebSockets** (`acceptWebSocket`), a keepalive (`"ping"` every 30 s) answered by
the runtime without waking the room (`setWebSocketAutoResponse`), an upgrade that spends the CPU of a
session check (an ES256 verify), a publish endpoint, and a health-check endpoint. It ran as a
separate, temporary Worker (`uwumat9-live-proto`, workers.dev), sized to stay inside the free
allowance of either plan, and was **deleted afterwards** (its address answers 404).

`wrangler tail --format json` recorded **3,789 invocations** with Cloudflare's own `cpuTime` and
`wallTime` for each ([Cloudflare changelog, 2025-04-09](https://developers.cloudflare.com/changelog/post/2025-04-09-workers-timing/)).
Durable Objects bill wall time while active and nothing while hibernating
([DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)); Workers bill CPU only
([Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)).

### Runs

| Run | Where from | Load | Result |
|---|---|---|---|
| Local, small | owner's PC → local workerd | 100 orgs × 2 pages, 50/s then 300/s | 1,200/1,200 and 1,822/1,822 delivered; 760 keepalives answered |
| Local, 1000 | owner's PC → local workerd | 1000 × 2 | one machine running both sides: 113 connections failed to open, latency in seconds; **every connected page still got every event the room sent** |
| **Cloud, 1000** | owner's PC (Egypt) → Cloudflare | 1000 × 2 = 2,000 pages; 50/s for 120 s, 300/s for 20 s, 150 s idle, then a wake | 2,000/2,000 opened (median 552 ms); 9,452 and 9,196 delivered = exactly what the rooms sent; median latency 101 ms and 83 ms; first event after the idle in 0.8–1.2 s; 19,547 keepalives answered |
| **Cloud, side by side** | owner's PC and the AWS server at once | 500 × 2 each; 20/s for 60 s, 240 s idle | see the two tables below |

### Delivery and latency (cloud, side by side)

| | From the owner's home | From AWS (Stockholm) |
|---|---|---|
| Delivered / sent by the rooms | 1,886 / 1,886 | 1,888 / 1,888 |
| Latency, publish → page (median / p95 / p99) | 104 / 427 / 589 ms | **17 / 38 / 133 ms** |
| First event to a room asleep for 4 minutes (median / p95) | 629 / 1,105 ms | **106 / 189 ms** |
| Keepalive round trip (median) | 65 ms | 60 ms |

The home numbers are the home line; the datacenter numbers are the system.

### Dropped connections

| | Home | AWS |
|---|---|---|
| Connections closed with 1006 during ~5 minutes | 30 of 1,000 (3%) | 65 of 1,000 (6.5%) |
| Drops at the same second | yes: 150 s, 190 s, 274 s, 309–310 s | yes: 124 s (16), 188–191 s (45), 254 s (4) |
| Customers whose two pages dropped together | 14 | 27 |
| Pages without a keepalive that dropped | 0 | 0 |

The rooms themselves received the 1006 closes. Drops arrive in bursts, both pages of a customer at
once, from a datacenter more than from home: **rooms are restarted or moved on Cloudflare's side**
(its docs: the runtime "decides if and when to transition the object to the inactive state, for
example deciding to move the object to a different host" —
[DO lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)).
The rate was measured on rooms created minutes earlier; the steady-state rate of long-lived rooms was
not measured. Either way the page must reconnect, and an event sent while it is reconnecting is lost
to it: hence the rule to re-read the state after each reconnect.

### Cost of each operation (tail, Cloudflare production)

| Operation | n | CPU | Wall in the room (what is billed) |
|---|---|---|---|
| Publish into a room with 2 pages | 2,181 | under 1 ms | mean 24.4 ms, p50 15, p95 39 |
| Publish into a room with no page | 676 | under 1 ms | mean 34.4 ms, p50 16, p95 119 |
| Worker side of a publish (10 events a request) | 655 | mean 1.25 ms (0.125 per event) | not billed |
| Opening a connection, Worker side, ES256 verify included | 87 | mean 0.08 ms | not billed |
| Opening a connection, room side | 3 | under 1 ms | 1 ms |
| 40 health checks in one invocation (to customer zero's `/healthz`) | 5 runs | **9 ms** (0.225 per check) | 364–615 ms, 40/40 answered |
| Keepalives | 19,547 | answered by the runtime | none (never reached the room) |

Outcomes: 3,782 ok, 4 canceled, 2 response stream disconnected, 1 unknown.

## The model: 1000 customers, a month

`prototypes/live-statuses/model.mjs` on the branch; change an assumption and run it again.

**Prices** (Cloudflare, published 2026-10-02): Workers Paid $5 a month with 10 M requests and 30 M CPU-ms
included, then $0.30 per million requests and $0.02 per million CPU-ms. Durable Objects: 1 M requests
and 400,000 GB-s included, then $0.15 per million and $12.50 per million GB-s, **rounded up to the next
million**; incoming WebSocket messages count 20 to a request; 128 MB billed per active object. Queues:
1 M operations included, then $0.40 per million, 3 operations a message.

**Measured** (above): room wall time 24.4 / 34.4 ms per publish, 0.225 ms CPU per health check.
**Assumed, on purpose high:** 2 ms CPU for the real ingest of an event (signature, database write,
publish: 16 times the measured publish) and 1 ms for the real upgrade (session and membership: 12 times
the measured 0.08 ms).

**Customer behaviour (assumed, three scenarios):**

| Per customer | Light | Expected | Heavy |
|---|---|---|---|
| Engines connected | 1.2 | 1.5 | 3 |
| Health check | every 60 s | every 60 s | every 60 s |
| Hours a day with a page open | 1 | 3 | 8 |
| Pages open at once | 1.2 | 1.5 | 2 |
| Sessions a day | 3 | 6 | 15 |
| Runs a day | 20 | 100 | 2,000 (one every 45 s) |
| Live events a run | 2 | 2 | 3 |

Plus one reconnect per open page-hour (the measured drops) and a keepalive every 30 s.

**Result:**

| A month, 1000 customers | Light | Expected | Heavy |
|---|---|---|---|
| Events | 1.2 M | 6.0 M | 180 M |
| Connections opened | 126 k | 315 k | 930 k |
| Health checks | 51.8 M | 64.8 M | 129.6 M |
| Workers requests / CPU | 2.4 M / 14 M ms | 7.7 M / 27 M ms | 184 M / 390 M ms |
| Room requests / duration | 1.5 M / 5.2 k GB-s | 7.1 M / 25.5 k GB-s | 184 M / 716 k GB-s |
| Workers plan (the site needs it anyway) | $5.00 | $5.00 | $5.00 |
| Workers requests + CPU | $0 | $0 | $59.27 |
| Rooms: requests + duration | $0.15 | $1.05 | $39.95 |
| Queues (health-check batches) | $0.84 | $1.16 | $2.71 |
| **Total** | **$5.99** | **$7.21** | **$106.93** |
| **Beyond the plan** | **$0.99** | **$2.21** | **$101.93** ($0.11 a customer) |

**Load at the busiest hour** (5 times the day's average):

| | Light | Expected | Heavy |
|---|---|---|---|
| Pages open at once | 150 | 563 | 2,000 |
| Events a second | 2.3 | 11.6 | 347 |
| Run writes a second to Supabase | 2.3 | 11.6 | **231** |
| Health checks a second | 20 | 25 | 50 |

Measured head-room: 2,000 pages and 300 events a second, with no loss, from one generator. The
heavy peak (347/s) is just past what was driven; rooms are independent, so the limit that shows
first is not Cloudflare's but the database's.

**Supabase at the heavy peak:** ~231 writes a second is past what a shared-CPU instance should be
asked to carry. Its compute sizes ([Supabase docs](https://supabase.com/docs/guides/platform/compute-and-disk)):
Micro ~$10, Small ~$15, Medium ~$60, **Large ~$110 (2 dedicated vCPUs)** a month. Better: keep one row
of current state per workflow in Supabase and send the run history to ClickHouse
(`docs/research/clickhouse-confluent-realtime.md`), which is what its credits are for.

**The alternative, polling every 5 s:** 25.9 M / 97.2 M / 345.6 M requests a month, $11.95 / $54.72 /
$203.76 in Workers alone (at an assumed 15 ms CPU per read), and 30 / 112 / 400 reads a second on
Supabase at the peak. Push is cheaper than asking, at every scale.

## What the measurement decided (folded into `ADR-091`)

1. **Rooms sleep.** Hibernation API only, keepalive answered by the runtime; nothing in a room may
   keep it awake (no timers, no awaited fetch).
2. **Pages reconnect and re-read.** Automatic reconnect with backoff and jitter; after every reconnect
   the page re-reads its state. Events carry the time they happened, and the page ignores one older
   than what it shows.
3. **Health checks never run in a room.** A room waiting on a customer's server pays wall time
   (0.2 s × 128 MB per check) and never sleeps. A Cron Trigger each minute hands batches of 50 to a
   Queue; consumers check, and write and publish only a change: 0.225 ms of CPU a check.
4. **Publish always, after the write.** Telling a room with no page is cheaper ($0.15 per million)
   than tracking who is online (a KV read per event, $0.50 per million past the included 10 M).
5. **The database is the first limit.** At heavy volume the history goes to ClickHouse.

## Limits of this measurement

- One generator machine at a time; 2,000 connections and 300 events a second were the most driven.
- The drop rate is from rooms minutes old, over five-minute windows; long-lived rooms were not measured.
- The tail is a sample (3,789 of ~20,000 invocations; it reconnected once).
- The health-check CPU was measured against one host (customer zero); 1000 different hosts may cost
  more TLS work. Six connections at a time per invocation waiting for headers
  ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)) is why the checks are
  split into batches of 50.
- Customer behaviour is assumed; the model is there to be re-run with real numbers.

## Credits, answered

The owner received both grants around **2026-10-12**. ClickHouse's are valid 12 months, so until about
**2027-10-12**; the plan to use them for run history and clip performance (above) should start well
before then. Confluent's cover up to a year; nothing here needs them.
