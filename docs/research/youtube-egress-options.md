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

## Recommendation (for the owner's decision)

1. **Now:** keep ADR-096 (the home line), which is free and proven. Add **one** paid
   pay-as-you-go residential account as an automatic fallback, with a fresh sticky session per
   attempt and a few dollars of credit. It runs only when the home line is down, so the plan's
   gap ("the home device must be on at run time") closes for about $1–10 a month. **Never the
   datacenter address.**
2. **A 20-video pilot from the Contabo server, before buying more:**
   - the home line;
   - one ISP static IP ($1–5);
   - the residential fallback.

   Keep what succeeds, and price it per successful clip. If an ISP IP passes, it can become the
   primary egress, with no home device needed.
3. **For customers:** build the official path (retention report plus the customer's file) as
   the default for their own channels. Keep the egress for the cases with no file.
4. **Phones at home:** not now. Revisit only if the volume passes what the home line and one or
   two ISP IPs can carry.
