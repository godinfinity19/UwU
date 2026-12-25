# Vault Runtime

The program a customer's server runs so that its flows can use functions of ours without holding any of our code's
secrets. A flow calls it on the server's own network. What can be done on the server is done there; what only the company
does is asked of one fixed address with the consumer's token. It is one image for both kinds of server.

## The functions

| Function | Placement | What leaves the server |
| --- | --- | --- |
| `vault://captions/lines` | local | Nothing. |
| `vault://media/moments` | hybrid | Only the caption lines wholly inside the window you ask about (their numbers, times and words, each cut to 200 characters) and the language tag. The rest of the captions stays. |
| `vault://media/analyze` | private | The lines you give it, and the language tag. |

All three are compiled into the image. A new function or a new version of one is a new image.

- `captions/lines` takes `{ "captions": "<SRT or WebVTT text>" }` and answers numbered timed lines, with how many cues
  were dropped, overlapped or put back in order.
- `media/moments` takes `{ "captions" | "lines", "from", "to", "language"? }`. The window is at most 240 seconds and 120
  lines. Each moment comes back with its times.
- `media/analyze` takes `{ "lines": [{ "n", "from", "to", "text" }], "language"? }`: at most 120 lines of at most 200
  characters, spanning at most 240 seconds.

## The calls

The program listens on port 8090. Everything but `GET /healthz` needs the header `x-uwu-vault-key` with the key made at
install.

- `GET /healthz` answers `{"ok":true}`.
- `GET /v1/functions` lists the functions, whether each is available now, and why not.
- `POST /v1/calls` takes exactly `{ "requestId", "fn", "version", "input" }`. `requestId` is 8 to 64 of letters, digits,
  `_` and `-`, and names one piece of work: send the same id again to ask about the same work, a new id for new work.

The answer is `{ "ok": true, "output", "charged", "replayed" }`, or `{ "ok": false, "why", "again", "waitSeconds"?,
"detail"? }`. `again` says what a repeat may look like: `same` (the same id), `new` (a new id), `no` (it would fail the
same way).

| why | status | again |
| --- | --- | --- |
| malformed, unknown-function | 400, 404 | no |
| unauthorized (wrong key), not-a-consumer | 401 | no |
| quota | 402 | same |
| no-right, revoked, expired, disabled | 403 | same |
| conflict | 409 | new |
| in-progress (wait 30 s), unresolved (wait 300 s) | 409 | same |
| forgotten | 410 | no |
| length | 411 | same |
| too-large, bad-input | 413, 422 | no |
| too-many (wait 60 s), busy (wait 5 s) | 429 | same |
| failed (wait 60 s), bad-output | 502 | new |
| unavailable (wait 30 s), not-connected | 503 | same |

The program already repeats what is worth repeating, within 150 seconds in all. A later try that needs a new id takes one
made from your `requestId` and the number of the try, so a restart or a repeat walks the same chain, finds what the
company already recorded and is charged once. That is why the program stores nothing: no disk, no database.

Set your HTTP client's time limit to 180 seconds or more.

## Limits

- A body of at most 2 MB, with at most 120000 commas and opening brackets outside its strings.
- 8 calls at work at once (more are answered `busy`), 32 connections.
- 15 seconds to send a whole request, 5 seconds of silence.
- An answer from the company of at most 64 KB.
- Memory: the container is capped at 512 MB. Measured: about 4 MB at rest, a peak near 210 to 290 MB under eight
  callers with the largest inputs, under 20 MB after.

## Install on a server of your own

You need Docker with Compose, `openssl`, `curl`, the n8n engine's Docker network, and the folder `runtime/` of this
repository (the image is built from it). As root:

```sh
runtime/vault/deploy/install.sh runtime https://<the company's address> < token.txt
```

The token is read from standard input, never from an argument. Without one, or without an address, only
`captions/lines` works. Running it again keeps the key, takes a new token if you give one and rebuilds the image. The
files are in `/opt/uwu/vault` (`UWU_VAULT_HOME`): `secrets/inner.key` and `secrets/token`, mode 400, owned by uid 10002.
The other settings and their defaults are at the top of the script. Behind a proxy that signs with its own certificate,
leave a `compose.override.yaml` in that folder that hands the build the proxy and the certificate (see
`tests/rehearsal/run.sh`).

Then import `examples/moments.n8n.json` into n8n, make a Header Auth credential named `x-uwu-vault-key` with the value of
`secrets/inner.key`, and pick it in the flow's call step. The flow is a starting point: replace its second step with your
captions and its sink with what you do with the moments.

## On our own server, beside customer zero's engine

Three more scripts stand beside the installer, run there as root. The folder they are run from stays where it is: the
image is built from it (`UWU_VAULT_SOURCE` in the program's `.env`).

- `deploy/engine.sh <its public host>` names the engine's container and every network it stands on. The installer is given
  the one its media service stands on too (`UWU_ENGINE_NETWORK`), never the tunnel's.
- `deploy/ask.sh <that container> here` asks the program from inside the engine, as a flow does, for what it does by
  itself. `company` makes one paid call through the company's door, then asks for the same one again.
- `deploy/consumer.sh issue <the engine's address> <the folder runtime/>` gives the program its credential with the company
  and the right to call `media/analyze`. Nobody sees the credential: the database, on the same server, is given its
  digest alone. `revoke <the consumer's id>` takes it back, and its rows stay.

## On a server we manage

The same image, started by Rust Agent beside the engine. That wiring is not part of this folder yet.

## When the company's door is shut

Local work carries on. A function that needs the company answers `unavailable` (the same id may be sent later) or
`not-connected` (there is no address or no token). After three calls that get no answer, the program stops trying for 30
seconds and then looks once. A token the company refuses is not sent again until the token file changes or 10 minutes
pass. Changing the token file needs no restart.

## The log

One JSON line a call: moment, function, version, outcome, milliseconds, tries. Never an input, an answer, a token, the key
or your `requestId`.

## Removing it

```sh
cd /opt/uwu/vault && docker compose --project-name uwu-vault down
docker image rm uwu-vault:0.1.0
rm -r /opt/uwu/vault
```

Then ask the company to revoke the consumer's token.

## Tests

`cargo test -p uwu-vault` plays the company with a stand-in door. `npm run deploy:test` (in `app/`) holds the installer
and `consumer.sh`. `tests/rehearsal/run.sh` (root, Docker) installs the program beside a throwaway n8n, runs the example
flow with the door open and shut, and prints what it measured.
