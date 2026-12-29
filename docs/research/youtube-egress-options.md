# YouTube egress: what a residential IP costs, and what removes the need for one

> Asked by the owner on 2026-11-05 (`PRD-18`, `ADR-096`): "Is there a cheaper amount we could pay
> a third party for a proxy or an ISP? Would that be cheaper than a network of phones on a special
> data package at home? Do companies offer anything else, a normal IP itself, or a way around the
> gap in the plan?" Prices below were read on 2026-11-05 from the pages cited. Most comparison
> pages are written by proxy vendors, so treat them as ranges, and read the vendor's own page
> before buying.

## What we know from our own pilot (2026-10-25, `CL-90`)

- From a datacenter address (AWS Stockholm) every YouTube client answered `LOGIN_REQUIRED`.
  The yt-dlp maintainers say the same of DigitalOcean: "YT blocks digitalocean IP addresses"
  ([yt-dlp#13336](https://github.com/yt-dlp/yt-dlp/issues/13336)). **A Contabo server is a
  datacenter address too,** so moving customer zero there does not remove the egress problem.
- From the owner's home WE line the same download needed no login, no cookies and no PO token.
- A 30 s section of 1080p is about 7.6 MB. Three clips a video is about 23 MB of sections, plus
  the page, the player script and the heatmap (not measured).
- **Volume for customer zero:** one video a day is about 0.7 GB a month; three a day about
  2.1 GB. For 100 customers at that rate, 70 to 210 GB.
- The media URL is bound to the address that asked for it (`ip=` in the URL). A proxy must keep
  one exit address for the whole download: a sticky session, never a new IP per request.

## The options, priced

Rates use about 50 EGP to the dollar (the latest dated quote found was 49.82 on 2026-08-06,
[goldpricez](https://goldpricez.com/currency-rates/egypt); no November quote was found).

| Option | What it gives | Price | Per GB | Customer zero (1–3 GB a month) |
|---|---|---|---|---|
| **Our home WE line** (ADR-096) | one real home address, dynamic | already paid | WE Life 1850: 1,850 EGP for 1,350 GB ≈ 1.4 EGP ([flatswipe](https://flatswipe.app/en/guides-egypt/egypt-home-internet), July 2026) | ≈ 0 extra |
| **A second WE line just for this** | a second home address | WE Life 375: 375 EGP for 220 GB a month; WE Life 800: 800 EGP for 400 GB | ≈ 1.7–2 EGP | 375 EGP (≈ $7.5) a month, plus a device |
| **Phones on mobile data at home** | mobile addresses (CGNAT, rarely blocked) | iProxy.online $9–12.5 per phone per 30 days, plus the SIM's plan ([iproxy.online](https://iproxy.online/)). Data, from a store check in August 2026: WE 61 GB for 1,267.56 EGP, Vodafone 66 GB for 1,416 EGP, Orange 102 GB for 1,417 EGP ([Traveltomtom](https://www.traveltomtom.net/destinations/africa/egypt/prepaid-sim-card-egypt)) | ≈ 14–21 EGP | ≈ 500–700 EGP a month per phone, plus the phone |
| **Residential proxies, pay as you go** | a pool of home addresses | DataImpulse from $1/GB; Decodo about $2–3.75/GB; Webshare $3.50 for 1 GB; Oxylabs $2.50–6/GB; Bright Data $4–8/GB ([Proxidize index](https://proxidize.com/research/proxy-pricing-index-2026/), [webscraping.ai](https://webscraping.ai/blog/cheapest-residential-proxies)) | ≈ 50–400 EGP | $1–24 (≈ 50–1,200 EGP) a month |
| **ISP proxies (static residential)** | one fixed address registered to a consumer ISP, hosted 24/7 | about $1–5 per IP a month; some "unlimited, fair use" (Rayobyte $5/IP for 5–99), many capped at 2–20 GB per IP ([ProxyEmpire](https://proxyempire.io/best-isp-proxies/), [Rayobyte](https://rayobyte.com/products/isp-proxies/)) | in the price, within the cap | $1–5 a month, **if YouTube accepts it** |
| **Dedicated mobile proxy port** | one 4G/5G line, unmetered | about $40–120 a month (list prices, Sept 2026), up to $250 for a US 5G package ([ProxyEmpire](https://proxyempire.io/dedicated-mobile-proxies-4g/)) | in the price | $40–250 a month |

**What the table says:**
- Per gigabyte, the home line is the cheapest by an order of magnitude, mobile data in Egypt
  is next, and every paid proxy is dearer.
- At our volume, the total is what matters, and a few dollars of pay-as-you-go residential
  traffic costs less than a phone farm: no phone, no monthly app fee, no SIM to keep alive.
- A phone farm pays off only at a volume we do not have, and it adds hardware and the
  operators' terms of use.

## What real projects found (October 2026)

- **A home egress proxy works,** the same idea as ADR-096. One pipeline sent only YouTube
  downloads and captions through a proxy on a home Windows PC, over Tailscale. That proxy allowed
  only CONNECT to port 443 for YouTube's hosts and refused every other host. They measured
  81 MB in 47 s. ([Reese-max/video-timeline-pipeline#125](https://github.com/Reese-max/video-timeline-pipeline/pull/125),
  2026-10-22)
- **Paid residential pools get flagged.** With one fixed session at a residential provider,
  4 of 6 jobs failed (three 403s, one bot check). The fix was a fresh session per attempt and up
  to three retries. ([airwolff/duly_noted#25](https://github.com/airwolff/duly_noted/pull/25),
  2026-10-31)
- **The yt-dlp maintainers do not recommend proxy services.** They closed "Is there a cheap
  alternative to residential proxies?" as a duplicate.
  ([yt-dlp#16870](https://github.com/yt-dlp/yt-dlp/issues/16870), 2026-06-04)

## What removes the need for a residential IP

For the customer's **own** channel, which is what `content-repost` serves, YouTube already
offers the heatmap officially:
- **The YouTube Analytics API's audience retention report:**
  - Dimension `elapsedVideoTimeRatio`; metrics `audienceWatchRatio` (above 1 where people
    rewatch), `relativeRetentionPerformance`, `startedWatching` and `stoppedWatching`.
  - One video per request (`video` filter), for the channel's owner, on the
    `yt-analytics.readonly` scope
    ([Google's channel reports](https://developers.google.com/youtube/analytics/channel_reports)).
- **The original file comes from the customer** (an upload, or a folder they connect) instead of
  from YouTube. It is better quality, too: no YouTube re-encode.

That path needs no proxy and no egress at all, and it stays inside YouTube's terms. It costs a
YouTube sign-in per customer (Google's OAuth verification for that scope) and a source file
they must provide. It is a product decision.

## Follow-up, same day: "a respectable ISP, static, 100% guaranteed, paid normally"

The owner rejected mobile lines and the Egyptian quota. He asked for one of two things: a paid,
static, guaranteed ISP address, or a ready service that solves this now and stays cheap at scale.

**Static ISP addresses ("ISP proxies"), checked on the vendors' own pages:**
- **IPRoyal:** $2.70 per IP for 30 days (dedicated, "keeps the same IP for as long as your plan
  lasts"); $1.80 for a 24-hour test. Traffic is included under a fair-usage policy that the page
  does not quantify ([IPRoyal](https://iproyal.com/isp-proxies/)).
- **Decodo:** dedicated ISP from $9.99 for 3 IPs. Fair use is up to 100 GB per IP and 10 TB per
  billing cycle ([Decodo fair usage](https://decodo.com/faq/getting-started/fair-usage-policy)).
- **Oxylabs:** dedicated ISP about $3.20 per IP (5 for $16), per a third-party snapshot.
- **Webshare:** static residential from $0.30 per proxy, "up to unlimited" under fair use
  ([Webshare](https://www.webshare.io/static-residential-proxy)). Webshare's *datacenter*
  addresses were 69 of 100 refused by YouTube on 2026-10-28
  ([tale-project/tale#5066](https://github.com/tale-project/tale/pull/5066)).
- **The traffic is the provider's,** abroad. A static ISP address uses none of the owner's
  Egyptian quota.

**One fixed address per video is a requirement, and a static ISP address meets it by nature:**
- The same October 2026 project found that through a rotating endpoint, 3 of 4 downloads got a
  403, because the media came from a different address than the extraction.
- Through fixed addresses, 4 of 4 downloaded.

**Nothing that downloads from YouTube is 100%, whatever the address:**
- YouTube decides which addresses it accepts, and refused part of every pool tested above.
- yt-dlp itself breaks when YouTube changes. In late October 2026 audio downloads answered 403
  from every network, home lines included, until yt-dlp 2026.10.26 (reported on GitHub).
- The providers' own rules forbid getting around a platform's restrictions. IPRoyal's policy
  (§3.2–3.3) bars circumventing "contractual or technical restrictions imposed by third-party
  platforms" and asks users to respect those platforms' terms
  ([IPRoyal AUP](https://iproyal.com/acceptable-use-policy/)).

**Ready-made download services:** Apify actors list $0.015 to $0.25 per video
([example](https://apify.com/khadinakbar/youtube-video-downloader)). At 100 customers posting
three videos a day (about 9,000 videos a month) that is about $135 to $2,250 a month, and a third
party handles every customer's video. They break when YouTube changes, too.

**The only path that is stable by construction** is the official one above: the retention report
plus the customer's own file. It downloads nothing from YouTube, so no address, quota or bot check
is involved, and it stays inside YouTube's terms.

## Recommendation (revised 2026-11-05, for the owner's decision)

> **Superseded the same evening (`ADR-097`, 2026-11-05):** the owner chose to buy one dedicated
> static ISP address ("Vendors checked" below). The official path in point 1 did not become the
> base; it stays an open product idea, not decided. The home line in point 3 (`ADR-096`) was replaced.

1. **Base, for every customer:** the official path, meaning Google's retention report and the
   customer's own file (an upload, or a file picked from their Drive). It costs nothing per
   customer and stays the same at scale.
2. **Fallback, only for a video with no file:** one dedicated static ISP address, about $3 a
   month.
   - Test it first for 24 hours ($1.80 at IPRoyal) on 20 videos from the Contabo server.
   - Then keep a second address at another provider for an automatic switch.
   - Add addresses only as the volume grows.
3. **The home line:** an optional last fallback, or dropped.
4. **Mobile lines:** no (the owner's view, and the numbers agree).

## Vendors checked (2026-11-05 evening, after the owner chose to buy an ISP address, ADR-097)

The owner's requirement: a professional vendor, a 100% dedicated residential IP that not many used
before us, of high quality. YouTube access itself is not required as a guarantee.

All prices were read on 2026-11-05 on the vendors' own pages. A judge re-read the key pages.

| Vendor | Dedicated? | Price, 1 IP a month | Use for YouTube | Refund |
|---|---|---|---|---|
| **IPRoyal** | Yes, during the order ("no one else can use the same IP addresses as you") | from $2.70 (30 d), $1.80 for 24 h; 1-IP orders allowed; third parties report about $4 for a single IP | AUP v7 §3.2–3.3 bars circumventing a platform's technical restrictions; YouTube not named | 24 h, ≤ 500 MB, never for crypto |
| **Oxylabs** | Yes ("your IPs aren't shared with anyone else") | $3.30; Starter plan $15 credit; pages conflict on a 1-IP vs 5-IP minimum | Streaming is a restricted category; "contact support before purchasing" | Self-service purchases non-refundable |
| **Decodo** | Yes ("100% dedicated IPs") | 3 IPs minimum, $9.99 | FAQ: streaming targets "can't be accessed" on ISP proxies | 14 days, < 20% or 1 GB used |
| **Rayobyte** | Yes, during the lease | $5.00, 5 IPs minimum | AUP makes YouTube's terms binding | 2 days |
| **Bright Data** | Yes (Dedicated unlimited zones) | $3.50, 10 IPs minimum | Blocks youtube.com | Non-refundable |
| **NetNut** | Unclear | Not purchasable | Domains seized | — |
| **SOAX** | No static product | Per GB only | — | — |

**What no vendor guarantees, in writing:**
- that the IP was never assigned to an earlier customer;
- that it is a real household line. IPRoyal, Oxylabs and Decodo all describe their ISP IPs as hosted
  in a data centre and only registered to an ISP;
- that YouTube accepts it;
- a free replacement after day one;
- an uptime SLA with credits. Only Bright Data and Rayobyte have one, and neither fits.

**Recommendation:**
- **Primary:** IPRoyal Dedicated ISP, Germany, 1 IP. Test for 24 h, then extend to 30 days.
- **Backup:** Oxylabs Dedicated ISP, Germany.
- **Before paying:** written support answers on prior assignment, the ASN, and YouTube under the AUP
  (`OWNER_TASKS` د-٣١); `ADR-097` asks two more: the exact single-IP price, and whether the 24-hour
  order extends to 30 days with the same IP.

**Acceptance protocol, from the engine server, under 400 MB:**

> **2026-11-06:** the engine server runs Windows now; the owner installed it over the Linux image it
> was bought with (ISSUES `INF-13`). The commands behind these checks come from the research run and
> are not in this file; they assume Linux (`iptables` counters as the traffic meter, `dig -x`,
> `whois -h bgp.tools`, yt-dlp's Linux build) and need Windows equivalents before the test runs there
> (`ADR-097` as amended 2026-11-06, `PRD-18`).
>
> **2026-11-10:** done as a tool. The steps are in "Acceptance on Windows" below.

- **ASN:**
  - the exit's origin ASN is a consumer ISP's in RIPEstat network-info, bgp.tools whois and IPinfo
    Lite;
  - it is not in bgp.tools' `vpsh` tag;
  - the RIPEstat whois holder matches;
  - the route is older than 90 days.
- **Reputation:**
  - not in Spamhaus SBL, CSS, XBL or DROP (a PBL listing is expected);
  - AbuseIPDB score 0 with no report in 365 days;
  - IPQS fraud_score under 75 with connection_type Residential;
  - Scamalytics low;
  - GreyNoise 404.
- **YouTube:**
  - metadata for 30 of our own videos, the heatmap, and short 360p downloads;
  - no cookies and no PO token, with the yt-dlp nightly build plus deno;
  - one fixed exit;
  - any TLS error is a failure.
- **Control:** our own Contabo address (AS51167, prefix first announced 2026-05-31, in `vpsh`) shows
  what a failure looks like.

## Acceptance on Windows (2026-11-10)

The protocol is now a tool: `scripts/egress/egress.mjs`, Node 22 or later, with no dependencies. It
runs on the engine server from PowerShell; Node is there for n8n. Its rules, parsers, meter and
decision are tested in CI (`npm run egress:test`, 64 tests, none on the network).

> **The same evening** the owner reinstalled the server as Ubuntu 24.04, and the tool ran there
> unchanged. "The run on the Linux server" below has what ran and what it measured; the PowerShell
> steps in this section stay as the Windows form of the same test.

**Measured on 2026-11-10** against our own address, <the server's address, in Contabo's panel>. The tool gives the shape of a
failure, so a bought address must look the opposite:

| Check | Control result |
|---|---|
| A2 | FAIL: ipinfo AS type Hosting, Scamalytics datacenter (the remedy is a refund) |
| A4 | AMBER: routed 163 days |
| A5 | FAIL: `<contabo-server>` |
| A6 | AMBER: ipinfo says FR |
| R6 | FAIL: Hosting detected |
| A1, A3, R4 (score 16), R5 (404) | PASS |

The decision: REFUND.

### Who reads what

| Check | Source | Needs |
|---|---|---|
| A1 origin ASN | RIPEstat network-info, bgp.tools whois on TCP 43, ipinfo | nothing |
| A2 access ISP | votes: ipinfo AS type, Scamalytics datacenter flag, AbuseIPDB usageType, IPQS connection_type. Supporting: bgp.tools `vpsh`/`dsl`, PeeringDB | three votes need the two keys |
| A3, A4, A5 | RIPEstat whois, routing-history, reverse-dns; the OS resolver | nothing |
| A6 geolocation | ipinfo, Scamalytics, AbuseIPDB, IPQS | nothing |
| R1 Spamhaus | `check.spamhaus.org` | **the owner, in a browser** (its pages refuse scripts with a bot check) |
| R2 AbuseIPDB | its API | `ABUSEIPDB_KEY` (a free account) |
| R3 IPQS | its API (the key goes in the URL path, never logged) | `IPQS_KEY` (a free account) |
| R4 Scamalytics, R6 ipinfo, E1 | their public pages | nothing |
| R5 GreyNoise | community API | nothing (10 lookups a day) |

AbuseIPDB's and Spamhaus's pages answer with a bot check, which the agent may not pass. Scamalytics'
and ipinfo's pages are read by the tool itself.

### How each Linux step became a Windows one

| Linux (research) | Windows (tool) |
|---|---|
| `iptables` counters | `relay`: a local TCP relay between yt-dlp and the proxy. It counts every byte both ways and drops everything at 400 MB. A restart continues the count. The vendor's counter is compared with it at the end. |
| `whois -h bgp.tools` | TCP 43 from Node |
| `dig -x` | RIPEstat reverse-dns plus Node's resolver |
| `curl -x` exit samples | `sample`: HTTPS through HTTP CONNECT, in Node. A certificate error is a TLS failure, never bypassed. |
| `jq` + `grep -oE` on `-j` | yt-dlp's `--print` lines (availability, heights, URLs, heatmap). The signed URLs are reduced to their `ip=` values in memory and never stored. |
| `/usr/bin/time` | measured by the tool |
| `sed` redaction | `redact()`: a proxy credential and any googlevideo URL leave every stored line |
| a bash array | argument arrays: yt-dlp is spawned without a shell |

**bgp.tools refuses clients that fetch too often.** It refused this machine after a few runs on
2026-11-10. So its two tag lists are downloaded once per run folder and day. An answer that is not a
real list reads as "unknown", which keeps A2 AMBER, and never as "not listed".

### Before the purchase (`OWNER_TASKS` د-٣١)

- Support's written answers: price, prior assignment, ISP and ASN, YouTube under the AUP, extending
  24 h to 30 days with the same IP, and the refund question added 2026-11-06.
- **The owner:** two free accounts, AbuseIPDB and IPQS, with the keys typed on the server himself over
  RDP (never in chat):

```powershell
[Environment]::SetEnvironmentVariable('ABUSEIPDB_KEY', 'the-key', 'User')
```

```powershell
[Environment]::SetEnvironmentVariable('IPQS_KEY', 'the-key', 'User')
```

- **The agent, on the server:** yt-dlp's nightly build, deno and ffmpeg in `C:\uwu\bin`, and the tool
  copied to `C:\uwu\egress-tool\`. The tasks below name all three by path (`--ytdlp`, `--deno`,
  `--ffmpeg`), because a scheduled task may not see a PATH changed after the Task Scheduler started.
  The PATH line is for interactive shells only:

```powershell
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
New-Item -ItemType Directory -Force C:\uwu\bin | Out-Null
Invoke-WebRequest -UseBasicParsing https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp.exe -OutFile C:\uwu\bin\yt-dlp.exe
Invoke-WebRequest -UseBasicParsing https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip -OutFile $env:TEMP\deno.zip
Expand-Archive -Force $env:TEMP\deno.zip C:\uwu\bin
[Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';C:\uwu\bin', 'Machine')
```

  ffmpeg is the essentials build from gyan.dev, with `ffmpeg.exe` copied into `C:\uwu\bin`. Then
  check with `yt-dlp --version` and `deno --version` in a new shell.

### The test day (IPRoyal: 24 hours, at most 500 MB, decide by T+18 h)

Every file of one test goes into one run folder outside the repo, because it holds the purchased
address. The background steps run as scheduled tasks under SYSTEM, so they survive the SSH session.

```powershell
$Tool = 'C:\uwu\egress-tool\egress.mjs'
$Node = (Get-Command node).Source
$Run = "C:\uwu\egress\$(Get-Date -Format yyyyMMdd-HHmm)"
& $Node $Tool init --dir $Run --ip <purchased IP> --country DE --asn <the ASN support named> --vendor IPRoyal --order <order id>
```

1. **T0, the lookups (no proxy traffic).** Run `& $Node $Tool lookup --dir $Run`. The owner reads
   Spamhaus by hand. Record his reading and the support answers:
   `& $Node $Tool manual --dir $Run --spamhaus clean --dedicated yes --aup yes`.
   `--aup` takes `yes` or `no` for the vendor's written answer, or `waived` when the owner decides not
   to wait for one (he did for the first address, 2026-11-11, ADR-097): a waiver is kept in the verdict
   as a note, and a written no is still a refund.
2. **The meter**, for the whole window. The proxy is set to allow-list `<the server's address, in Contabo's panel>`, so its URL
   carries no password:

```powershell
$a = New-ScheduledTaskAction -Execute $Node -Argument "`"$Tool`" relay --dir `"$Run`" --upstream <proxy host>:<port> --listen 18080 --budget-mb 400"
Register-ScheduledTask -TaskName uwu-egress-meter -Action $a -Trigger (New-ScheduledTaskTrigger -Once -At (Get-Date).AddSeconds(10)) -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 30)) -User SYSTEM -RunLevel Highest
```

3. **The background sampler**, every 5 minutes for 24 hours:

```powershell
$a = New-ScheduledTaskAction -Execute $Node -Argument "`"$Tool`" sample --dir `"$Run`""
Register-ScheduledTask -TaskName uwu-egress-sampler -Action $a -Trigger (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Hours 24)) -User SYSTEM
```

4. **Step 1, the exit identity.** Run `& $Node $Tool sample --dir $Run --count 20 --every 30`, then
   `--ipv6` once. "IPv6 egress: YES" means the `ip=` values of step 3 decide which address YouTube saw.
5. **The videos:** `& $Node $Tool pick --dir $Run --channel <our channel URL>`. This goes straight from
   the server; if YouTube refuses, add `--via proxy`, and the listing is metered.
6. **The negative control:**
   `& $Node $Tool control --dir $Run --ytdlp C:\uwu\bin\yt-dlp.exe --deno C:\uwu\bin\deno.exe`.
   A bot check is the expected answer.
7. **Round 1, now (T+1 to 4 h), and round 2 at T+13 h**, both as tasks:

```powershell
foreach ($r in @(@{ N = 1; At = (Get-Date).AddMinutes(2) }, @{ N = 2; At = (Get-Date).AddHours(13) })) {
  $a = New-ScheduledTaskAction -Execute $Node -Argument "`"$Tool`" round --dir `"$Run`" --n $($r.N) --ytdlp C:\uwu\bin\yt-dlp.exe --deno C:\uwu\bin\deno.exe --ffmpeg C:\uwu\bin\ffmpeg.exe"
  Register-ScheduledTask -TaskName "uwu-egress-round$($r.N)" -Action $a -Trigger (New-ScheduledTaskTrigger -Once -At $r.At) -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 4)) -User SYSTEM
}
```

8. **The end (T+16 to 18 h):** `& $Node $Tool lookup --dir $Run --phase end`. Read the vendor's
   counter in its dashboard and record it with `manual --dir $Run --vendor-mb <n>`. Then run
   `& $Node $Tool verdict --dir $Run`.
9. **Act on the decision before the window closes:**
   - KEEP or KEEP_WITH_NOTES: extend to 30 days.
   - REPLACE: ask for the one replacement, then start a new run folder with `init … --attempt 2`.
   - REFUND: ask for the refund.
   - HOLD: read what it holds on. A missing key, reading or round can still be fixed.
10. **Clean up:** `Get-ScheduledTask uwu-egress-* | Unregister-ScheduledTask -Confirm:$false`. Delete
    the folder's `dl\`.

**The positive control** is optional. It is run only when a round fails, to tell the address from the
tooling. It is the `control` command on a home-line machine with yt-dlp and deno, using the same
`ids.json`, recorded with `manual --dir $Run --home-control pass|fail`. The owner's PC has yt-dlp but
no deno (2026-11-10).

**What the decision weighs.** It applies the research's VERDICT, worst outcome first:
- **REFUND:** a vendor-level defect: a hosting ASN, an exit that is not the address or that moves, a
  sampler under 99%, recurring proxy errors, no written "dedicated", the AUP. Also any defect on the
  replacement.
- **REPLACE:** an IP-level defect: a listing, an abuse report, a reassigned or fresh block, a failed
  YouTube round while the home line is not known to fail.
- **HOLD:** something missing, or AMBER in A1 to A3.
- **KEEP_WITH_NOTES:** only AMBER elsewhere.
- **KEEP.**

## The run on the Linux server (2026-11-10, evening)

The engine server changed under the plan: the owner reinstalled it as Ubuntu 24.04 that afternoon
(ISSUES `INF-13`). The tool is plain Node, so only the wrapping changed.

| Windows form above | What ran on Ubuntu |
|---|---|
| tools in `C:\uwu\bin` | `/opt/uwu/bin`: yt-dlp nightly 2026.11.04.232659 and deno 2.9.8. Node 22.23.4 in `/opt/uwu/node`, ffmpeg 6.1.1 from apt. Each download was checked against its publisher's SHA-256 file before it was installed. |
| scheduled tasks under SYSTEM | transient systemd units: `egress-relay` (the meter), `egress-sampler` (288 samples, 5 minutes apart), `egress-round1`, and a timer `egress-finish` that runs round 2, the end lookups and the verdict at 05:30 UTC on 2026-11-11 |
| keys in the user's environment | `/opt/uwu/egress.env` (mode 600), written by a prompt the owner runs himself (`/opt/uwu/set-key.sh NAME`; the value is never echoed) |
| a run folder under `C:\uwu\egress\` | `/opt/uwu/runs/iproyal-de-1` (mode 700) |

**The order.** IPRoyal, dedicated ISP, Germany, 1 IP, 24 hours, with the vendor's "Premium, IP
Quality Score" option. The owner paid on 2026-11-10; the exact time was not recorded. Access is by
allow-listing the server's address. The allow-list took about 90 seconds to apply, and before that
the proxy answered 407.

**T0 lookups.** The purchased address is not written in this repository.

| Check | Result |
|---|---|
| A1 origin ASN | PASS: AS8881 (1&1 Versatel) in RIPEstat, bgp.tools and ipinfo |
| A2 access ISP | AMBER: 2 of 3 votes (ipinfo's AS type "ISP", AbuseIPDB's usage type "Fixed Line ISP"), supported by PeeringDB (Cable/DSL/ISP). The owner accepted it (`manual --accept A2`). |
| A3 block holder | PASS: 1&1 Versatel holds the block |
| A4 route age | PASS: routed for 511 days without a break |
| A5 reverse DNS | AMBER: no PTR record |
| A6 geolocation | PASS: DE in ipinfo, Scamalytics and AbuseIPDB |
| R1 Spamhaus | PASS: "has no issues" (the owner's reading) |
| R2 AbuseIPDB | PASS: score 0, no report in 365 days |
| R3 IPQS | PASS by hand: its free lookup page says low risk, with no VPN, proxy or Tor flag (the owner's reading; that page shows no score and no connection type) |
| R4 Scamalytics | PASS: score 0 |
| R5 GreyNoise | PASS: not observed |
| R6 ipinfo privacy, E1 | PASS |

**YouTube.**
- **The negative control,** straight from the server: 3 of 3 probes answered with the bot check. The
  server's own address is refused, as the AWS address was on 2026-10-25.
- **Round 1** (17:52 to 18:24 UTC), through the purchased address:
  - 10 of 10 probes passed, each media URL bound to the purchased address, with heights up to 2160;
  - three downloads at 360p, about 45 s each;
  - one long audio throttled to 20 KB/s: 33 MB in 26 minutes, never cut;
  - one download at 1080p: 152 MB in 67 s, about 2.3 MB/s;
  - the exit was the purchased address in every sample taken around the downloads;
  - the meter read 218 MB at the end of the round, of a 400 MiB budget.
- The proxy gives no IPv6 egress.

**The decision so far is HOLD,** for what has not happened yet: the vendor's written answer on
YouTube under its AUP, the end lookups, round 2, and 50 background samples. Support told the owner
that the address is dedicated to him (his report in chat, recorded with `manual --dedicated yes`).

**What the run taught the tool,** each with a test (64 tests now):
- `manual --ipqs-page low|risky`. IPQS closed the owner's new free account as a duplicate and gave
  it no credits. Its free lookup page still shows the risk band and the VPN, proxy and Tor flags, so
  R3 can be read by hand. The API's answer wins when a key exists.
- `manual --accept A2`. An AMBER that the owner looked at and accepted becomes a note instead of a
  hold. A FAIL can never be accepted this way.
- Scamalytics printed "Unknown" beside "Datacenter" for this address. The parser reads only Yes or
  No, so it gave no vote, as designed.
- bgp.tools answered the server's request for its tag lists with an HTML page and status 200.
  `isTagList` refused it, and A2 stayed AMBER.

**Vendors re-read on 2026-11-10,** on their own pages, because the owner asked to compare again
before buying:

| Vendor | Smallest order | Price | Trial or refund |
|---|---|---|---|
| IPRoyal | 1 IP | $2.70 for 30 days, $1.80 for 24 hours | as in "Vendors checked" |
| Decodo | 3 IPs | $9.99 a month | 14-day money back |
| Oxylabs | **5 IPs** (its FAQ), at $3.30 an IP | about $16.50 a month | self-service purchases are non-refundable; a $5 welcome credit |
| Rayobyte | 5 IPs | $5 an IP a month | static IPs are outside the self-serve trial, and sales may arrange a test; a support article describes a 2-day refund on one 5-proxy package |
| Webshare | 20 proxies | $6 a month | 2 days, under 1 GB; its own FAQ says a "private" static proxy may be shared with a few users |

So Oxylabs is a weaker backup than ADR-097 assumed: five addresses, and no refund. Decodo or
Rayobyte would need a written answer on YouTube first. The owner wrote to Rayobyte's sales on
2026-11-10 asking for a test of one dedicated German address; no answer is recorded. Rayobyte's
Scraping API ($0.0018 a request, self-serve) returns pages, not media, and its Web Unblocker bills
$2.50 to $6 per GB, so neither replaces a fixed address for downloads.

Sources: [IPRoyal](https://iproyal.com/isp-proxies/),
[Oxylabs](https://oxylabs.io/products/dedicated-isp-proxies),
[Decodo](https://decodo.com/proxies/isp-proxies/pricing),
[Rayobyte ISP](https://rayobyte.com/products/isp-proxies/),
[Rayobyte pricing](https://www.rayobyte.com/pricing/),
[Rayobyte refunds](https://portal.rayobyte.com/en/support/solutions/articles/64000256601-proxy-cancellation-refunds),
[Webshare](https://www.webshare.io/static-residential-proxy).

## 2026-12-15: the bought address refused for a night (ISSUES `INF-39`, ADR-165)

The address had carried clips runs since 2026-11-13; the last two that passed are runs 1105 (2026-12-13) and 1113
(2026-12-14), whose clips are still on the server. On 2026-12-15 the owner's run failed in 5.4 s at 03:27 (server
time, CET) and the service worded it `video-unavailable`. What yt-dlp had been told was "Sign in to confirm you're
not a bot".

**Measured from the server, one page request each** (the service's own container, through the address):

| When | yt-dlp | Player clients | Answer |
|---|---|---|---|
| 03:27 | 2026.10.26 | default | refused (the owner's run) |
| 03:55 | 2026.10.26 | default | read, in 15.9 s |
| 04:08:42 | 2026.10.26 | default | refused |
| 04:09:20 | 2026.12.12, ejs 0.9.0 | default | refused |
| 04:58:07 onwards | 2026.10.26 | default, four tries 45, 90 and 135 s apart | refused, all four |
| 05:04:12 | 2026.12.12 | default (`tv_samsung`, `visionos`), verbose | both `LOGIN_REQUIRED` |
| 05:04:40 | 2026.12.12 | `android_vr`, `web_embedded`, `mweb`, `web_safari`, `tv`, `ios`, `android`, `web`, `tv_simply` | `LOGIN_REQUIRED` from eight, `UNPLAYABLE` from `tv_simply` |
| 05:04:58 | 2026.12.12 | default, a second video (read and cut on 2026-12-05) | both `LOGIN_REQUIRED` |
| 05:06:49 onwards | 2026.10.26 | default, four tries | refused, all four |

So the refusal is of the address: not the video, not a player client, not the yt-dlp version, not the workflow.
The three verbose requests were 28 and 18 seconds apart and 87 seconds after the run before them, so nothing here
says whether a long quiet lifts it (`ME-227`). yt-dlp's verbose output on the server reads "PO Token Providers:
none".

**What yt-dlp's own pages say** (read 2026-12-15):

- The Extractors page, on YouTube: when the default clients fail, it suggests the `mweb` client together with a PO
  Token, and gives the rate a guest session is held to, about 300 videos an hour
  ([Extractors](https://github.com/yt-dlp/yt-dlp/wiki/Extractors)).
- The PO Token Guide names one provider plugin, `bgutil-ytdlp-pot-provider`, "Maintained by a yt-dlp maintainer",
  and says of such plugins that they are not affiliated with yt-dlp
  ([PO Token Guide](https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide)). The clip era ran that provider on the
  old VPS, beside a signed-in browser; the signed-in browser is not coming back (the owner's rule).
- The FAQ calls HTTP 429 a soft block of the address, lifted by cookies or by another address. It has no entry for
  the sign-in check by name ([FAQ](https://github.com/yt-dlp/yt-dlp/wiki/FAQ)).
- The changelog since the version the service pins: 2026.11.23 "Temporarily remove `web` from default clients";
  2026.12.06 "Adjust default player clients", "Update ejs to 0.9.0"; 2026.12.12 "Fix webpage client extraction",
  "Fix `tv_simply` client extraction" ([Changelog](https://github.com/yt-dlp/yt-dlp/blob/master/Changelog.md)).
  The newer version was measured above and did not pass the check.

**What was built, and what it does not do.** The refusal has its own word and its own sentence in the dashboard,
and the workflow asks again after a growing wait (ADR-165). That carries a run over a refusal of minutes. It does
nothing for an address refused for hours.

**The choices left, each the owner's:** wait and measure how long a refusal lasts (free); a second address or a
small pool (paid, and no vendor's page promises YouTube); the PO Token provider (it stands in for a browser's
attestation, so it is weighed against Google's review of the app before anything else); a source that is a file the
customer uploads, for a customer's own videos (a new build, and the only one that needs nothing of YouTube).
