# The media service

The add-on that does a run's heavy media work on the engine's own server (ADR-098). The engine's workflow
starts a run here; this service works the run's stages one at a time, says how far it is, and wakes the
workflow when the run has ended. Since 0.10.0 the Long to Shorts workflow conducts a clips run itself, a
stage at a time: it asks for each stage, and the service wakes that stage's own wait when it ends (ADR-163).

It is installed only on a server whose workflows need it. It holds no customer credential and publishes no
port. Its core is Python's standard library and ffmpeg; a clips run adds yt-dlp (with deno for YouTube's
player), OpenCV's YuNet face finder and numpy, each pinned to its exact file (`requirements.txt`, the
Dockerfile's checksums), the Cairo font the owner approved for the captions (`fonts/`, with its licence), and
the voice cleaner's tool (`deep-filter`, by checksum), which runs in a second container of the same image that
has no network at all (ADR-111).

Three kinds of run: `check`, the server check, and `clips`, one YouTube link in and up to five
vertical captioned clips out (three unless asked), or stories (ADR-105, ADR-141; `uwu_media/kinds/clips.py`, its steps in `uwu_media/clips/`,
ported from the content-repost prototype); and since 0.5.0 `hooks`, a stories run's stories again with each story's hook
line burned in under the captions (`uwu_media/kinds/hooks.py`, the burn in `clips/hook.py`, ADR-141 #3), kept in its own
run's folder under the names a stories run hands out. Since 0.6.0 a clips or stories run may ask for `fhd`, the video's Full HD
picture (`QUALITY_LINES`), beside `max` (4K) and `fast` (1440); an older service reads it as unknown and fetches 4K. Since
0.7.0 a hooks run burns a clips run's clips as it burns a stories run's stories, says which its source made (`format`), and
encodes the burn finer than the clip (CRF 16 under 16 Mbit/s, `BURN_ENCODE`, ADR-152); an older service refuses a clips run's
burn (`not-stories`), and the control plane says the server needs the update. Since 0.8.0 a clip is encoded under 16
Mbit/s where it was 10 (`ENCODE`, W-162), and a section whose picture is HDR (PQ or HLG) is tone-mapped to SDR after its
crop and before its scale (`render.tone_map`, W-76); both measured on the owner's own footage (ADR-154). Since 0.10.0 a run
opened `stepped` waits at a gate before each stage until its workflow asks for that stage, and wakes the stage's own wait
with what it found (ADR-163); a run opened without it is worked as before, so an engine that still runs the older
workflows is served as it was. Since 0.11.0 (ADR-165) a stage's ask may name its try, and a first stage YouTube would
not answer wakes its wait with `again` and waits to be asked once more; a clips run may ask how long its clips last
at least (`seconds`), and a longer clip is encoded under a lower ceiling so its file still passes the clip door. Since
0.12.0 (ADR-166) a stage's ask may hand the stage what it is to use (`given`, an object, `{}` when left out): `words`
handed `{"lend": true}` leaves each clip's sound (Ogg Opus, one channel, 32 kbit/s) and its numbered caption lines where
they are read from while the run is worked (`GET /v1/runs/<id>/lent/clip-<n>-sound.ogg` and
`clip-<n>-words.json`; since 0.21.0 the workflow reads neither, but asks the service to send them: `POST
/v1/runs/<id>/ask`), and `render` handed `{"lines": [{"n", "hook", "destination"}]}` draws each clip's hook line in
the clip's one encode, a line it cannot read leaving its own clip without one; what was lent is removed when the run
ends. Since 0.14.0 (ADR-173) a clips run whose input says `"source": "owner-file"` is made from the file its owner sent
(`/v1/intake/<id>`): it plans `receive` and `hear` in place of `fetch-info`, lends its sound as `hear-<n>.mp3`, keeps
what each chunk was heard as (`heard-<n>`, a JSON object; since 0.21.0 from its own ask of the model, before that handed
by the workflow with `POST /v1/runs/<id>/hand/heard-<n>`), and cuts its sections from the file;
YouTube is never asked anything. A section YouTube refused at fetch is asked for once more, alone, 30 s after the others, and ffmpeg's own line
is kept in its log (`-loglevel error`). Since 0.16.0 such a run may name a sample kept on the server as its file (`ready`,
below), a stretch sent again after a fault of the disk is written over itself, a restart removes the whole files of the runs
it cut short, and `pick` (of an owner's file) and `store` wait twice as long to be asked for. Since the same version a
video without a presenter (a table seen from above, a screen, hands at work) is made into clips, framed on its scene;
until then every clip of it was dropped (`no-presenter`), and the run with them (ADR-212, below). Since 0.18.0 (ADR-202) a
start may carry a key (`start` in its input): the key begins one run, whatever run ids it comes with, and asks about that
run as its id does. Since 0.19.0 ended runs also keep no more bytes than a ceiling, and a server under 5 GB free
takes no new run (`no-room`). Since 0.21.0 a run's
workflow takes no sound, word or picture of it: `POST /v1/runs/<id>/ask` (`{url, fields, file, lines?, keep?}`, the url
https alone) has the service send a lent sound or frame, with the lines when asked, to the model's gateway. A written
answer goes back to the workflow; what a chunk was heard as, and a painted scene, are kept with the run under `keep`,
and the workflow is told how many words or bytes it holds. An ask
the gateway never took (no connection, `429` for too many knocks, our own `503` while the app or a server is away)
is made again after about 5, 15 and 30 s, or what `Retry-After` asks, all inside the one ask's 290 s; one that may
have reached the model (an answer cut or lost) is made again once at most, so no chunk is paid for three times. What was lent and kept goes when the run ends. n8n keeps
what its nodes hand out for as long as it keeps a failed run, so the workflow of this version needs this service: the
installer puts both in. Since 0.20.0 a run made from
an owner's own file comes out right whatever recorded it: a file whose frames are uneven in time (a phone, a screen
recording) keeps its sound and picture together, a file whose clock does not start at zero keeps its captions and its
clips, a video held upright is used upright, pixels that are not square are squared before the frame is cut, a clip is
30 frames a second on the grid its cuts are made on, a 30-second story is chosen by how many words are said in its 30
seconds, and a word said across a ten-minute cut of the sound is in the captions once. No kept run is removed for how
many there are any more (the ceiling in bytes, above, stays). The server check and the workflow are as they were.

## What is here

| Path | What it is |
|---|---|
| `uwu_media/progress.py` | A run's stages and the reports about them: the producer's half of the progress contract |
| `uwu_media/runs.py` | Taking runs and working them, one at a time; ending a run that a restart cut short; keeping the folders of ended runs under their ceiling |
| `uwu_media/kept.py` | Which ended runs' folders go when their bytes pass the ceiling |
| `uwu_media/starts.py` | Start keys: which run each key began, so a start asked for again is the run it began the first time |
| `uwu_media/reporting.py` | Where events go: a log in the run's folder, and signed to the control plane, newest first |
| `uwu_media/steps.py` | A stepped run's gates: each stage asked for once, in its plan's order. A gate waits ten minutes, twice that before the two stages a model is asked something for, or, for `receive` while its owner's file is still coming in, as long as that file may take |
| `uwu_media/engine.py` · `token.py` | Waking the waiting workflow, at a stage's own wait or the run's, on the engine's own address only, with a token that expires |
| `uwu_media/api.py` | The addresses the engine may call, listed at its top |
| `uwu_media/kinds/` | The kinds of run: `check` (the server check), `clips` (a link in, clips or stories out) and `hooks` (a clips or stories run's clips with their lines burned in) |
| `uwu_media/clips/` | A clips run's steps: YouTube through the bought address (`youtube.py`), the moments (`pick.py`), where a section's file begins in the video's clock (`clock.py`), the edit and its captions (`timeline.py`, `captions.py`, `edl.py`), the frame (`framing.py`), the voice handed to the cleaner and taken back (`voice.py`), the sound's mastering and the render (`render.py`) and the clip's check (`inspect.py`) |
| `uwu_media/cleaner.py` | The voice cleaner: the other container's whole program, standard library alone. It takes a sound left in the folder the two share and leaves the cleaned one there |
| `stages.json` | The names a stage may have, per kind: the list this service and the control plane both read |
| `Dockerfile`, `compose.yaml` | The image and how it sits beside an engine |
| `install/` | The operator's interim install and run tools (ISSUES `INF-13`) |

## Where a clip's picture is cropped

`framing.py` looks for a face in two small frames a second. A face in at least half of them is a presenter, and the clip is
cropped 9:16 around it, as always. When there is none, the clip is framed on its scene: the narrowest run of the picture's
columns that holds 90% of its detail, with a margin of 3% of the width on each side. A scene no wider than 9:16 fills the
clip. A wider one takes the `panel` layout: that part whole, as wide as the clip, over a soft and slightly darker copy of
the same picture. It starts under the platforms' own top bar, and a short one ends where the captions begin. A clip framed
on its scene lends its workflow's painter no frame, so no thumbnail is painted for it and its poster stands. The run's
`clips.json` says which it was (`frame`: `scene`, `stationary` or `moving`).

## The contract

**The engine starts a run** with the shared key in `x-uwu-media-key`:

```
POST /v1/runs   { "kind": "check", "run": { "id", "workflowId", "workflowName", "resumeUrl" }, "input": {} }
                { "kind": "clips", ..., "input": { "link": "<a YouTube link>", "count": 1-5, "quality": "max" | "fast" | "fhd",
                                                   "seconds": 30-240 }, "stepped": true }
                { "kind": "hooks", ..., "input": { "of": "<an ended stories run's id>", "lines": [{ "n": 1-9, "hook": "…", "destination": "…" }] } }
                { "kind": "clips", ..., "input": { "source": "owner-file", "ready": "<a video's id>", ... }, "stepped": true }
                { "kind": "clips", ..., "input": { "source": "owner-file", "export": { "url", "pass" }, ... }, "stepped": true }
  202  { "runId", "status", "stages": ["tools", ...] }      the same run id again answers 200 and starts nothing
  409  { "error": "already-started" }                       another run id under a start key that already began a run
  410  { "error": "no-sample" }                             the ready sample a start names is not kept here: nothing is started
POST /v1/runs/<id>/steps/<stage>  { "resumeUrl", "try": 1-6, "last": true | false }
                                                            a stepped run's next stage, asked for: 202 { "runId", "step", "status" },
                                                            200 when that try was asked for before (n8n's retries start nothing twice)
POST /v1/runs/<id>/abandon        {}                        a stepped run let go: it fails at its next gate and wakes nobody
POST /v1/runs/<id>/cancel         {}                        a run stopped at a person's word: 200 { "runId", "status" } once it has ended,
                                                            202 { "runId", "status": "stopping" } while its work comes to a stop;
                                                            404 `not-found`, 409 `ended` for one that had ended before
GET  /v1/runs/<id>                                          where the run is; once ended, its result (after a restart too).
                                                            <id> is the run's id, or the key it was started under
GET  /v1/files/<id>/<name>                                  a file an ended run made: clip-<n>.mp4, its poster clip-<n>.jpg,
                                                            or its small copy clip-<n>-preview.mp4
GET  /healthz                                               no key; says only that the service is up
```

**`start`, a start's key (since 0.18.0, ADR-202)**, is `start-` and 32 hexadecimal digits, inside any kind's input; the kind is
never handed it, and anything else there is refused. Whoever started a run and had no answer asks `GET /v1/runs/<key>`:
404 says nothing was begun under it. The key is kept in the run's folder (`run.json`), so a restart keeps it, and it goes
with the run's folder. It says which start this is, not what is asked: asked for again with other input, it is still the
first one.

`quality` is how tall a picture the run fetches: `max` (the default, and what any other value means) takes the
video at up to 2160 lines, so every pixel of a clip's 1080 is the video's own; `fast` takes it at up to 1440 and
draws it a third larger, and has under half the pixels to fetch and decode.

`seconds` (since 0.11.0, ADR-165) is the least a clip lasts, 30 to 240: its moments are then picked from two seconds
over it to one and a half times it, a clip whose tightening would take it under it keeps its pauses, and one still
under it is dropped (`too-short`). Left out, the clips are the ones the service always made, a minute to a minute and
a half. A length outside that fails the run at its first stage as `bad-length`, before YouTube is asked; stories take
no length. A longer clip is held under a lower encode ceiling, the most that keeps its file under 190 MiB
(`render.ceiling`: 16 Mbit/s up to a minute and a half, 8.4 at three minutes, 5.6 at four and a half), and is given
longer to arrive and to encode (`media.limit`) and its voice longer to come back from the cleaner (`voice.wait_for`).

A clips run's result names its clips by number and length, never by a word of the video:
`{ "clips": [{ "n", "file", "poster", "preview", "seconds", "bytes", "from", "to", "checks" }], "dropped": [{ "n", "stage", "why" }] }`.
The finished clips stay in the run's folder (`runs/<id>/out/`), and nothing else is there: a clip is made among
the working files and moved into `out/`, with its poster and its small copy, only once its check has passed. The
working files (`runs/<id>/work/`) are removed when the run ends, or at the next start for a run a restart cut short.
The control plane reads a run and its clips through the engine (the second and third doors of the Long to Shorts
workflow, `n8n-workflow.json`), never here.

A stage is asked for once, and only next: one asked before it is due is refused `out-of-order` (409), one of
another kind's plan `unknown-step` (400), and one of a run that has ended, or of a run not opened `stepped`, `ended`
and `not-stepped` (409). A gate waits ten minutes (600 s, `GATE_SECONDS`) for its stage: a run whose workflow stopped
asking, or was let go, fails there as `<stage>: abandoned`. Two stages wait two gates, 1200 s (since 0.16.0, `LONG_GATES`),
since their workflow asks a model for something first: the `pick` of an owner's file, whose chunks are heard before it
(1,004 s when every request takes its whole limit), and every `store`, before which the thumbnails are designed and painted
(724 s). The one longer wait is for an owner's file (below). A stepped run keeps its turn while it waits at a gate, so runs
are still worked one at a time and whole.

**A run stopped at a person's word (since 0.22.0, ADR-248).** `/cancel` ends a run that is still in the line at once, and
one under way at the next thing it does: its next gate, its next word on how far it is, or the wait it is in. An encode
is stopped where it is; a clip whose words are being read, or whose presenter is looked for, is finished first and no
other is begun. The run says `"stopping": true` until it has ended. It ends
`cancelled`, never `failed`, with no error and an empty result, and everything it made is removed: its clips, its scratch,
its owner's file. A clip kept before the stop is not handed out after it. The workflow's last wait is woken with
`"outcome": "cancelled", "ended": true`, and a stage asked for afterwards is refused `ended`. The word is kept with the
run, so a restart in between ends it `cancelled` too. Asking twice is one stop.

**Waiting for an owner's file (since 0.15.0).** The workflow of an `owner-file` run registers its waiting address at
`POST /v1/intake/<id>/wait` and waits at `File sent` while the file's stretches arrive at `POST /v1/intake/<id>`. With a
wait registered and the file not whole, the gate of `receive` allows 7200 s in all from the first wait
(`FILE_TOTAL_SECONDS`) and 1800 s with no new byte (`FILE_IDLE_SECONDS`), counted from that first wait or from the last
newly committed stretch, whichever came later. A later wait or a stretch sent again extends neither limit. With no wait
registered, or with the file whole and `receive` still to be asked for, the gate is the ordinary 600 s one, and a run not
asked for the stage in that time fails as `receive: abandoned`; a whole file gets those 600 s from the later of its
completion and the gate's opening. No other gate looks at the file, and a link's run waits for none.

A file out of time fails its run as `receive: file-late`, and while the workflow has not let the run go, the service
attempts to wake the newest `File sent` address it was given. After `/abandon` no terminal call is made, unless the
service restarts before that run has ended: the word is kept in memory only, so the restart calls the run's last wait,
which nobody waits at any more (ISSUES `W-279`). `File sent` is a two-hour wait on n8n's own clock, so n8n may reach its
hard deadline before it accepts that call. Once the file is whole the workflow asks for `receive` and waits at
`File checked`, a separate two-hour wait.

A run in line is not ended the moment its file's time is out: its bytes are refused at once, but it is classified, and
its file removed, only when the one worker reaches it. An active run waiting for its file still holds that one turn.
A stretch is answered `409 ended`, none of it kept, when its run has ended or been let go, or a registered wait's time is
out. `/wait` is answered the same for a run known to have ended or been let go, and for one in memory whose file is out of
time. An intake id the service does not know is still accepted, since a file may be sent before its run is.

**A stretch sent again (since 0.16.0).** The record (`about.json`) says where the next stretch goes, never the length of
what is on the disk. A stretch answered with an error, because its bytes or its record did not reach the disk, is sent again
as it was: it is written over itself, and the last one of a file is taken when its bytes are the ones the file holds
(`409 conflict` otherwise, nothing written).

**The file and a restart.** A run's file goes when the run ends, however it ends. The whole file of a run a restart cut short
goes at that restart (since 0.16.0), once the run's end is noted; a file whose run is not known to be over stays, and wakes
its wait if nothing has. A file never finished goes after two days (`UNFINISHED_SECONDS`).

**A file Google hands over (since 0.17.0).** A start whose input holds `"export": { "url", "pass" }`, beside
`"source": "owner-file"`, needs no upload either. The service asks that https address, the control plane's gateway, where
the one video lies (a form of `pass` and `shape=file`), and fetches those bytes alone from Google's storage
(`handover.py`, `far_archive.py`), from the moment the run is taken. Only the pass is in the start, since the engine keeps
what a start held: the archive's signed address is asked for, held in memory and written nowhere. How much is in is read at
`GET /v1/intake/<id>` as an upload's is, `File sent` wakes with `done` once the file is whole, and a stretch sent for such a
run is answered `409 conflict`. A fetch is given up after 6600 s (`FETCH_SECONDS`), ten minutes before its workflow stops
waiting. One that fails wakes `File sent` with `failed` and its word, and the run ends as `receive: <word>`. A restart starts
no fetch again: its run is over, as every run a restart cut short is.

**Captions spelled right (since 0.22.0, ADR-247).** The recogniser hears a word and writes it wrong. A workflow that hands
the words stage `"spell": { "url", "pass" }` has the service ask that https address, the control plane's gateway, about each
clip while its picture is still being worked on (a form of `pass`, `shape=spelling`, the clip's `sound` and its `lines`;
`spelling.py`). The answer says which lines changed; which words may change, and into what, is held by the gateway's own
code, and here a changed line takes the place of the heard one at the very times it was heard, or is left out when it is
not one line of text. Three clips are asked about at a time, and a clip's render waits for its own answer until 120 s after
its ask (`ASK_SECONDS`). A refusal, silence or an answer that cannot be read leaves the clip its captions as they were heard:
nothing here fails a run or drops a clip. `clips.json` says how many words were put right in each clip and how many
were left as heard, and the log says the same: never the words. A run handed no `spell` asks nobody.

**A ready sample (since 0.16.0).** A start whose input names one (`"ready": "<video id>"`, beside `"source": "owner-file"`)
needs no upload: the run is given the sample as its whole file before it is taken, by a hard link, so nothing is copied and
its `File sent` wait wakes at once. The sample is matched to `input.owner` like any other file. The run's end removes the
run's own name for the file and never the sample, and starting a known run again links nothing. A sample that is not here is
answered `410 no-sample`, and no run is started. The operator puts each one on the service's own volume, at
`/var/lib/uwu-media/ready/<video id>/file`: the same volume, since a hard link cannot leave it, and owned by the service's
user, 10001 (`Dockerfile`), or Linux may refuse the link (`fs.protected_hardlinks`), which is answered `no-sample` too with
the reason in the service's log. Write it there under another name and rename it once it is whole: a start links whatever
`file` is at that moment.

**What the file is held to.** The run's `input.owner` is `{ "fileSizeBytes", "durationMs" }`; either may be null, never
both. The dashboard takes the length from YouTube's `fileDetails.durationMs`, or, where there is none, from the listed
`contentDetails.duration` (whole seconds); the payload does not say which. A file passes with the very size, or with a
length no more than 1000 ms from `durationMs` (1000 ms included); anything else fails as
`receive: file-does-not-match`. This payload is the one 0.14.0 reads, so a newer dashboard can send it to a 0.14.0
server, but the longer wait for the upload needs 0.15.0.

**A stage asked for again (since 0.11.0, ADR-165).** An ask may name its try (`try`, 1 to `MOST_TRIES`, 6) and say
whether it is the workflow's last (`last`). Left out, an ask is the first try and the last, which is how 0.10.0's
workflow is still served. A stage worked through `Work.tried` whose work fails for a reason that may pass by itself,
when its ask said more tries follow, does not end the run: it wakes its wait with
`{ runId, step, outcome: "again", ended: false, error: "<plain-word>", try, findings: {} }`, stays `running`, and
waits at its gate, ten minutes at most, for the next try. On its last try the failure ends the run as any other
does. One stage is tried so today, `fetch-info`, and for one word, `youtube-asked-sign-in`: YouTube's check of the
server's address ("Sign in to confirm you're not a bot"), read from what yt-dlp said in that call and told apart
from a video that is private or not there (`video-unavailable`). How often to ask and how long to wait between are
the workflow's to say (its Recipe node).

A clip's small copy (`preview`, null when none was written) is the clip itself at half its size each way and
never over 1.3 Mbit/s, with a keyframe every second: a page plays that one, where the clip (60 MB and more)
stalled on an ordinary line. The clip's own encode writes it, from the same finished picture, and the clip's
check looks at the picture there; the clip's facts and its sound are always read from the clip.

A clip's sound is cut and mastered once, ahead of its render, on a thread of its own, and the encode takes it
ready. The section's voice is first handed to the cleaner, through the folder the two containers share
(`UWU_CLEAN_DIR`); the cleaned voice is used only when it comes back as long as its source and not one sample off
it. The cleaner runs another's program, so its answer is bounded before a byte of it is read: it is taken only
under a name a sound was left under, only when it is a file of its own (never a link, a folder or a pipe), and
only when it is no larger than the sound it answers. A cleaner that is not there, does not answer within five
minutes of being handed the sound or fails costs the clip its cleaning alone: it is mastered from the section's
own sound, and its checks say so (`voice-not-cleaned`).

A clips run reaches YouTube through `UWU_EGRESS_PROXY` alone. Its sections are fetched by ffmpeg, which yt-dlp
tells to check YouTube's certificate against certifi's bundle (ffmpeg checks none by default), from the facts
the run fetched once with the address of the video's page taken out: a section that fails is dropped, and the
page is not asked for again.

A section's file keeps the video's own timestamps (ffmpeg's `-copyts`), so its first timestamp is the second of
the video it begins at, and YouTube's words are placed by that (`clips/clock.py`): each stream begins at its own
seek point before the asked start, the sound up to ten seconds before it, and a file whose clock restarted
could not say how many. A section whose clock cannot be read is dropped (`no-clock`), never captioned by guess.
What each clip was made from stays in the run's folder as `clips.json`, in numbers and plain words: its moment,
the section asked for, the second its file began at, where its picture started, its frame and its check.

Without the key, every GET and POST but `GET /healthz` is answered 401 `{"error":"unauthorized"}`, whatever
its address: which addresses exist is not said.

What Python's `http.server` cannot take as a request it answers itself, before any key is read, with its own
HTML page: 400 for a request line it cannot read, 505 for HTTP/2 and later, 501 for any method but GET and
POST, 414 for a request line over 64 KiB, and 431 for a header line over 64 KiB or for 100 header lines or
more (a line's length counts its line end, and the blank line that ends the headers counts as one). A request
line that names no version, HTTP/0.9, or one `http.server` does not take is answered the HTTP/0.9 way, the
body alone with no status line; one over 64 KiB is never read, and its 414 has a status line. A connection
that sends a blank line, or nothing for ten seconds, or comes past the 32 served at once, is closed unanswered.

**The service reports** the run as the control plane's run event (`docs/api.md`), with `progress` inside:
the whole state of the stages every time, numbered. It is written to `runs/<id>/events.jsonl` under the
service's home, and sent signed to the control plane when `UWU_REPORT_URL` is set. Under a slow link only
the newest waiting event of each run is sent, and a run's last event is never displaced by another run's.
An event the control plane does not take is tried five times at once, then again on its own clock, every
five minutes at most, until it is taken or a newer event of its run replaces it: a run that ended while the
control plane was away reaches it once it is back. One it refuses for good (a wrong secret or address) is
not sent again. Either way the service's log says so, once for each run.

No ended run's folder is removed for how many there are: the newest 200 runs are kept in memory, an older one is
answered from its folder, and past 200 folders the log says so once. Their
bytes are kept under a ceiling (`UWU_KEPT_RUNS_MAX_GB`, a quarter of the disk unless set, so that two stacks on one disk
leave half of it), the oldest removed first,
a file two runs share counted once. Size alone never removes the newest ended run, nor one that ended less than
`UWU_KEPT_RUNS_MIN_DAYS` ago (30: a publication is scheduled at most 29 days ahead, and its clip is read from the
folder at its hour); when the ceiling cannot be met for that reason the log says so once. A run that waits or works
is never counted or removed. Under 5 GB of free disk what has aged out is removed, and a new run is then refused as
`no-room` (507).

What is kept, and what these settings would remove now, is one line, changing nothing:
`python3 -m uwu_media.kept /var/lib/uwu-media [<ceiling GB> [<days>]]` in the container; it ends with 3 when anything
would go. In a container of a service older than 0.19.0 the file is handed to its Python instead:
`docker exec -i uwu-media-media-1 python3 -I - /var/lib/uwu-media < uwu_media/kept.py`. An install takes this look
before it replaces the service and stops when anything would go, unless `UWU_KEPT_RUNS_AGREED=1`.
A run's result is written to `runs/<id>/result.json` as it ends, before its end is said, so a run that ended
before a restart is still answered at `GET /v1/runs/<id>`: read back from its folder (`run.json`, its log's
last event and `result.json`); a folder that cannot be read is not found. At a restart only the folders of
runs whose end was never noted are read; the runs it cut short are ended at once, their working files
removed, and their workflows woken while the service already listens.

**The service ends a run** by calling the workflow's waiting address with `{ runId, outcome, error, result }`.
The path of the address it was given is used, with its query when that is plain (n8n 2.x signs a waiting
address with `?signature=`), and only on `UWU_ENGINE_URL`: the host it was given never is. The call carries a
token signed with the shared key that expires in a minute (`uwu_media/token.py`), never the key: the engine
keeps that call's headers in its database.

A stepped run wakes each stage's own wait at the waiting address with the stage's name added to its path
(n8n's wait suffix), with `{ runId, step, outcome: "done", ended: false, findings }`: what the stage found in numbers
and plain words (the video's length and counts, the moments and their scores, each clip's facts as `clips.json`
keeps them). Its last stage wakes nothing of its own; the run's end wakes the wait of the stage it ended at, with
`step` and `ended: true` beside `{ runId, outcome, error, result }`. A run that was let go wakes nobody.

A report never carries what a run was asked for, a path, or a tool's own message: stage names from
`stages.json`, numbers, and an error as `<stage>: <plain-word>`.

## Settings

| Variable | Meaning |
|---|---|
| `UWU_MEDIA_KEY_FILE` | File holding the key shared with the engine (32 characters or more) |
| `UWU_ENGINE_URL` | The engine's address on the shared network, with no path |
| `UWU_MEDIA_HOME` | Where runs and this server's measurements are kept (default `/var/lib/uwu-media`) |
| `UWU_MEDIA_PORT` | Default `8080` |
| `UWU_REPORT_URL`, `UWU_REPORT_SECRET_FILE` | The control plane's run-event address for this connection and the file with its signing secret. Both or neither |
| `UWU_EGRESS_PROXY` | `http://host:port` of the address bought for this server (ADR-097), `http://` written in lowercase: ffmpeg passes any other spelling by, so the service refuses to start on one. A clips run reaches YouTube through it and nothing else; without it a clips run fails at its first stage (`no-egress`) |
| `UWU_KEPT_RUNS_MAX_GB` | The most GB ended runs keep, a whole number. Empty: a quarter of the disk that holds the service's home |
| `UWU_KEPT_RUNS_MIN_DAYS` | Days after its end before size alone may remove a run, 0 to 3650. Empty: 30 |
| `UWU_CLEAN_DIR` | The folder shared with the voice cleaner (default `/var/lib/uwu-clean`; `compose.yaml` gives both containers the same volume there). The cleaner reads `UWU_DEEP_FILTER` for its tool's path (default `/usr/local/bin/deep-filter`) |

## Tests

```bash
npm run media:test
```

The core needs nothing installed. The clips run's tests that need ffmpeg, numpy or OpenCV skip themselves
where those are missing, and one needs the YuNet model at `/srv/models/face_detection_yunet.onnx` (inside
the image). The install's tests (`tests/test_install.py`) run `install/install.sh` with bash, Git's on
Windows, in a folder of their own with stand-ins for docker, the engine and the tools only root may use; they
skip where there is no such bash.

**The contract test** runs the Long to Shorts workflow, as the install puts it into n8n, against this service's
own code. As root on an engine's server, with this folder and the workflow document copied there:

```bash
bash tests/contract/run.sh <this folder> <app/src/lib/templates/content-repost/n8n-workflow.json> [--keep | --down]
```

It starts a throwaway n8n of the image the server's engine runs (`UWU_CONTRACT_ENGINE_IMAGE` names another), on
its own network and on `127.0.0.1:5679` only; installs this folder into it with the real `install/install.sh` as
the stack `contract`; then puts in the service's place `tests/contract/stand_in.py`, which runs the service's own
API, engine and runs with kinds that make no media (each stage sleeps, `render` writes small files), and runs
`tests/contract/scenarios.py`: a run that succeeds, one that fails at its render, one whose workflow fails and so
lets it go, stages that end before their waits are reached, a burn, and a kind the service does not know, checked
from the doors to the line each clips run leaves in the engine's ledger (ADR-164) and to which executions n8n
keeps. It takes itself down when it ends; `--keep` leaves it up to be looked at through an SSH tunnel to
`127.0.0.1:5679`, and `--down` takes a kept one down. The server's own engine and service are never touched.

## Install on an engine's server (interim)

As root on the server, with this folder and the workflow document copied there:

```bash
UWU_EGRESS_PROXY=http://<host>:<port> bash install/install.sh <this folder> <app/src/lib/templates/content-repost/n8n-workflow.json>
python3 install/start-run.py check
python3 install/start-run.py clips <a YouTube link>
```

The first makes the two keys (once; `--new-keys` makes them afresh), builds and starts the service on the
engine's network, and puts the Long to Shorts workflow (named `Long-To-Shorts-Workflow` in n8n, id
`uwuContentRepost`) and its credentials into n8n: the media key and the resume key every time, the run key only while n8n holds none. An engine installed before 0.10.0 holds a second
workflow, "Content repost: runs and clips" (`uwuContentRepostClips`), at the paths the one workflow now answers;
n8n lets one published workflow hold a path, so the install unpublishes it first and leaves it in n8n until the
owner says it may be deleted. An import shuts a workflow's doors until the engine takes the publish up (about half
a minute in all on n8n 2.47.3), and a run started then is lost. So a workflow that says the same as the one the
engine has published is not imported again, and an edit saved in n8n's editor and never published stays as it is.
After a change the install ends only once the doors have answered nine looks in a row (longer than the 15 s n8n takes to read a publish), or says which of them
do not answer yet. A publish is checked by what n8n says once it has published, and when n8n says
the change applies only after a restart, the install says so: restart the engine when no run is in progress.
Whether it holds one is read from n8n's own words (the credential's id, or «No credentials found» on 2.47.3);
on any other answer the install stops before it gives n8n anything. An install given no `UWU_EGRESS_PROXY`,
`UWU_REPORT_URL`, `UWU_REPORT_SECRET_FILE`, `UWU_KEPT_RUNS_MAX_GB` or `UWU_KEPT_RUNS_MIN_DAYS` keeps the value the last `.env` held, written by an install or by
hand. The second starts a run the way the dashboard will and prints each report until the run ends. An install
given `UWU_ENGINE_CONTAINER` needs the same variable for the second.

The dashboard's "Set up" writes its own run key into n8n's run key credential (ADR-105), and an install run
again leaves it there. From then on `start-run.py`'s `run.key` no longer opens the doors: runs are started from
the dashboard. `--new-keys` puts `run.key` back into n8n in place of the dashboard's key, and the dashboard's
Set up is then needed again.
