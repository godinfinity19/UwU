# Sources

How a customer's video reaches their server, and how we know it is theirs. **Read this before you touch an upload, a
YouTube read, a channel's list, Google's consent or a kept fact about a channel.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

A workflow starts from content. This area brings it: it recognises the video on the person's own channel, takes the file
from them or from Google at their word, checks it, and hands the run one file. It has its own document because its rules
come from outside. YouTube's and Google's policies decide what is allowed here, and a mistake costs the whole product
its access rather than one feature.

## Its borders

| Not here | There |
| --- | --- |
| What is made of the video once it is on the server | [Workflows](WORKFLOWS.md) |
| Reading, checking and keeping the file on the server | `addons/media/README.md` |
| Uploading a clip back to YouTube, and a channel's sign-in | [Publishing](PUBLISHING.md) |
| Hearing the video's words | [AI](AI.md) |

## Its rules

- **The owner brings the file, or Google hands it over at their word. A pasted link is never fetched** (ADR-173, ADR-239,
  ADR-253). A link, or a press in the channel's list, only names a video: whose it is gets read, and it then waits in the
  field for its own file, held to that one video. Where the page offers the file from Google (inside the 29, the way
  open), both lead there, and a file of their own stays possible. Nothing is kept or logged of a video that is not
  theirs, and the privacy page promises it.
- **A row enters a channel's list in its turn or not at all** (ADR-253). The list is read on, from the top or from where it
  stopped, until it holds a video; one row put in early hides every upload above it (`readNewestPages`).
- **One rule says why a video cannot be made** (`app/src/lib/templates/content-repost/not-made.ts`), for the link and
  for the list, so neither offers what the other refuses. The way by a file keeps its own rule.
- **YouTube says whose video it is,** and is asked again at every start (`startFromVideo`). The search on the page and
  the answer to a link are only claims (ADR-211).
- **A match is the exact size, or the length with the title.** A length alone never passes
  (`app/src/lib/youtube/match.ts`). A file is held to a chosen video by the start's own check
  (`app/src/lib/templates/content-repost/proven-video.ts`), on the page and at the start.
- **What is read of a channel is read again or deleted within 30 days, our own copies of the database included**
  (ADR-211, ADR-214, ADR-242). So an age in the live tables is counted with `COPY_LIFE_MS`: read again from 20 days,
  deleted from 24. A new fact that is kept joins `app/src/lib/automation/kept-facts.ts` and the privacy page in the same
  commit.
- **What nobody started asks YouTube for nothing that goes unused** (ADR-214). One quota serves every customer, so count
  the units of a new call before you write it.
- **A way is a door with a state.** `doors.ts` and `sources.ts` hold built or soon. A way on trial is open to the
  workspaces in `DOOR_TRIALS`, and each of its actions and routes asks `isDoorOpenFor` by itself (ADR-216).
- **One Google project, and one file that asks for the export permission:** `app/src/lib/google-portability/consent.ts`
  (ADR-215). Withdrawing one of the project's permissions withdraws them all.
- **A Takeout archive is opened on the person's computer,** and only the chosen video leaves it (ADR-218).
- **Waiting for Google is a job here.** The run starts when the file can be fetched (ADR-219).
- **The visitor's country chooses words and which way is listed.** It blocks nothing and is never kept (ADR-211).

## Where its code lives

| Path | What |
| --- | --- |
| `app/src/lib/youtube` | Every read of YouTube: ownership, lists, a video's file facts, the match |
| `app/src/lib/archive`, `app/src/lib/takeout` | One reader for a zip in the browser and on the server, and a Takeout archive matched to a video |
| `app/src/lib/google-portability`, `app/src/lib/portability`, `app/src/lib/google-way` | Google's export: speaking to Google, the grant and its exports, the way as a page asks for it |
| `app/src/lib/automation/sources.ts`, `app/src/lib/automation/watch.ts`, `app/src/lib/automation/channel-page.ts` | A channel kept as a source, its minute's look, its page of videos |
| `app/src/lib/automation/find-video.ts`, `app/src/lib/automation/from-google.ts`, `app/src/lib/automation/kept-facts.ts` | Finding the file's video, a start from Google, the 30 days |
| `app/src/lib/automation/linked-video.ts`, `app/src/lib/automation/row-on-list.ts`, `app/src/lib/automation/channels.ts` | Whose video a link names, its row on its channel's list, and the channels that can be asked |
| `app/src/lib/templates/content-repost/doors.ts`, `app/src/lib/templates/content-repost/door-trials.ts`, `app/src/lib/templates/content-repost/open-doors.tsx` | The ways and who may try one |
| `app/src/lib/templates/content-repost/sources.ts`, `app/src/lib/templates/content-repost/source-door.ts`, `app/src/lib/templates/content-repost/source-file.ts` | Where a video may come from, and the file's passage to the engine |
| `app/src/lib/templates/content-repost/find.ts`, `app/src/lib/templates/content-repost/ownership.ts`, `app/src/lib/templates/content-repost/sample.ts` | The search, the ownership record, the ready sample |
| `app/src/lib/templates/content-repost/link.ts`, `app/src/lib/templates/content-repost/not-made.ts`, `app/src/lib/templates/content-repost/proven-video.ts` | The id in a link, why a video cannot be made, a file held to its video |
| `app/src/lib/uploads`, `app/src/components/uploads` | The upload, held by the dashboard's frame so it outlives a page |
| `app/src/app/(dashboard)/workflows/find-actions.ts`, `app/src/app/(dashboard)/workflows/takeout-actions.ts`, `app/src/app/(dashboard)/workflows/google-actions.ts` | What the page asks the server |
| `app/src/app/(dashboard)/workflows/long-to-shorts/takeout`, `app/src/app/(dashboard)/workflows/long-to-shorts/source-field.tsx`, `app/src/app/(dashboard)/workflows/long-to-shorts/source-field-faces.tsx` | The field and the ways inside it |
| `app/src/app/(dashboard)/workflows/long-to-shorts/source-field-model.ts`, `app/src/app/(dashboard)/workflows/long-to-shorts/use-field.ts`, `app/src/app/(dashboard)/workflows/long-to-shorts/field-intake.ts`, `app/src/app/(dashboard)/workflows/long-to-shorts/named-video.ts` | The field's states, its one ask at a time, what a paste or a drop is, a video named before its file |
| `app/src/app/api/channel-videos`, `app/src/app/api/google-way`, `app/src/app/api/clips/[run]/source` | Lists, a link's answer and a file's (`link`, `check`), the export's progress, the file's bytes |

On the server the file is taken in by `addons/media/uwu_media/intake.py`, or fetched from Google by
`addons/media/uwu_media/handover.py`.

## Built, open to nobody yet

Google Takeout (`PRD-72`) and Google's export for the 29 countries (`PRD-69`). Each row says what comes before a
workspace is let in. In `doors.ts` only the upload is built: the automatic way (which the export serves), Takeout and a
folder in the cloud are "Soon".

## What it touches

- **Database:** `source_channels`, `channel_videos`, and the export tables of `0049`. `channel_videos.run_id` keeps a
  video's first run only.
- **The plan behind it:** `docs/plans/2026-12-20-youtube-official-source.md`.
- **Traps:** search `ISSUES.md` §3 for `Google`, `channel_videos.run_id`, `DecompressionStream` and `yt-dlp`.

## How a change is proven

- `cd app && npx vitest run src/lib/{youtube,archive,takeout,google-way,google-portability,portability,automation}`
- `npm run media:test` for what the server does with a file.
- A sentence a reviewer at Google will read is compared with the code that makes it true (`docs/PRODUCT.md`, principle
  4).

**Skills:** `uwu-product-runtime`, `uwu-api-contracts`; for a new permission or a kept fact
`security-requirement-extraction`.
