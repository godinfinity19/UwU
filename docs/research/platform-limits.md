# Each platform's limits, and when it may be asked again (2026-12-10)

Read by me on each platform's own page on 2026-12-10, fetched with a script or opened in the built-in browser; no
research agent read these. Quotes are kept to a few words; the rest is said in my words. The code that holds this is
`app/src/lib/publishing/policy.ts` (the record, ADR-158): every platform's error reader builds its refusal for a limit
with `limited()`, which reads the time the answer names and falls back to the window the page states.

## The rule this follows

The amendment to ADR-139: a refusal that will not change is told at once, and a passing one is tried again later. A
limit is the passing kind: it frees on its own. So a publication the control plane holds for later waits once for the
time the platform named, and a person's own send is told at once (`pub.err.limit`): nobody watches a held send, while a
person can choose another moment.

## Google (YouTube)

- `https://developers.google.com/youtube/data/determine_quota_cost` (the canonical address of `/youtube/v3/…`): daily
  quotas reset at midnight Pacific Time, and `search.list` and `videos.insert` have quota buckets of their own.
- Read: `Retry-After` when present. `quotaExceeded` and `dailyLimitExceeded` free at the next midnight in
  `America/Los_Angeles`, computed with `Intl` (`nextPacificMidnight`, which counts the clocks' change in March and
  November). `rateLimitExceeded` names no window on these pages, so it carries a time only when `Retry-After` does.
- Already known (ADR-153): the uploads' own bucket holds 100 a day for the whole project.

## Meta (Facebook and Instagram, one API)

- `https://developers.facebook.com/docs/graph-api/overview/rate-limiting/`: calls are counted over a rolling hour.
  A Page token's calls and Instagram's fall under the business use case (BUC) limits, whose header
  `X-Business-Use-Case-Usage` is JSON keyed by business id, up to 32 objects, each with
  `estimated_time_to_regain_access` in minutes. The platform limits' codes: 4 (the app), 17 (the user), 32 (Page
  calls with a user token), 613 (a custom limit). The BUC table's codes include **80001** (Page calls made with a Page
  or system user token) and **80002** (Instagram).
- `https://developers.facebook.com/documentation/instagram-platform/content-publishing`: an account may publish 100
  posts through the API in a 24-hour moving period. The same page says 50 where it speaks of carousels: the two
  numbers disagree, and nothing here counts posts ahead of a send, so the record keeps 100 with the note.
- `https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/error-codes`: the posting
  cap's refusal is HTTP 400, code 9, subcode 2207042.
- Read: `Retry-After`, then the BUC header's longest wait above zero, then the code's window (an hour; a day for 9).
- **Found while writing this note:** 80001 and 80002, the BUC codes our tokens get, were not among the codes the Graph
  reader took as limits, so a throttled Page or Instagram account was told as a plain refusal (`BUG-51`). The record
  now lists them, and the reader takes its limit codes from the record, so a code and its window live in one place.

## TikTok

- `https://developers.tiktok.com/doc/tiktok-api-v2-rate-limit`: rates are counted over a sliding minute; the refusal
  is HTTP 429 with `rate_limit_exceeded`.
- `https://developers.tiktok.com/doc/content-posting-api-reference-direct-post`: six requests a minute for each user's
  token on the publishing init; `spam_risk_too_many_posts` (403) is the day's post cap reached for that user.
- Read: `Retry-After`, then a minute for the rate and a day for the cap.

## X

- `https://docs.x.com/x-api/fundamentals/rate-limits`: `x-rate-limit-reset` is in epoch seconds, there are
  `x-app-limit-24hour-*` and `x-user-limit-24hour-*` headers, and a 429 carries `retry-after` in seconds for the
  1-second, 15-minute and 24-hour limits alike, which the page says spares the client its clock's skew.
- Read: `retry-after` only. Reading the epoch reset would put our clock's skew back. A 402 (credits spent, `W-105`)
  names no time, so a held post waits ten minutes once and is then told.

## Vimeo

- `https://developer.vimeo.com/guidelines/rate-limiting` (opened in the built-in browser): `X-RateLimit-Reset` is the
  date the next 60-second period begins, `X-ActionLimit-Reset` the date an endpoint's own window ends. A 429 carries
  9000 (the global minute), 10050 (video uploads) or 10052 (the day's video uploads). Calls a minute by plan: Free 25,
  Starter 125, Standard 250, Advanced 750, Studio 1500, Enterprise 2500, doubled when fields are filtered.
- Read: `Retry-After`, then the reset header of the limit the code names, then a minute (9000) or a day (10052).
- A Vimeo video is made before its file is sent (`createVimeoVideo`, then tus). A limit on the file after the video
  exists is told at once: sent again, it would make a second video beside the placeholder (`afterMade`).

## Pinterest

- `https://developers.pinterest.com/docs/reference/rate-limits/` (opened in the built-in browser): Trial access allows
  1000 requests a day, Standard 100 a second for each user of each app; `org_write` is 300 a day on Trial (per app)
  and 100 a minute on Standard (per user per app). Its example shows `x-ratelimit-reset: 1` without saying the unit.
- Read: `Retry-After` only. A header whose unit is not stated is not read.

## Snapchat

- No limit is stated on the pages read for ADR-119. Read: `Retry-After` only.

## The held wait (`waitUntil`)

- The time the platform named, or ten minutes when it named none; never sooner than a minute from now.
- Spread by the publication's own id over five minutes, in whole seconds (FNV-1a), so the publications refused
  together do not all come back in the same second.
- Once: the row keeps `pub.err.limit` while it waits (`WAITED_FOR_LIMIT`), so a second refusal is told. A wait longer
  than 25 hours (a day, Google's reset at most, plus the spread) is told at once.
- No migration: the wait lives in the row's own `status`, `scheduled_for` and `error`, and the move back to
  `scheduled` is made only while the scheduler's claim still holds the row (`status = 'uploading'`).
- Its cover stays: `ended()` lets a cover go only when the publication ended, and the cover sweep keeps the covers of
  unended publications, `scheduled` among them.

## What this does not do yet

- No ledger counts a quota ahead of a send (ADR-140's rate limiting protection): the counts above are kept for it.
- None of these refusals has been seen live: every reader is built from the pages (`W-173`).
