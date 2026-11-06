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
