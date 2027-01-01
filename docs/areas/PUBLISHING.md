# Publishing

How a clip leaves for a platform, once, in the words the person chose. **Read this before you touch a platform, an
account's sign-in, a post's options, a schedule or an upload.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

A customer connects their accounts once. From then on a clip goes to each of them with that platform's own options, now
or at a time, sent by a person or by an automation. It has its own document because each platform is a contract someone
else can change: its limits, its review, its idea of a finished post. Each one is held here so that the rest of the
product sees one kind of publication.

## Its borders

| Not here | There |
| --- | --- |
| Which clips exist, and when an automation decides to send one | [Workflows](WORKFLOWS.md) |
| Who writes the caption, the hook and the cover | [AI](AI.md) |
| Reading a channel to find a source video | [Sources](SOURCES.md) |
| Opening the engine a clip is streamed from | [Engines](ENGINES.md) |
| What is public about our use of a platform | the legal pages, [The public site](SITE.md) |

## Its rules

- **A platform is a channel, never an `if`.** `CHANNELS`, the sign-ins and the tables of the page are typed over every
  platform the database keeps, so a missing part does not compile (ADR-118, ADR-119).
- **The official API or nothing** (ADR-135). A fact about a platform is read on that platform's own page, with the day
  it was read beside it (`ME-186`).
- **Once for each clip and account.** A request whose answer never came is asked about before it is repeated: when
  `saidNo` is false the row stays `processing` (ADR-140, `CL-244`). A failed one is taken again by the one call that
  moved its row, and where an unlinked account left one unanswered, Instagram is asked first.
- **Connecting a Page again removes no record.** An Instagram account its Page no longer links is kept and left unused.
- **A clip is a stream, one upload at a time.** No request carries more of it than `REQUEST_BYTES_MAX`; a larger clip
  goes in stretches, or to Meta as a short-lived address (ADR-170, ADR-171, ADR-172).
- **A send goes through `publishFrom`,** which holds the server's lease around it (ADR-199).
- **A limit has one record,** `PLATFORM_POLICY`. A held publication waits for it once; a person's own send is told at
  once (ADR-158).
- **Whoever builds a delivery says whether the clip goes alone.** A platform that asks for a person's choice refuses one
  that does (`app/src/lib/publishing/chosen-by-person.ts`, ADR-156).
- **A kept cover never fails a publication** unless the platform cannot do without it, and it is deleted when the
  publication ends (ADR-151, ADR-156).
- **Every platform error reaches the log through `platformLogLine`,** which cuts every address at its query, since a
  platform's address can carry a token there, and the page through our words.
- **A token is sealed, renewed by its own provider, and revoked at disconnect** where the platform offers it (ADR-118).
- **X bills us for each post,** so it is counted before it is sent, `takeXPost` (ADR-205).
- **A story is a story.** A stories run's clips leave through the story channels alone (ADR-141).

## To add a platform

1. The owner's word, and the platform's written terms read on its own pages (ADR-135).
2. Its entry in `app/src/lib/publishing/platforms.ts`, `soon`, and its mark or logo (`app/src/lib/platforms`).
3. Its client in a folder of its own, its channel, its sign-in provider, its options with their limits and schema, its
   panel in the publish window and its line in the review.
4. Its row in `PLATFORM_POLICY`, and its account kind in a migration.
5. The permission on the platform's own portal before the deploy that asks for it (`ME-162`), and the privacy policy in
   both languages: `legal-pages.test.tsx` fails until it is named.
6. `built`, once its code is whole. What nobody has seen it do on a live account is a row in `ISSUES.md` §4.

## Where its code lives

| Path | What |
| --- | --- |
| `app/src/lib/publishing` | The publisher, the channels, sign-ins, options, limits, the scheduler, kept covers |
| `app/src/lib/meta`, `app/src/lib/tiktok`, `app/src/lib/x`, `app/src/lib/pinterest`, `app/src/lib/snapchat`, `app/src/lib/vimeo` | One client for each platform. Meta's serves Facebook and Instagram |
| `app/src/lib/youtube/google.ts`, `app/src/lib/youtube/videos.ts`, `app/src/lib/youtube/categories.ts`, `app/src/lib/youtube/languages.ts`, `app/src/lib/youtube/lists.ts` | YouTube's publishing half; its reading half is Sources' |
| `app/src/lib/platforms`, `app/src/components/platforms` | A platform's logo, mark and colours |
| `app/src/app/(dashboard)/publishing` | The accounts page |
| `app/src/app/(dashboard)/workflows/publish`, `app/src/app/(dashboard)/workflows/publish-actions.ts`, `app/src/app/(dashboard)/workflows/clips-publish.tsx`, `app/src/app/(dashboard)/workflows/publishing-read.ts`, `app/src/app/(dashboard)/workflows/publishing-follow.ts` | The publish and story windows, and how a page follows a publication |
| `app/src/app/auth/facebook`, `app/src/app/auth/youtube`, `app/src/app/auth/tiktok`, `app/src/app/auth/x`, `app/src/app/auth/pinterest`, `app/src/app/auth/snapchat`, `app/src/app/auth/vimeo`, `app/src/app/auth/platform-callback.ts` | Where each sign-in comes back |
| `app/src/app/api/clip-fetch`, `app/src/app/api/publishing-accounts`, `app/src/app/api/internal/publishing`, `app/src/app/api/clips/[run]/publishing` | The address Meta fetches, an account's facts, the minute, a publication's state |

## What it touches

- **Database:** `publishing_accounts`, `publications`, `clip_drafts`, and the private bucket `covers`.
- **What each platform's API offers and what we left out:** `docs/research/publish-options-by-platform.md`; its limits:
  `docs/research/platform-limits.md`.
- **What a platform has not been seen doing yet** is a row of `ISSUES.md` §4; look for the platform's name before you
  rely on it.
- **Traps:** search `ISSUES.md` §3 for `Meta`, `TikTok` and `المنصات`.

## How a change is proven

- `cd app && npx vitest run src/lib/{publishing,meta,tiktok,x,pinterest,snapchat,vimeo,youtube} workflows/publish`
- Its migrations: `npx vitest run src/test/sql/publishing.test.ts` and its neighbours of the same name.
- The windows: the interface gate, whose list of faces takes a line for each new one.
- A live post is made only at the owner's word, on an account of theirs.

**Skills:** `uwu-api-contracts`, `uwu-data-jobs`; for a new sign-in `security-requirement-extraction` and
`stride-analysis-patterns`.
