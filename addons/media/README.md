# The media service

The add-on that does a run's heavy media work on the engine's own server (ADR-098). The engine's workflow
starts a run here and waits; this service works the run's stages one at a time, says how far it is, and
wakes the workflow when the run has ended.

It is installed only on a server whose workflows need it. It holds no customer credential, publishes no
port, and uses Python's standard library and ffmpeg and nothing else.

## What is here

| Path | What it is |
|---|---|
| `uwu_media/progress.py` | A run's stages and the reports about them: the producer's half of the progress contract |
| `uwu_media/runs.py` | Taking runs and working them, one at a time; ending a run that a restart cut short |
| `uwu_media/reporting.py` | Where events go: a log in the run's folder, and signed to the control plane, newest first |
| `uwu_media/engine.py` · `token.py` | Waking the waiting workflow, on the engine's own address only, with a token that expires |
| `uwu_media/api.py` | The three addresses the engine may call |
| `uwu_media/kinds/` | The kinds of run. `check` is the server check; a real stage of `content-repost` arrives here |
| `stages.json` | The names a stage may have, per kind: the list this service and the control plane both read |
| `Dockerfile`, `compose.yaml` | The image and how it sits beside an engine |
| `install/` | The operator's interim install and run tools (ISSUES `INF-13`) |

## The contract

**The engine starts a run** with the shared key in `x-uwu-media-key`:

```
POST /v1/runs   { "kind": "check", "run": { "id", "workflowId", "workflowName", "resumeUrl" }, "input": {} }
  202  { "runId", "status", "stages": ["tools", ...] }      the same run id again answers 200 and starts nothing
GET  /v1/runs/<id>                                          where the run is
GET  /healthz                                               no key; says only that the service is up
```

**The service reports** the run as the control plane's run event (`docs/api.md`), with `progress` inside:
the whole state of the stages every time, numbered. It is written to `runs/<id>/events.jsonl` under the
service's home, and sent signed to the control plane when `UWU_REPORT_URL` is set. Under a slow link only
the newest waiting event of each run is sent, and a run's last event is never displaced by another run's.

**The service ends a run** by calling the workflow's waiting address with `{ runId, outcome, error, result }`.
Only the path of the address it was given is used, and only on `UWU_ENGINE_URL`. The call carries a token
signed with the shared key that expires in a minute (`uwu_media/token.py`), never the key: the engine keeps
that call's headers in its database.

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

## Tests

```bash
npm run media:test
```

Standard library only, so nothing is installed first. One test runs a real, two-second server check and
skips itself where ffmpeg is not installed.

## Install on an engine's server (interim)

As root on the server, with this folder and the workflow document copied there:

```bash
bash install/install.sh <this folder> <app/src/lib/templates/content-repost/n8n-workflow.json>
python3 install/start-run.py check
```

The first makes the two keys (once; `--new-keys` makes them afresh), builds and starts the service on the
engine's network, and puts the workflow and its three credentials into n8n. The second starts a run the way the dashboard will and prints
each report until the run ends.
