# Full automation of Long to Shorts: what the owners' pages say

> Read on 2026-11-25 for ADR-137, from each owner's own page, fetched as text. A search summary was not used
> for any line here (ISSUES `ME-186`). Prices and model names change: read the page again before relying on a number.

## 1. Gemini API (Google)

Sources: `ai.google.dev/gemini-api/docs/{models,pricing,structured-output,video-understanding,image-generation}.md.txt`,
`aistudio.google.com/docs/{interactions-overview,api-errors,text-generation,choosing-a-model,terms}.md`,
`aistudio.google.com/api-reference/interactions-api/create-interaction.md`, index `aistudio.google.com/llms.txt`.

- **The API to build on is the Interactions API**, generally available since June 2026:
  `POST https://generativelanguage.googleapis.com/v1beta/interactions`, header `x-goog-api-key`, optional
  `Api-Revision: 2026-05-20`. `generateContent` is called legacy by its own index. The models and names in the
  project's older notes (`gemini-2.5-flash`, `gemini-flash-latest` as used in July) are deprecated or rerouted.
- **A request**: `{ model, input, system_instruction, generation_config: { thinking_level, max_output_tokens },
  response_format, store }`. `input` is a string or a list of parts: `{ type: "text", text }`,
  `{ type: "video", uri | data, mime_type, resolution, processing }`, `{ type: "image", mime_type, data }`.
- **An answer**: `{ id, model, status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text }] }],
  usage: { total_input_tokens, total_output_tokens, total_thought_tokens, total_tokens } }`.
- **Structured output**: `response_format: { type: "text", mime_type: "application/json", schema }`. The schema is a
  subset of JSON Schema. `enum`, `required`, `minItems` and `maxItems` are enforced; **`minLength` and `maxLength`
  are stripped and ignored**, so every length is checked in our own code.
- **Sampling**: Gemini 4 and 3.6+ ignore `temperature`, `top_p` and `top_k`; none is sent.
- **Storage**: an interaction is stored by default (`store: true`), 55 days on the paid tier and 1 day on the free
  tier. **We send `store: false`.**
- **Errors**: `{ error: { code, message } }`. Codes used here: `authentication` (401), `payment_required` (402),
  `permission_denied` (403), `model_not_found` (404), `rate_limit_exceeded`, `quota_exceeded`, `too_many_requests`
  (429), `api_error` (500), `service_unavailable` (503), `deadline_exceeded` (504), `invalid_request` (400). Output
  blocked by policy answers with `safety`, `prohibited_content`, `blocklist`, `spii`, `recitation`, `content_blocked`.
- **Models and prices** (per million tokens, standard tier):

  | Model | Free tier | Input | Output | Note |
  |---|---|---|---|---|
  | `gemini-4-hydrogen` | yes | $1.50 | $7.50 | "cuts fabricated claims by more than 5x compared to Gemini 3.8 Flash by flagging missing context instead of guessing" |
  | `gemini-3.5-flash-lite` | yes | $0.30 | $2.50 | fastest and lowest cost; 64K output |
  | `gemini-3.1-flash-lite` | yes | $0.25 ($0.50 audio) | $1.50 | |
  | `gemini-decision-1` | yes | $0.10 | none | yes/no, choice and score questions with zero output tokens (Decisions API) |
  | `gemini-nano-banana-2.1` | no | $1.50 | $30 for images | $0.0336 a 1K image, $0.0504 a 2K image, $0.113 a 4K image; Batch halves |

- **Video input**: a public YouTube address can be passed as a video part's `uri` (preview, no charge today, "pricing
  and rate limits are likely to change"; free tier: 8 hours of YouTube video a day; **public videos only**, never
  private or unlisted). Inline video is for a request under 20 MB; the Files API takes 2 GB on the free tier and
  20 GB paid. About **100 tokens a second** of video at the default resolution (frames at 1 a second plus 32 tokens a
  second of sound), about 300 at high. A part can be kept to a stretch (`processing.start_offset`, `end_offset`) and
  to layers (`frames`, `audio`, `transcript`).
- **Image output**: `response_format: { type: "image", mime_type, aspect_ratio, image_size }`; up to 14 reference
  images, 4 to 5 of them a person to keep consistent. Every generated image carries an invisible SynthID watermark.
- **Terms**: on the free tier Google uses what is sent and what comes back to improve its products, and human
  reviewers may read it; on the paid tier it does not. Only paid services may be used for users in the EEA,
  Switzerland or the UK. "You may not use the Services to develop models that compete with the Services": what Gemini
  writes is never training text for our own model (ADR-104, `REMASTER-PLAN/MODEL-PROGRAM.ar.md` §3).
- **Terms, read again for the privacy line (2026-11-26, ADR-138)**: the page lives at `aistudio.google.com/docs/terms`
  (`ai.google.dev/gemini-api/terms` answers 301 to it; both checked 2026-11-26), effective 2026-03-23. Unpaid quota:
  what is submitted and what is generated are used to improve and develop Google's products and machine learning
  technologies, human reviewers may read them, and Google asks that nothing sensitive, confidential or personal be
  submitted. Paid quota: prompts (files such as videos included) and responses are not used to improve its products,
  and are logged for a limited period only to detect abuse. In the EEA, Switzerland and the UK the paid data-use
  terms cover unpaid quota too, and an API client made available to users there may use paid services only (ISSUES
  `W-140`). The Files page: an uploaded file is deleted by Google after 48 hours.

## 1b. What the platforms themselves ask of a title, a description and hashtags

Sources: YouTube Help `support.google.com/youtube/answer/12340300` (titles), `…/12948449` (descriptions),
`…/6390658` (hashtags); TikTok Creator Academy `tiktok.com/creator-academy/article/Getting-discovered-with-Search`;
Instagram `creators.instagram.com/blog/instagram-recommendations-eligibility-tips-creators`.

- **YouTube, a title**: "Be accurate. Make sure your title accurately represents the video. If not, viewers may stop
  watching, which can impact discoverability." "Be succinct. Viewers may only see part of your title. So aim to keep
  it short and put the most important words near the beginning." A title is searchable (says what to expect) or
  intriguing (sparks curiosity).
- **YouTube, a description**: the first lines are what a viewer sees before "more"; each video has a description of
  its own; one or two main words of the video appear in both the title and the description.
- **YouTube, hashtags**: up to three of a description's hashtags show by the title; past 60 hashtags every one is
  ignored; a hashtag that is unrelated, vulgar, hateful or harassing can take the video down or age-restrict it; and
  "adding ordinary descriptive tags or repetitive sentences in the description is (still) prohibited".
- **TikTok**: "adding unrelated text to your video in this way can get your video flagged for spam"; "only adding
  text that's relevant to your video, rather than stuffing keywords"; "Overloading your caption with loosely related
  keywords or hashtags can actually work against you."
- **Instagram**: search matches text, and keywords and hashtags belong in the caption, not in a comment. Instagram
  names no best number of hashtags: the few the editor aims for are the product's own choice.

The editor's rules follow from these: a title is true to the clip first and clever second, the strongest words come
first, a hashtag is added only when the clip is about it, and nothing is repeated to feed a search.

## 2. YouTube: knowing a channel has a new video

Sources: `developers.google.com/youtube/v3/guides/push_notifications`, the hub's own form at
`pubsubhubbub.appspot.com/subscribe`.

- YouTube pushes an Atom notification through Google's PubSubHubbub hub when a channel **uploads a video, updates a
  video's title, or updates a video's description**. The topic is
  `https://www.youtube.com/xml/feeds/videos.xml?channel_id=CHANNEL_ID`; an entry carries `yt:videoId`,
  `yt:channelId`, `published` and `updated`.
- The hub's subscribe form takes `hub.callback`, `hub.topic`, `hub.verify`, `hub.mode`, `hub.verify_token`,
  `hub.secret` and a lease in seconds, and it has a page that says how a subscription stands
  (`/subscription-details`).
- **What follows for the design**: a notification is a hint, never a fact. It also arrives for an old video whose
  title was edited, it says nothing of a video's length, privacy or whether it is live, and anyone who learns the
  callback address can post to it. So a notification only asks for a look; what a video is, is read from the
  YouTube Data API with the channel owner's own sign-in, and a video is worked on once because the database holds
  one row for it, not because a notification came once.

**Read 2026-11-26, for the watch itself** (`developers.google.com/youtube/v3/docs/videos`, `…/docs/playlistItems/list`,
`…/determine_quota_cost`, the W3C WebSub Recommendation at `w3.org/TR/websub`; the push guide was last updated
2026-11-12):

- **Live**: `snippet.liveBroadcastContent` is `live`, `upcoming` or `none`, "none if the video is not an
  upcoming/active live broadcast"; a stream that has ended carries `liveStreamingDetails.actualEndTime`.
- **Ready**: `status.uploadStatus` is one of `uploaded`, `processed`, `failed`, `rejected`, `deleted`; a video is
  taken only once it is `processed`.
- **Who may watch**: `status.privacyStatus` is `public`, `unlisted` or `private` (ISSUES `PRD-31` answer 3 takes
  `public` only).
- **Length**: `contentDetails.duration` is an ISO 8601 duration: `PT#M#S`, `PT#H#M#S`, and `P#DT#H#M#S` past a day.
  The resource has no field that names a Short (the page names Shorts only under `viewCount`); the five-minute floor
  of answer 3 leaves them out, since a Short is shorter.
- **The uploads list**: `playlistItems.list` costs 1 unit and returns 0 to 50 items (5 by default); a channel's
  uploads are the playlist `contentDetails.relatedPlaylists.uploads` that `channels.list` names.
- **Quota**: a project has 10,000 units a day for these endpoints; `search.list` and `videos.insert` have buckets of
  their own, 100 calls a day each. The fallback look every six hours costs about 8 units a channel a day (the list,
  and one `videos.list` for what is new).
- **WebSub**: the hub checks a subscription by sending `hub.challenge`, which is answered as
  `application/octet-stream`, never as a page (the spec names the reflected-script risk), and it must state
  `hub.lease_seconds`; the subscriber renews before the lease ends, and no hub grants one for ever (10 days is the
  spec's suggestion). With `hub.secret`, every delivery is signed in `X-Hub-Signature: <method>=<hex HMAC>`, the
  method `sha1`, `sha256`, `sha384` or `sha512`; a delivery whose signature does not match is ignored, and may still
  be answered with a 2xx. Google's hub form does not say which method it signs with, so the method is read from the
  header and only those four are accepted.

## 3. TikTok: what Direct Post allows, and what each post needs (read 2026-11-26)

Sources: `developers.tiktok.com/doc/content-sharing-guidelines` (the Direct Post developer guidelines),
`…/doc/content-posting-api-get-started` (last updated 2026-08-04), `…/doc/content-posting-api-reference-direct-post`.

- **The audit lifts the private-only rule**: "you can use this API in an unverified status, but all content uploaded via
  this endpoint will be restricted to private viewing mode. To lift this restriction, your API client must undergo an
  audit". Unaudited clients reach at most 5 users a day, all private.
- **Caps after the audit too**: a creator cap per client set from the audit form's estimates, and a posting cap per
  creator account, "typically around 15 posts per day", shared by every client that uses Direct Post.
- **Intended use**: "API Clients should facilitate authentic creators to post original content to TikTok"; not
  acceptable: "An app that copies arbitrary contents from other platforms to TikTok", and "A utility tool to help
  upload contents to the account(s) you or your team manages".
- **What each post needs**: the creator's latest info read when the post page renders; "Users must manually select
  the privacy status from a dropdown and there should be no default value"; interactions off until turned on; the
  commercial disclosure; "API Clients should display a preview of the to-be-posted content"; preset text editable
  before posting; "API Clients must only start sending content materials to TikTok after the user has expressly
  consent to the upload".
- **What follows**: public posting by itself is allowed after the audit; a post nobody saw, with a privacy nobody
  picked, is not. In the timeline mode a TikTok clip can be prepared and given its slot, and it goes out at that slot
  once its holder has seen it, picked its privacy and agreed (which can be done days ahead); the inbox draft
  (`video.upload`, ADR-126) stays the other road. The holder's choice between them is open (ISSUES `PRD-31`).

## 4. YouTube comments and live streams: scopes and quota (read 2026-11-26)

Sources: `developers.google.com/youtube/v3/docs/comments/insert`, `…/docs/commentThreads/list`,
`…/live/docs/liveBroadcasts/insert`, `…/determine_quota_cost`, `developers.google.com/identity/protocols/oauth2/scopes`,
`…/youtube/v3/guides/quota_and_compliance_audits` (last updated 2026-11-23). For ideas the owner named on 2026-11-26.

- **The scopes, as Google names them**: `youtube` "Manage your YouTube account"; `youtube.force-ssl` "See, edit, and
  permanently delete your YouTube videos, ratings, comments and captions"; `youtube.readonly` "View your YouTube
  account"; `youtube.upload` "Manage your YouTube videos". The app is verified for the last two (ISSUES `CL-149`).
- **A reply to a comment**: `comments.insert`, 50 units, scope `youtube.force-ssl`. Replies to comments on posts (not
  videos) are in a pilot for select partners, general availability planned for 2027; the same note sits on reading a
  post's comment threads.
- **Reading comments**: `commentThreads.list`, 1 unit, up to 100 threads a page; its `moderationStatus` filter needs
  an authorized request. Moderating (`setModerationStatus`), updating or deleting a comment costs 50.
- **Live**: `liveBroadcasts.insert` needs `youtube` or `youtube.force-ssl`; `liveBroadcasts` and `liveStreams`
  calls cost 1 unit; `liveChatMessages.list` and `streamList` 5, `insert` 20, `liveChatModerators.insert` 200.
- **More quota**: an audit first ("A member of YouTube's API Services team will contact you as soon as possible"); an
  extension within 12 months of a completed audit is the same form again. A new scope needs a new OAuth
  verification (Google's approval email of 2026-11-26).

## 5. Retries on Cloudflare, TikTok's Organic API, and what a YouTube request costs (read 2026-11-27)

Sources: `developers.cloudflare.com/queues/configuration/batching-retries`, `…/queues/configuration/dead-letter-queues`,
`…/workflows/build/sleeping-and-retrying`; TikTok's help page "About API for Business"
(`ads.tiktok.com/help/article/marketing-api`); YouTube's getting-started page.

- **Cloudflare Queues**: a message that fails is retried, 3 times by default (`max_retries`); `msg.retry({ delaySeconds })`
  or a consumer's `retry_delay` delays it, by up to 24 hours; a message that reaches the limit is deleted, or written to a
  dead-letter queue when one is configured ("where messages are sent when a delivery failure occurs with a consumer after
  `max_retries` is reached"). When one message of a batch fails, the whole batch is retried unless the others were
  acknowledged.
- **Cloudflare Workflows** (durable execution): each step takes `retries` (a limit up to 10,000, a delay, a backoff of
  `constant`, `linear` or `exponential`) and a per-attempt `timeout`; `step.sleepUntil` waits for a fixed date, which
  fits a clip that waits for its slot.
- **TikTok's Organic API** (TikTok API for Business): "comprises the Accounts, Mentions, TikTok One (TTO), Discovery, and
  Spark Ads Recommendation APIs", for "Content publishing, community interaction, and account insights". Its developer
  portal (`business-api.tiktok.com`) renders in a browser and was not read; whether its publishing asks for a review of
  each post is still to be read there.
- **YouTube**: "All API requests, including invalid requests, incur at least a one-point quota cost." A request that
  brings back nothing new still costs, so a cache saves quota only by not asking.

## 6. Delivery guarantees, and TikTok's two developer portals (read 2026-11-27)

Sources: `developers.cloudflare.com/queues/reference/delivery-guarantees`, the W3C WebSub Recommendation,
`developers.cloudflare.com/workers/runtime-apis/handlers/scheduled`, and the two TikTok portals themselves.

- **Cloudflare Queues deliver at least once**: "messages are guaranteed to be delivered at least once, and in rare
  occasions, may be delivered more than once"; the page's advice is a unique id written with the message and used as a
  primary key or an idempotency key. Every consumer is written to receive the same message twice.
- **WebSub**: the hub counts any answer but a 2xx as a failure ("The hub MUST consider all other subscriber response
  codes as failures"), so a callback that is slow or errs may receive the same notification again; with the push guide's
  title and description edits, a notification is a hint and may repeat.
- **Cron**: Cloudflare's scheduled-handler page states no rule against two invocations running at once; the code assumes
  they can overlap and claims its work in the database.
- **TikTok has two developer portals**: TikTok for Developers (`developers.tiktok.com`: Login Kit, the Content Posting
  API this product uses), and TikTok API for Business (`business-api.tiktok.com/portal`, answering 200; its docs at
  `/portal/docs` redirect to `/portal/docs/about-the-guide/v1.3`), home of the Marketing, Organic (Accounts, Mentions,
  TikTok One, Discovery, Spark Ads Recommendation) and Business Messaging APIs. The second renders in a browser only; its
  pages fetched as text hold no content.

## 7. TikTok API for Business: the Accounts API (read 2026-11-27, in the built-in browser)

Sources, all under `business-api.tiktok.com/portal/docs`: the Organic API and Accounts API overviews and their FAQs,
"Publish a public video post to an owned account" (`?id=1762228496095234`), the Accounts API's authorization page
(`?id=1738083939371009`), "Manage URL properties" (`/manage-url-properties/v1.3`), the TikTok Social MCP Server page and
"Skill and MCP management". The portal renders in a browser only (§6).

- **What it is**: the Organic API's Accounts API serves accounts that brands and creators own: insights, comment
  management and video publishing. Since 2026-03-20 its use needs TikTok's approval through an access application form;
  its listed uses are publishing, moderating comments, insights and ad authorization, and its listed refusals include
  extracting affiliate data and downloading or migrating TikTok content.
- **Publishing**: `POST /open_api/v1.3/business/video/publish/` publishes a public video to an owned account, with the
  account's token (`/tt_user/oauth2/token/`) and its id as `business_id`. `post_info` carries the caption (up to 2,200
  characters), the two disclosure flags `is_brand_organic` and `is_branded_content` (both required), switches for
  comments, duets and stitches, an AI-generated label, `upload_to_draft` and the cover. Six a minute and 15 a day per
  account; the outcome is read from `/business/publish/status/` or a webhook. The page names no per-post consent screen,
  unlike the Content Posting API's guidelines (§3); whether our use is approved is TikTok's review of the form.
- **The video is pulled from a link**: `video_url` must sit on a URL property verified as owned (unverified links are
  refused since 2023-11-16; TikTok gives one test link). A domain is verified with a DNS TXT record and covers its
  subdomains (verifying `video.example.com` covers `public.video.example.com`, not `example.com`); a URL prefix
  (`https://` + host + path + `/`) is verified with a signature file under it. Properties are added to an ad account
  (`/business/property/add/`) and checked with `/business/property/verify/`; a redirect is not followed, so a link that
  answers 3xx is invalid.
- **Authorization**: the account holder opens TikTok's authorization link once; the redirect address is HTTPS, ends with
  `/` and carries no query; the code lasts ten minutes and serves once; `state` guards against forgery; the holder can
  revoke in TikTok, and `/tt_user/oauth2/revoke/` revokes from our side.
- **Comments**: endpoints list, reply to, post, like, hide and delete comments on owned videos, the ground of the comments
  workflow among the ROADMAP's ideas.
- **TikTok Social MCP Server** (`https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social`): more than 30 organic
  tools for AI agents; its publishing tools are not offered through the standard MCP authorization yet; six calls a second
  per tool per user; an authorization lasts a year.
- **Skill and MCP management**: TikTok's "My Agentic Hub" lists skills in the SKILL.md format, uploaded as a ZIP and
  reviewed in 5 to 7 business days.
- **What follows for the product** (the owner's call, ADR-139 amendment point 4): TikTok fetches the clip, so it needs a
  link it can open: a signed, short-lived link to one clip on the dashboard's host, through which every clip already
  streams (`/api/clips/{run}/{name}`), on a domain verified once. ADR-108 says a clip never goes through a public URL; this
  would be its one exception, and the owner decides it.
