# The app on our own server

The build the Worker runs, once more, as one container behind Cloudflare. The Worker's setting `API_HOME` decides who
answers: with `ovh` it signs each request and sends it here through a tunnel, with `worker` it answers by itself. That
way back takes a minute, and nothing on this server is touched by it. No port of the machine is open.

| File | What it does |
| --- | --- |
| `install.sh` | Puts a release in place and swaps to it. `--back`: the release before. `--again`: this one, for settings that changed. |
| `compose.yaml`, `Dockerfile` | The container: Node and nothing else, read-only, an ordinary user. A release is a folder beside it. |
| `run.sh` | The container's first process: starts the app, passes a stop on to it, says in one line why it ended. |
| `health.sh` | Asked every five seconds in the container: does the app answer, is its door open. Ends an app that hangs. |
| `settings.names` | The sealed settings the app is given. Nothing else in `/etc/uwu-secrets` is. |
| `keep-settings.sh` | Takes a folder with a file a setting and seals each value to this machine. |
| `hand-settings.sh`, `units/` | Open the settings into memory for the container: at every swap, and after a restart of the machine. |
| `ask-door.sh` | Asks this server's door from outside, as the site will, before the site is sent here. |
| `measure-summary.sh` | What the summary's cache would save here: see "The summary's cache". |
| `settings.env.example`, `names.env.example` | This server's own plain settings; and the names of a second install. |
| `tests/` | The scripts with stand-ins (`npm run deploy:test` in `app/`), and `rehearse.sh`, all of it on real containers. |

Run as root on a Linux with Docker (Compose v2), systemd and a clock that is kept in step. The database stack
(`../database/stack`) is up first.

## The first time

1. This folder at `/opt/uwu/app`, without `tests/`. Copy `settings.env.example` to `settings.env` and read it through.
2. The secrets: a folder in `/run`, readable by root only (`install -d -m 0700 /run/handed`), with one file for each
   setting of `settings.names` that has a value, named as the setting and holding the value and nothing else. Then
   `./keep-settings.sh /run/handed`, which removes that folder once each value is sealed and has been read back.
3. `./install.sh uwu-app-<commit>.tar.gz`, with its `.sha256` beside it: the artifact `uwu-app-release-…` of a Deploy,
   kept there for three days. It names every setting that has no value here, and says the line that turns on the unit
   for a restart of the machine. Run that line.
4. The tunnel's connector joins the network `uwu_app_door`, which step 3 made, and sends `origin.uwumat9.com` to
   `http://uwu-app:8080`.
5. `./ask-door.sh https://origin.uwumat9.com` asks that door from outside, as the site will: whoever comes without a
   signature is refused, and signed pages and a large body come through. It says each answer and how long two pages take,
   and ends with 0 when all of them are right. Nothing goes on before that.
6. The way back, tried before anybody depends on it: the Switch workflow with `API_HOME`, `ovh` and the box `drill`. Once
   `https://dashboard.uwumat9.com/api/health` says `servedBy: ovh`, the app is taken off its door
   (`docker network disconnect uwu_app_door <container>`); once it says `worker` again, some four minutes later, the app
   is put back (`docker network connect --alias uwu-app --alias uwu-app-front uwu_app_door <container>`). The run is green
   only when nobody answered here and the Worker came back by itself. Meanwhile whoever is on the dashboard sees "back in
   a few minutes", and what watches this server mails about it unless it is told first.
7. `API_HOME` through the Switch workflow, which asks this server first and sends it a large body from each host: when one
   does not come whole, or the release here is older than that question, it says so and changes nothing.
8. A real browser on the live dashboard, before the switch and again in the first minute after it: the sign-in page and a
   page behind it, both languages, every script and style answered with 200. The tool looks once **before**, so that a
   fault of its own shows while nothing has moved (`ME-404`). One finding that was not there before: `API_HOME=worker`,
   about a minute and a half, and nothing written since is lost.

## A new release

`install.sh` starts it beside the one that runs, where nobody can reach it. It is put at the door once it says its own
commit and that the database answers, within 90 seconds; then the old one is asked to stop and has five minutes to finish
what it has. When it does not answer so, or the line of whoever typed drops, it is taken away and the old one runs on; the
log of a refused one stays in `refused.log`. For the time of a swap both are in memory.

A Deploy does not put its release here. The Worker and this server may stand a release apart: a page finds its files
wherever it came from, here for one release back as well.

## The summary's cache

`settings.env` leaves `STATUS_CACHE_URL` empty: the dashboard reads its summary from the database. Before it is turned
on, `./measure-summary.sh` (200 rounds; `./measure-summary.sh 500` for more) asks the running app's container for the
summary of the organization with the newest run, by turns with no cache, on a miss and on a hit, and says the middle,
the 95th and the slowest of each in milliseconds. The cache earns its place when a hit is at least 30 % faster than no
cache at p50 and a miss costs at most 20 % more at p95. It ends every key it wrote and prints no key, address or row.

It earned its place on our server on 2026-12-26, three times of three (ISSUES `W-331`). To turn it on:
`STATUS_CACHE_URL=redis://uwu@redis:6379` in `settings.env`, then `./install.sh --again` (about 12 seconds), as a step
of its own, so that a fault says whose it is. The line emptied and `--again` turn it off, and nothing is lost: a kept
summary lives 20 seconds at the most, and the page reads the database whenever Redis does not answer.

## A setting on two sides

The Worker keeps settings of its own, and whoever answers reads his own. So a door or a limit of `settings.names` that
was set here alone (`VAULT_CALL_DOOR`, `OPS_AGENT_DOOR`, `OPS_START_FENCE`, `X_POST_LIMITS`) is off while `API_HOME`
says `worker`, the Worker's minute included, and on again once it says `ovh`. What has to hold through a way back is
given to both.

## The vault key

The Worker signs what it sends with `TOKEN_ENCRYPTION_KEY`, and this server checks it with its own. Changed on one side
alone, every request here is refused and everybody sees "back in a few minutes". So it is turned on the Worker alone:

1. `API_HOME=worker`.
2. The turn itself, steps 1 to 3 of `app/src/lib/crypto/rotate.ts`: the old value as `TOKEN_ENCRYPTION_KEY_PREVIOUS`, the
   new one as `TOKEN_ENCRYPTION_KEY`, and every stored secret sealed again from `/platform`.
3. Both values here: a file each in such a folder and `./keep-settings.sh`, as in "The first time", 2, then
   `./install.sh --again`.
4. `API_HOME=ovh`.
5. The previous key away on both sides: the Worker's secret, and here
   `rm /etc/uwu-secrets/TOKEN_ENCRYPTION_KEY_PREVIOUS` and `./install.sh --again`.

The clock belongs to this too: what the Worker signed is good for a minute, so a server whose clock is further off than
that refuses everybody. `install.sh` takes no release while the machine says its clock is not in step.

## What it does by itself

- **It ends, or is killed:** Docker starts it again, in about a second. The last line before that says why, also when it
  was for its memory: `uwu-app: ended with code …`.
- **It hangs:** after two minutes without any answer the health check ends it, says so in its log, and Docker starts it
  again.
- **Many ask at once:** eight pages are drawn at a time, at most three of them for one session, and beside them four that
  browsers fetch ahead of a press. The rest wait in line for up to twenty seconds. Whoever finds the line full, or waits
  longer, sees "back in a few minutes", or as a program 503 with `Retry-After`, and `docker logs` says so.
- **Many send large bodies at once:** the front takes each in whole, and gives the app only as many as it has room for:
  seven stretches of files at a time, three of one session, and twenty sounds of long videos, each until its engine has
  it or it is heard. What came whole waits up to three minutes for that; the rest are told as above, and an upload that
  is told so goes on by itself. That may come to one person who sends four files at once to a slow engine: a session has
  room for three stretches at the front as well. A body that does not say how long it is (411), or is longer than its
  door in the app takes (413: a sound 4.5 MiB, a stretch 8, any other 2), is refused before any of it comes, and
  `docker logs` says so. So is one of any size whose `content-type` is longer than 128 letters (400): the longest honest
  one has some 116, and a form is looked through for the words its type names, which takes seconds once they are long.
- **Somebody sends next to nothing:** what brings less than 16 KiB a second, or is not whole after three minutes, is ended.
  A page whose connection is slow sends its file in smaller stretches. How many it takes to hold others up all the same is
  under "What it does not cover".
- **Never in either line:** what says it is 64 KiB or less (a sign-in, a press, a report of an engine), a clip on its way
  to somebody, and the Worker's own minute.
- **Somebody types an address inside a network, or a name that leads to one:** nothing is sent there. Only the hosts in
  `UWU_INSIDE_HOSTS` (`settings.env`) may stand there. Every name, also these, is asked of the name server and never looked
  up in the container's hosts file, so a line of `extra_hosts` is not found. A name nobody answers for holds its own request
  for ten seconds and nobody else's.
- **The database or Redis is away, or comes later than the app:** it stays up, says `databaseAnswers: false` at
  `/api/health`, and finds them once they are there.
- **The machine starts again:** the unit opens the settings before Docker starts, and nothing waits for the database.
- **It is asked to stop:** it takes nobody new and finishes what runs, a publication above all, for five minutes at the
  most.

`docker logs` holds 50 MB of what it said, and a kind of refusal at the door is told once in ten minutes.

## What it takes

The container may hold 1.5 GB, and while a swap goes on there are two of them. The most that any run of
`tests/rehearse.sh` saw, on four cores that others used too:

| What goes on | Held at the most |
| --- | --- |
| Nobody, after a start | 145 MiB |
| Forty people side by side on the fullest pages, for a minute | 284 MiB |
| Three hundred writes of two megabytes at once | 264 MiB |
| As many files as it takes at a time, for engines that are slow to take them | 600 MiB |
| The sounds of six hours of video, sent at once | 614 MiB |
| The same beside sixteen stretches of files | 978 MiB |
| Every room of the front full: eighty sounds, twenty-eight stretches, two hundred writes | 1148 MiB |
| A clip of 200 MiB to a slow reader | 52 MiB beside the rest |

384 MB of it may be heap, and no more than 150 were ever in use there. A large body stands outside the heap once at the
front and six to eight times in the app, so the front's rooms (`app/origin/rooms.ts`) and the container's limit are moved
together or not at all: `app/origin/container.test.ts` holds one to the other.

## What it does not cover

Whoever means harm can still fill one of the front's rooms, with bodies that say their length and bring the 16 KiB a second
they must. Each is over after three minutes at the most, and its room goes to whoever waits then. Pages, clips, sign-ins
and all that is small never wait for them.

A long video suffers before the sounds' room is full: its engine sends every ten minutes of it at once, and one sound that
finds no room fails the run. One address that holds 28 slow bodies leaves room for some 25 sounds, so a video past four
hours fails beside it.

| Room | One address holds | Two | It is full with | Who is told to come back meanwhile |
| --- | --- | --- | --- | --- |
| Sounds, 140 MiB | 126 | all of it | 31 bodies from two addresses, 4 Mbit/s | An engine whose video is heard: n8n does not ask again |
| Files, 96 MiB | 32 | 64 | 12 from three, 1.6 Mbit/s | An upload, which goes on by itself |
| Other large bodies, 32 MiB | 10 | 20 | 16 from four, 2.1 Mbit/s | A press that carries a picture |

What is small, and what a page reads by itself (`/api/…`), has no bound here but the limits of its own door.

## A second install on the same server

A folder of its own with a `names.env` (its example says each name) and its own `settings.env`, which also gives
`APP_URL`, `DASHBOARD_URL`, `COOKIE_DOMAIN` and `SENTRY_DSN`: a release brings production's. Its door is its own network,
and a connector that stands on the doors of two asks for `http://<UWU_PROJECT>-front:8080`, since both answer to
`uwu-app`.

## What the scripts take away

Never a volume, an image, or anything they did not make.

- `install.sh`: releases older than the one before this, from `releases/`; at the next swap, the container that was
  stopped at this one, with its log; a new container that was refused. `refused.log` holds the last refusal only.
- `keep-settings.sh`: the folder it was given, once every value in it is sealed and read back. A value given again takes
  the place of the one before.
- `hand-settings.sh`: the opened settings in memory, which it writes anew.

## Rehearsal

`tests/rehearse.sh` builds the whole road on one machine, without a way out: a Worker of the same build, a stand-in for
the tunnel, this folder's scripts and container, and a database stack that is up already. Its head says what it needs.
