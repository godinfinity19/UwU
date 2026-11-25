# Thirteen services the owner named: what each one's own pages allow

Read on 2026-11-25, before anything was built, at the owner's word («نوشن، سلاك، أي بريد تاني غير الجيميل ليه MCP،
الجيميل، بنترست، ميديم، ريدت، كورا، فيميو، ديلي موشن، رامبل الأمريكي، كيك، … تطبيق قواي»): each one as an official
connection in the product where its owner allows one, and as an MCP server for his own Claude where one exists. Every
claim names the page it came from; a claim only a third party made is marked **unconfirmed**. What follows from it is
ADR-135; what is built lives in `lib/publishing/platforms.ts` and `lib/platforms/marks.ts`.

## The answer in one table

| Service | Official way in | Who approves, and how long | Cost to us | What it can do for a customer | Official MCP for the owner's Claude | Verdict |
|---|---|---|---|---|---|---|
| Vimeo | REST API, OAuth code grant, upload by tus | Vimeo turns on upload access: at once for an app owned by a paid plan, otherwise a manual review of up to 5 business days | none named | publish a clip to the customer's Vimeo | yes, public beta (`mcp.vimeo.com/mcp`), Professional plan or above | **build next** |
| Dailymotion | API v2: a private key the customer makes in their own Studio | nobody: the customer makes the key | none named | publish a clip to the customer's Dailymotion | none | **build** (a key connection; a sign-in once Dailymotion ships it) |
| Reddit | Data API, OAuth | Reddit, before any access; commercial use needs written approval | free tier 100 queries a minute per app | a post on the customer's profile or a community they run, never the same post across communities | none official | **gated** by Reddit's approval |
| Rumble | Simple Upload API, a token per account | Rumble's business development, for Rumble PRO packages | none named | publish a clip to the customer's Rumble | none | **gated** by Rumble |
| Pinterest | API v5 (built, ADR-121) | already done (INF-26 for the app) | free | already publishes video Pins | announced, waitlist only | built; its logo comes in now |
| Kick | Public API, OAuth 2.1 with PKCE | nobody named: an app is made in account settings after 2FA | none named | no upload at all; chat, stream title, live events | none from Kick.com | later, with live-stream automation |
| Notion | REST API, OAuth for a public integration | nobody for OAuth; Notion reviews only a Marketplace listing | none named | read and write the customer's pages and databases | yes (`mcp.notion.com`), connected | later, when a template needs it |
| Slack | Web API, OAuth v2 | Slack: commercial distribution belongs in the Marketplace, reviewed after 10 active workspaces | free | post to the customer's channel | yes (`mcp.slack.com`) | later, the first workspace connection |
| Gmail | Gmail API, OAuth | Google: verification; reading mail adds a yearly paid security assessment | Standard tier free; paid tier from 2027-04-01 | send mail as the customer (read only with the assessment) | yes, Google's own (`gmailmcp.googleapis.com`) | later, in a Google project of its own |
| Outlook | Microsoft Graph, a multi-tenant Entra app | Microsoft: publisher verification through Partner Center; many tenants need their admin's consent | free | send mail as the customer | yes, the Microsoft 365 connector | later |
| Zoho Mail, Fastmail | their own APIs | not read | not read | (not asked for in the product) | yes, both | MCP only |
| Medium | none for new integrations | closed | none | nothing | none | **not possible** |
| Quora | none | none | none | nothing | none | **not possible** |
| Kwai | ads only (Marketing API) | Kwai, by email | ads | ads, never an organic post | none | **not possible** for posting |

## Vimeo

- **Sign-in and upload.** The authorization code flow; uploading needs a token with the `upload` and `edit` scopes, and the
  SDKs send the file with the tus protocol. Upload access is off by default for an app.
  ([Uploading videos](https://developer.vimeo.com/api/guides/videos/upload))
- **Who turns upload on.** "This is not required for paid plans, as those are automatically approved for upload access";
  an app owned by a free account asks from its app page, and the developer support team "manually reviews each upload
  access request, which can take up to five business days".
  ([How to request API upload access](https://help.vimeo.com/hc/en-us/articles/12427803706001-How-to-request-API-upload-access))
- **Limits.** A cap on requests per minute per user; above it the API answers 429 and blocks for up to a minute.
  ([Rate limits](https://help.vimeo.com/hc/en-us/articles/12427783954065-Rate-limits))
- **MCP.** "Vimeo MCP Server is currently in public beta", at `https://mcp.vimeo.com/mcp`, for Professional, Studio or
  Enterprise plans, with destructive actions left out.
  ([Working with Vimeo MCP Server](https://developer.vimeo.com/api/mcp-server),
  [connect to Claude](https://help.vimeo.com/hc/en-us/articles/49442010684689-How-to-connect-your-Vimeo-account-to-Claude-MCP-Server))
- **Owner.** Bending Spoons closed its purchase of Vimeo on 2025-11-24; plans and API terms can move.
  ([Bending Spoons, Form 6-K](https://www.sec.gov/Archives/edgar/data/0002004711/000200471126000027/bsp_ex99-2.htm))
- **Brand.** Vimeo Blue `#17D5FF`, Vimeo Black `#141A20`, Vimeo White `#FAFCFD`; the media kit shows the icon white on
  black. ([Media kit](https://vimeo.com/press/media-kit))

## Dailymotion

- **API v2 signs in with the customer's own key, for now.** "A private API keys generated from the Dailymotion Studio of
  the profile you intend to interact with" plus a `client_credentials` token from `https://oauth2.dailymotion.com/v2/token`,
  valid 30 minutes. The migration guide: private keys "✅ Required", the password grant removed, and public keys with the
  `authorization_code` grant "🔜 Coming soon" for user-delegated access. Scopes are now `video.manage`, `player.manage`,
  `profile.manage`, `profile.read`.
  ([Authentication](https://developers.dailymotion.com/docs/authenticate),
  [Migrating to API v2](https://developers.dailymotion.com/docs/migrating-from-legacy-api-to-api-v2))
- **Upload.** `POST /files/upload_sessions` for an upload address, the file posted there, then
  `POST /profiles/{profile_id}/videos` with `{"source": {"file_url": …}}`. A video carries `title`, `description`, `tags`,
  `hashtags`, `category`, `visibility` (`public`, `private`, `password`), `is_for_kids`, `is_ai_altered`. (Same guide)
- **What it means for us.** Until Dailymotion ships its sign-in, a customer connects by pasting a private key they made for
  one profile with `video.manage` only, the way an engine key is pasted (ADR-071): kept sealed, tried before it is kept.
- **MCP.** None from Dailymotion; the servers listed in directories are third parties' (**unconfirmed** as to quality).

## Reddit

- **Approval comes first.** "You must request access and get explicit approval before accessing any Reddit data through
  our API"; "If you'd like to use Reddit data for commercial purposes, you'll need to get explicit written approval".
  ([Responsible Builder Policy](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy))
- **What an app may not do.** "Apps must not engage in spamming activity through automated posts … This includes posting
  identical or substantially similar content across subreddits." Apps register a developer profile to wear the App label.
  (Same page)
- **Limits and duties.** OAuth only; a free limit of 100 queries a minute per OAuth client id, averaged over ten minutes;
  content deleted on Reddit must be deleted by us, and Reddit recommends deleting stored user content within 48 hours.
  ([Data API Wiki](https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki))
- **When it closed.** Self-service credentials ended on 2025-11-11 and a review takes 2 to 4 weeks (**unconfirmed**:
  third-party guides only).
- **What it means for us.** One app serves every customer, so its 100 queries a minute are shared by all of them: past a
  few hundred customers the commercial agreement is the ceiling, not the code. A clip goes to one community per post,
  with words of its own, never fanned out.
- **MCP.** Nothing official for reading or posting. Reddit publishes `devvit-mcp` for building apps on its own Developer
  Platform (**unconfirmed**: directories point to `github.com/reddit/devvit-mcp`); community servers need credentials,
  which now need Reddit's approval.

## Rumble

- **Upload exists, behind business development.** A multipart `POST` to `https://rumble.com/api/simple-upload.php` with the
  file, title, description, licence type and channel id, an optional thumbnail and captions; it is offered to those "signed
  up for Rumble PRO Packages", and a token comes from writing to `bd@rumble.com`. (Rumble's
  [upload API page](https://player.rumble.com/developers/Rumble-Upload-API.html), as the search index quotes it: the page
  answered HTTP 421 to our requests on 2026-11-25.) No read endpoints (**unconfirmed**: one developer's notes).
- **What it means for us.** Each customer would hold their own token from Rumble; nothing can be built or tested before one
  exists.
- **Brand.** rumble.com serves its mark as `rumble-logo__mark` (view box 32 × 34) in `--rumble-green` `#85C742`.

## Kick

- **An app is made by its owner, no review named.** Account settings, the Developer tab, after two-factor authentication;
  "OAuth 2.0 Code Grant flow with PKCE". ([App setup](https://docs.kick.com/getting-started/kick-apps-setup))
- **Scopes.** `user:read`, `channel:read`, `channel:write` (livestream metadata), `channel:rewards:read`/`write`,
  `chat:write`, `streamkey:read`, `events:subscribe`, `moderation:ban`, `moderation:chat_message:manage`, `kicks:read`,
  `ads:read`/`write`. Nothing uploads a video. ([Scopes](https://docs.kick.com/getting-started/scopes))
- **What it means for us.** Kick is no destination for a clip. It fits live-stream automation: a "went live" event that
  announces the stream elsewhere, a chat line when a clip is published, the stream's title kept in step.
- **MCP.** None from Kick.com. The "Kick" in Claude's directory (`use.kick.co`) is an accounting product of another company;
  KickMCP and its kind are unofficial.

## Notion

- **OAuth needs no review.** Authorization works "as soon as you configure the integration's client credentials and redirect
  URI"; Notion reviews a connection only to list it on its Marketplace, and only an "Any workspace" integration can be
  listed. ([Public integrations](https://developers.notion.com/guides/connections-and-tokens/public-integrations/overview),
  [Marketplace listing](https://developers.notion.com/guides/connections-and-tokens/public-integrations/marketplace-listing))
- **MCP.** `https://mcp.notion.com/mcp`, connected to the owner's Claude already.

## Slack

- **Commercial distribution belongs in the Marketplace.** The API Terms of 2025-05-29: "the Slack Marketplace is the only
  appropriate channel for commercially distributing apps built with Slack APIs, whether those apps are 'unlisted'"; unlisted
  apps "are for development and testing". A new unlisted app reads `conversations.history` and `conversations.replies` once
  a minute, 15 messages at a time. ([Rate limit changes](https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps))
- **The Marketplace.** Free, with a security review; it does not review an app installed on fewer than 10 active workspaces
  with fewer than 20 monthly active users; automation platforms have their own guidance; an app that is only an MCP server
  is not eligible. ([Submission guidelines](https://docs.slack.dev/slack-marketplace/slack-marketplace-app-guidelines-and-requirements))
- **MCP.** `https://mcp.slack.com/mcp`, generally available since 2026-02-17; only Marketplace and internal apps may use it.
  ([Slack MCP server](https://docs.slack.dev/ai/slack-mcp-server/))
- **What it means for us.** Posting a notice to a customer's channel needs no history scope, so the reduced limits do not
  touch it; going commercial means the Marketplace review once ten workspaces use it.

## Gmail

- **Scopes decide the review.** `gmail.send` is sensitive (verification); `gmail.readonly` and the other reading scopes are
  restricted, and an app that keeps or moves that data on its servers needs a yearly third-party security assessment.
  ([Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes),
  [Restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification))
  Google names assessor fees of $500 to $4,500. ([App verification](https://developers.google.com/health/app-verification))
- **The rule that starts on 2027-02-01.** Google made its Workspace MCP servers and CLI generally available on 2026-11-24:
  "AI agents or similar access tools must use MCP to access Workspace data, rather than calling Workspace REST APIs
  directly. Technical enforcement begins on February 1, 2027." An OAuth client used by an agent is marked "Use this client for
  an AI-powered agent (is_agentic)", and non-agent features use a separate client. The Standard tier is free with published
  quotas; the Scaled tier bills usage above the free allowance from 2027-04-01. The Workspace AI Tools Addendum forbids
  keeping certain derived data for long. ([Workspace Updates, 2026-11-24](https://workspaceupdates.googleblog.com/2026/11/mcp-servers-cli-standardized-usage-tiers-now-available.html))
- **What it means for us.** Gmail lives in a Google Cloud project of its own: YouTube's project is under verification
  (W-120), and adding mail scopes to its consent screen would put that review at risk. A template that sends mail as the
  customer asks for `gmail.send` only; reading mail waits for a template worth the assessment; anything an AI agent does in
  a mailbox goes through Google's MCP with an agentic client.
- **MCP.** `https://gmailmcp.googleapis.com/mcp/v1`, Google's own, in Claude's directory.

## Outlook, and the other mailboxes with an MCP

- **Outlook.** Microsoft Graph through a multi-tenant Entra app. Since November 2020, where risk-based step-up consent is on,
  people cannot consent to most newly registered multi-tenant apps whose publisher is not verified; verification needs a
  Partner Center account and a publisher domain that is not `onmicrosoft.com`.
  ([Publisher verification](https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview))
  Mail permissions often need each tenant's admin (**unconfirmed**: Microsoft Q&A answers).
- **MCP.** The Microsoft 365 connector in Claude's directory reaches Outlook mail and calendar, SharePoint and Teams; Zoho
  Mail and Fastmail each have an official server there too.

## Pinterest

- Built (ADR-121). Its official MCP is announced and not out: "Be the first to know when it launches"
  ([Pinterest MCP](https://developers.pinterest.com/about-pinterest-mcp/), read 2026-11-25).
- **Brand.** The guidelines page serves the logo as `pinterest.svg` (in `#111111`, its secondary black), and its primary logo
  is red: the most frequent red pixels of `primary_red_logo.jpg` are `#E60024` and `#E60023`, so `#E60023`. Simple Icons
  writes `#BD081C`, which the page does not show. ([Brand guidelines](https://business.pinterest.com/brand-guidelines/))

## Medium, Quora, Kwai: no official way to post

- **Medium.** "Medium will not be issuing any new integration tokens for our API and will not allow any new integrations.
  All existing tokens will continue to work." (help page updated 2026-11-13;
  [API/Importing](https://help.medium.com/hc/en-us/articles/213480228-API-Importing)) Already recorded on 2026-11-18
  (`publishing-snapchat-x-pinterest-medium.md`).
- **Quora.** No API for questions or answers turned up on any Quora page; the only developer API Quora offers is Poe's, for AI
  models and bots ([Introducing the Poe API](https://quorablog.quora.com/Introducing-the-Poe-API)).
- **Kwai.** `developers.kwai.com` is the Kwai for Business Marketing API: reports, ad creation, asset management (an ad's video
  material included), each granted by email or the Business Center; nothing posts an organic video
  ([documentation](https://developers.kwai.com/documentation), read 2026-11-25).
- None of the three is reached any other way (ADR-135): a scraper or a headless browser breaks their terms and our own rule.

## What will bite at scale

1. **Approvals are the critical path, not code.** Vimeo up to 5 business days, Reddit weeks (unconfirmed), Slack's
   Marketplace after ten workspaces, Google's verification plus an assessment for reading mail, Microsoft's publisher
   verification, Rumble's business development. Each is started early by the owner (OWNER_TASKS د-٥٦).
2. **A quota shared by every customer.** Reddit's 100 queries a minute belong to our one app; Google's Standard tier is a
   per-project quota. Per-customer tokens (Vimeo, Dailymotion, Kick) scale with customers; per-app quotas do not.
3. **Terms move in weeks.** Dailymotion changed its sign-in this month; Slack's terms in 2025; Google's agent rule lands in
   2027; Medium and Reddit closed doors. Every platform stays behind the channel seam (ADR-118), so one change is one
   folder, and every date is in ISSUES.
4. **Content we must not keep.** Reddit's deletion rule and Google's addendum: we keep a publication's id and address, never
   the platform's content.
5. **The same words everywhere.** Reddit forbids identical posts across communities; X refuses duplicates. The preflight
   constraints (W-133, PRD-37) carry it, so the window refuses before anything is sent.
