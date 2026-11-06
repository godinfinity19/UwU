# ClickHouse, Confluent and live statuses: what each can do for the control plane

> Research note, 2026-10-25. Asked by the owner, who holds about **$5,000 in ClickHouse Cloud
> credits** and **$2,000–3,000 in Confluent Cloud credits**, and who wants every status in the
> platform to be live (ISSUES `PRD-20`). Every fact below is from the vendor's own page, linked
> next to it; an estimate is marked as one. Prices are the published list prices on this date.

## The answer in four lines

1. **Neither product makes a status live in the browser.** ClickHouse is an analytics database and
   Confluent is an event log between servers; neither pushes to a page. Live statuses are built on
   what we already run: a Cloudflare Durable Object per organisation holding the open pages'
   WebSockets (§3).
2. **ClickHouse fits a real need we will have soon:** the full history of runs and, above all, the
   clip workflow's performance numbers (views and engagement per clip per platform over time), and
   the customer analytics that managed mode promises (`ADR-080`). Not before that data exists.
3. **Confluent does not fit now.** Our event volume is tiny, its cheapest cluster is close to free
   anyway, our Workers cannot hold a Kafka consumer open, and it would add a vendor, keys and a
   network hop. Worth revisiting when several consumers need the same stream at volume.
4. **Both credit grants expire after 12 months** (ClickHouse by its terms; Confluent's program
   covers "up to one year"). Whether the clock has started depends on when they were granted:
   the owner can read it in each console's billing page.

---

## 1. ClickHouse Cloud

**What it is.** A column-oriented analytics database, hosted. Built for aggregations over very
large append-only tables (events, metrics, logs), not for the transactional rows Supabase holds.

**Price model** ([clickhouse.com/pricing](https://clickhouse.com/pricing.md)):
- Usage-based, **no monthly minimum**; compute metered per minute and **scales to zero when
  idle**; storage billed continuously.
- 1 compute unit = 8 GiB RAM + 2 vCPU. Plans: **Basic** (up to 1 TB, 8–12 GiB, 1 zone, daily
  backup), **Scale** (unlimited storage, 2+ zones, autoscaling), **Enterprise**.
- The page's rate table lists Enterprise rates only, for example AWS `eu-central-1`: **$0.46974
  per unit-hour** and **$26.95 per TB-month**. *Estimate:* one 8 GiB service running every hour of
  a month (732 h) costs at most about **$344** at that rate; Basic is cheaper, and idle hours cost
  nothing. The calculator on the same page gives the Basic figure.
- ClickPipes (managed ingestion): streaming sources **$0.20 per compute-unit-hour + $0.04 per GB**;
  Postgres CDC priced separately.
- **ClickStack** (their logs/traces product) sizes from ingest volume with a floor of **2 × 8 GiB
  replicas**: always-on compute that would spend the grant in months. Not a fit for our logs.

**The credits** ([startup offer](https://clickhouse.com/startup-offer),
[program terms](https://clickhouse.com/legal/agreements/cloud-startup-program)):
- $5,000, **valid for 12 months**, Basic Support included; for startups under three years old,
  pre-Series D, new to ClickHouse Cloud, through a partner code.
- ClickHouse "is not required to notify Company when Program Benefits are exhausted", and usage
  beyond the credits is billed. Spend alerts exist (50/75/90/100% of a threshold) and should be
  set on day one.

**It works from where we run:**
- The official `@clickhouse/client-web` is built on Fetch and Web Streams and is **compatible with
  Cloudflare Workers** ([docs](https://clickhouse.com/docs/integrations/language-clients/js),
  [npm](https://www.npmjs.com/package/@clickhouse/client-web)). Plain HTTPS also works.
- **ClickPipes replicates Supabase Postgres natively** (over IPv6), table by table through a
  publication ([guide](https://clickhouse.com/docs/integrations/clickpipes/postgres/source/supabase)).
  So the operational rows stay in Supabase and their history flows into ClickHouse with no code
  in our Worker. Note that guide's own warning: raising `max_slot_wal_keep_size` restarts the
  Supabase database.

**Where it fits our product, concretely:**

| Use | Why ClickHouse and not Postgres | When |
|---|---|---|
| **Clip performance** — views, likes, watch time per clip per platform, polled over its first weeks | One customer posting one video a day is ~50 posts a day; an hourly reading of each for 30 days is ~36,000 rows a day per customer *(estimate)*. A hundred customers is ~100 million rows a month: aggregation territory | When the clip workflow publishes (after `PRD-18`) |
| **Run history** — every run and step of every workflow, kept for months | Supabase keeps the current state and the last runs a page needs; trends (success rate by day, slowest step, failures by template) are scans over all of it | When a customer has months of runs |
| **Customer insights in managed mode** (`ADR-080`: settings, status, insights and analytics through our UI) | The same tables, queried per organisation | With managed mode |
| **Usage metering for billing** | Sums per organisation per month over every event | With billing |
| ~~Live statuses~~ | Not a push system | — |
| ~~Our logs~~ | ClickStack's minimum is two always-on replicas | — |

**A side note on the clip workflow:** the heatmap picks the moment; ClickHouse is where we would
learn which picked moments actually performed, per platform, which is the data a better picker
would be trained on.

## 2. Confluent Cloud

**What it is.** Hosted Apache Kafka (a durable, ordered event log many consumers can read at their
own pace) plus Flink (stream processing), connectors and governance. **IBM completed its
acquisition of Confluent on 2026-03-17** for $31 a share, about $11 billion
([IBM newsroom](https://newsroom.ibm.com/2026-03-17-ibm-completes-acquisition-of-confluent,-making-real-time-data-the-engine-of-enterprise-ai-and-agents));
its direction since is enterprise AI and IBM's stack.

**Price model** ([confluent.io pricing](https://www.confluent.io/confluent-cloud/pricing/)):

| Cluster | Compute | Data in/out | Stored | Starting estimate (their 70% utilisation) | SLA |
|---|---|---|---|---|---|
| **Basic** | **first eCKU free**, then $0.14/eCKU-hour | $0.05/GB | $0.08/GB-month | **$0/month** | 99.5% |
| Standard | $0.75/eCKU-hour | $0.035–0.050/GB | $0.08/GB-month | ~$385/month | 99.9–99.99% |
| Enterprise | $1.75–2.25/eCKU-hour | $0.020–0.050/GB | $0.08/GB-month | ~$895/month | 99.99% |

Connectors are billed per task-hour plus per GB; Flink per CFU-minute (same page).

**The credits** ([Confluent for Startups](https://www.confluent.io/startups/),
[free trial docs](https://docs.confluent.io/cloud/current/get-started/free-trial.html)):
- The program runs Confluent Cloud "for up to one year with free product credits".
- **Trap:** if a promotional code's credit runs out or expires **without a payment method on
  file, Confluent suspends the organisation, which "can result in disruption or data loss"**; after
  30 days suspended, resources are deleted. The balance and expiry date are on Billing & payment →
  Payment details & contacts.

**From our Workers:**
- **Producing works over HTTPS:** `POST /kafka/v3/clusters/{id}/topics/{topic}/records` with an
  API key in Basic auth, available on every cluster type, Basic included
  ([REST API](https://docs.confluent.io/cloud/current/kafka-rest/kafka-rest-cc.html),
  [reference](https://docs.confluent.io/cloud/current/ccloud/produce-record/)). Under a hundred
  single requests a second, thousands in streaming mode.
- **Consuming is the problem.** A Worker answers requests; it cannot keep a Kafka consumer group
  open. The REST page's introduction says the API can "consume from topics", but it documents no
  consume endpoint or its conditions: **unconfirmed**. The documented ways to get events back out
  are a native Kafka client (an always-on service we would have to run) or a managed sink
  connector calling our endpoint (billed per task-hour).

**Where it could fit, and why not now:**
- A Kafka log earns its keep when **several consumers** need the **same stream** at **volume**:
  for example every run event feeding the live-status rooms, Supabase and ClickHouse at once,
  replayable after an outage. ClickPipes reads Kafka directly, so Confluent → ClickHouse needs no
  code.
- Today we have no customer traffic, one consumer for each event, and a Basic cluster that costs
  about nothing even without credits. The credits would pay for little, and the cost would be a
  second platform to secure, monitor and pay for after a year.
- **Revisit when** run events from customer engines exceed what a Worker and a Durable Object
  absorb comfortably, or when a second consumer of the same events appears.

## 3. Live statuses: what actually delivers them

The browser needs a channel the server can push on, and the events need a source.

**The channel: a Durable Object per organisation, WebSockets with hibernation.**
- The page opens `wss://dashboard…/live`; the Worker checks the session cookie (httpOnly, sent with
  the upgrade) and the membership, then hands the socket to that organisation's object. **The
  browser never holds a token**, so the rule that the browser never calls Supabase directly
  (`CLAUDE.md`, security notes) stands.
- Cost ([DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)): on
  both Free and Paid plans (SQLite-backed). **Outgoing WebSocket messages are free**; incoming ones
  count 20:1; with the Hibernation API an idle object with open sockets **incurs no duration
  charge**. Free plan: 100,000 requests and 13,000 GB-s a day. Cloudflare's own example of
  10,000 connected clients each sending a message a minute comes to about $20.65 a month on Paid.
- It fits our build: OpenNext's documented **custom worker** re-exports the generated fetch
  handler and can export a Durable Object class and a `scheduled` handler
  ([OpenNext how-to](https://opennext.js.org/cloudflare/howtos/custom-worker)); new classes are
  declared in Wrangler's `exports`
  ([DO class exports](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)).
  One cost of that: a Worker that exports a Durable Object class cannot use preview URLs
  ([OpenNext issue #1236](https://github.com/opennextjs/opennextjs-cloudflare/issues/1236)); a
  separate small Worker for the object avoids it.

**The sources:**
1. **Our own actions** (connect, test, switch a workflow, install): publish to the room right after
   the database write. The page that acted already refreshes itself (`revalidatePath`); the room
   tells every other open page.
2. **Engine health:** a scheduled check (a Cron Trigger, or the room's own alarm) asks each
   connected engine if it answers (`/healthz` for n8n, an API read for Make) and writes and
   publishes only a change. The July connection to the stopped Hostinger server would have turned
   to unreachable on the first pass.
3. **Runs:** the workflows we install report their own start, steps and end to a signed endpoint
   of ours (the per-connection webhook secret already exists, `webhook_secret_ciphertext`), which
   is how "the spec" (the same contract on every engine) gives live runs on n8n and Make alike.
   The customer's own workflows keep the periodic sync.
4. **Servers being provisioned:** the provider's status, polled while a server is being made.

**Rejected: Supabase Realtime.** It is already in our stack, but subscribing needs the user's
Supabase token in the browser's JavaScript, which today never holds it.

## 4. What to do with the credits

| Credit | Recommendation |
|---|---|
| ClickHouse $5,000 / 12 months | **Use it for analytics, starting when the clip workflow publishes.** First: clip performance and run history, fed by ClickPipes from Supabase (no Worker code) or written directly with `client-web`. Region next to Supabase. Set a spend alert before creating a service. Not for logs. |
| Confluent $2–3k / up to 12 months | **Do not build on it now.** If kept, add a payment method so an expired code cannot suspend the organisation, and spend nothing. If it lapses unused, nothing is lost: the Basic cluster we would need later starts at $0 without credits. |

## 5. Open, for the owner

- When was each grant made, and what expiry date does each console show? (Decides whether
  ClickHouse's 12 months are already running.)
- The live-status design in §3 is a proposal until he approves it; then it becomes an ADR.

> **Answered (2026-10-26):** both grants arrived around 2026-10-12, so ClickHouse's run until about
> 2027-10-12 (`live-statuses-load.md`, "Credits, answered"). The design in §3 was measured, approved
> as `ADR-091` with a one-minute ticket for the socket instead of the cookie on the upgrade, and seen
> working in production on 2026-10-27 (`CL-99`).
