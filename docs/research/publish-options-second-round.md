# The next publishing options, a faster publish window, and a Pin for later (read 2026-12-09)

Two research passes by one reader (Opus 5.5, medium effort, one at a time, the owner's order of 2026-12-09), then
the session's own reading of the pages a build leaned on. This note follows
[`publish-options-by-platform.md`](publish-options-by-platform.md) (2026-12-08), which lists the options and what each
waits on; the decisions taken from both are `ADR-155` and `ADR-156`.

**How to read the marks.** **V** the reader read it on the platform's own page. **S** a secondary source. **U** the
reader's own inference. **✔** the session then read that page itself in the built-in browser on 2026-12-09; a claim
without ✔ is the reader's word and is a claim, not a measurement (`ME-10`). A page that could not be opened says so.

## 1. YouTube: a video's words in other languages (built, `ADR-155`)

| Fact | Mark | Source |
|---|---|---|
| `localizations` is a part `videos.insert` writes, beside `snippet` and `status`: it goes in the upload request itself | V ✔ | developers.google.com/youtube/v3/docs/videos/insert |
| `snippet.defaultLanguage` "is required when setting `localizations` on insert"; each key is a BCP-47 code | V ✔ | developers.google.com/youtube/v3/docs/videos |
| Without it: 400 `defaultLanguageNotSet`; a bad value: 400 `invalidVideoMetadata` | V | developers.google.com/youtube/v3/docs/errors |
| `videos.update` costs 50 units; the insert draws on the uploads bucket | V | developers.google.com/youtube/v3/determine_quota_cost |
| `i18nLanguages.list` returns "application languages that the YouTube website supports", one unit | V ✔ | developers.google.com/youtube/v3/docs/i18nLanguages/list |
| That list is **not** said to be what `localizations` accepts | V ✔ | same page |
| A developer saw `nb` refused and `no` accepted | S | gist.github.com/alexdean/70af1b9e8687c7435ea7ee8a2cfa7b03 |
| No per-language limit and no cap on the number of languages is written | V | videos resource |
| A viewer is shown a language by YouTube's own signals, which may differ from their setting | V | support.google.com/youtube/answer/7296123 |
| `porjo/youtubeuploader` (901 stars, Apache-2.0) sends `localizations` in the insert's parts with one `language` field | V | its `files.go`, `run.go` |

What was built from it: the window's languages group, the language of the title asked for once a translation exists,
each language held to the title's and the description's limits with the video's hashtags counted in, twenty languages
at most (our bound: YouTube writes none), the list read from `i18nLanguages.list` with the categories. Open: the
list against what `localizations` takes, and a real upload (`W-166`).

## 2. A faster publish window (built for the opening, `ADR-155`)

| Fact | Mark | Source |
|---|---|---|
| "Next.js dispatches Server Actions one at a time per client"; parallel work belongs inside one action, or a Route Handler | V ✔ | nextjs.org/docs/app/guides/server-actions |
| A Worker invocation has at most six connections "simultaneously waiting for response headers"; a seventh "is queued until one of the existing connections receives its response headers" | V ✔ | developers.cloudflare.com/workers/platform/limits |
| Subrequests: 50 a request on Free, 10,000 on Paid | V ✔ | same page |
| No hard limit on the duration of an HTTP-triggered Worker while the client stays connected | V ✔ | same page |

What it meant in the tree before the change: the window started one action per account that needs a read (a TikTok
creator's settings, a Pinterest account's boards, a Vimeo plan's views, YouTube's categories), they looked parallel
and ran in a row, and each repeated the session and the account's reach. Now one request reads them side by side on
the server, three at a time (half of the six, the rest left for the database and the engine), ten accounts a request.
The time is counted, not measured: live milliseconds need production (`W-168`).

Sending is still one request per account (`ADR-122` #7). The reader's ideas for it, kept as proposals for the owner:
one streamed request that fans out on the server (fan-out/fan-in with a bulkhead), and a per-provider policy record
(lane width, retry class, daily caps) that would make `ADR-140`'s lanes and quota ledger real.

## 3. Pinterest: a Pin for later (built, `ADR-156`)

| Fact | Mark | Source |
|---|---|---|
| `PinCreate` (API description 5.32.0, line 53107) has `ai_disclosures, alt_text, board_id, board_section_id, description, dominant_color, is_removable, link, media_source, parent_pin_id, sponsor_id, title`: no time | V ✔ | raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml |
| `PinMediaSourceVideoID` (line 53359) has four cover fields: `cover_image_content_type`, `cover_image_data`, `cover_image_url`, `cover_image_key_frame_time` ("Keyframe timestamp for cover image (seconds). If entered time exceeds video duration, the last frame is used."); only `media_id` and `source_type` are required | V ✔ | same file |
| The guide: "To create video Pins, provide a video and a cover image" and "A valid image url must be provided to avoid a 400 Bad Request"; it never names the key frame | V | developers.pinterest.com/docs/content/update (the page gave the session's browser no text) |
| Whether a key frame alone satisfies the server's cover check | U | one live call would say |
| Nothing says how long a `media_id` stays usable; `MediaUploadStatus` is `registered, processing, succeeded, failed` | V | same file, line 50987 |
| A community thread: a `succeeded` media id later refused as "has not been uploaded" | S | community.pinterest.biz/t/…/25758 |
| `POST /pins` is rate category `org_write`, sandbox enabled, scopes `boards:read`, `boards:write`, `pins:write` | V ✔ | same file, lines 19627 to 19710 |
| `org_write`: Trial 300 requests a day per app; Standard 100 a minute per user per app. Limits "subject to change without notice" | V | developers.pinterest.com/docs/reference/rate-limits (no text in the session's browser) |
| Trial access: "Creating Pins: Yes (visible only to creator)", as Sandbox entities | V | developers.pinterest.com/docs/getting-started/access-tiers (no text in the session's browser) |
| `ai_disclosures.values` takes `AI_MODIFIED` and `SYNTHETIC_PERFORMER` | V ✔ | same file |

**Pinterest's developer guidelines** (policy.pinterest.com/en/developer-guidelines, ✔ read by the session):

- Acceptable: "Content marketing tools, like Pin schedulers".
- Not acceptable: "Taking actions on behalf of end users without their specific knowledge and consent. This includes
  but is not limited to actions like: modifying Pinner profiles; creating, saving and editing Pins…"
- Not acceptable: "Offering features that enable end users to automatically initiate actions without specifically
  considering each action. For example, if your app allows end users to schedule Pin publishing, the end user must
  choose each Pin to be published."
- The basics: "Except for campaign analytics information … you may not store any information accessed through any
  Pinterest Materials including the API. Instead, call the API each time you need to access information."

What was built from it: a Pin for later waits with the control plane and the whole send (register, upload, wait,
create) runs at its time, nothing registered with Pinterest ahead; its cover waits under the publication and goes
as `cover_image_data`, the path a Pin for now already takes. A clip an automation's timeline sends alone is refused
for Pinterest before anything is claimed. `legal-text-publishing-platforms.md` had recorded "each Pin chosen by the
user" on 2026-11-18, and the clips automation was still built to send Pins alone (`BUG-49`, `ME-208`).

**How two open-source schedulers hold a post** (principles only: Postiz is AGPL-3.0, nothing of it may be copied):

- `gitroomhq/postiz-app` (about 43,400 stars): media waits in its own storage and nothing goes to Pinterest ahead;
  the publish step has one attempt; an attempt whose outcome is unknown is marked "unconfirmed" and never retried;
  a post not in its queue state is refused. **S** (the reader read the code, did not run it).
- `inovector/mixpost` (about 4,000 stars, MIT, no Pinterest provider in this edition): media is resolved from its own
  disk at send time; a cron every minute picks what is due; it checks a processing state and then sets it, which is
  not an atomic claim. **S**.

Both agree with what the tree already does: the clip and the cover stay with us until the send, a write is never
tried twice, and a due row is claimed by one delivery (`claimDue`).

**Three unknowns one live call each would settle:** whether `POST /v5/pins` takes `cover_image_key_frame_time` with
no picture; how long a `succeeded` media id may wait for its Pin; the body and headers of a 429 on `org_write`.

## 4. Read and not built: Facebook, Instagram, Vimeo

Everything in this section is the reader's word (V on Meta's or Vimeo's pages, none re-read by the session).

- **A place on a Reel.** Facebook: `place` on the Reel's finish call is "ID of the page you want to tag as the
  location. The page you specify must have a valid location associated with it." Instagram: `location_id` on a REELS
  container; a Page without location data fails with `INSTAGRAM_PLATFORM_API__INVALID_LOCATION_ID`. Pages Search
  needs a user token or Page Public Metadata Access. A Page reading its own `location` with its own token, and
  tagging itself, is **U**: one live read first.
- **Collaborators.** `POST /{video-id}/collaborators?target_id=<Page id>` with the inviting Page's token, before or
  after publication; `GET` on the same edge gives `invite_status` (`Accepted`, `Declined`, `Pending`); "10
  collaborator invitation per Page per 24 hours"; collaborators are Pages. No endpoint accepts for the other Page.
- **Copyright.** Facebook: `GET /{video-id}?fields=copyright_check_information` after the upload (`in_progress` or
  `complete`, `matches_found`, each match's policy `TRACK` or `BLOCK` and its seconds), "may take a couple of
  minutes". Instagram: `copyright_check_status` on an unpublished container. What a BLOCK does to the finish call is
  **U**.
- **Vimeo.** A cover: `POST /videos/{id}/pictures`, `PUT` the bytes to the returned `link`, `PATCH` `{active: true}`;
  or `POST {time, active}` for a frame at a second, no upload. A text track: `POST /videos/{id}/texttracks`, then
  `PUT` the file. Our sign-in already asks `public private upload edit`. The source is `vimeo/openapi`, last pushed
  2023-12-13: possibly stale, and `developer.vimeo.com` gave the reader no text.
