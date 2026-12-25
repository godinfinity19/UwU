#!/usr/bin/env python3
"""A customer's work on the engine of a rehearsal, asked for and looked at through n8n's own doors: what a release waits
for, and what becomes of it when one does not. n8n keeps a step that waits for less than 65 seconds in its process, as it
keeps one that works, and says `running`; a longer wait it keeps in its database, and says `waiting`.

USAGE  python3 work.py ready                  once: n8n's owner, a key to its API, and a workflow behind a webhook
       python3 work.py begin <seconds>...     starts a run of up to three steps that last so long, and prints its id
       python3 work.py stand <id>             how n8n says it stands: running, waiting, success, crashed
"""

import json
import pathlib
import secrets
import sys
import time
import urllib.request

ENGINE = "http://127.0.0.1:5678"
KEY = pathlib.Path(__file__).parent / "engine-api.key"
SCOPES = ["workflow:create", "workflow:activate", "execution:read", "execution:list"]
STEPS = 3
OPENS_WITHIN_S = 30


def ask(path: str, body: dict | None = None, headers: dict[str, str] | None = None) -> tuple[dict, str]:
    """What the engine answers, and the cookies it sets."""
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(ENGINE + path, data, {"content-type": "application/json"} | (headers or {}))
    with urllib.request.urlopen(request, timeout=30) as answer:
        said = answer.read()
        cookies = "; ".join(cookie.split(";")[0] for cookie in answer.headers.get_all("set-cookie") or [])
        return json.loads(said or b"{}"), cookies


def api(path: str, body: dict | None = None) -> dict:
    return ask(f"/api/v1{path}", body, {"x-n8n-api-key": KEY.read_text()})[0]


def workflow() -> dict:
    asked = {
        "name": "Asked",
        "type": "n8n-nodes-base.webhook",
        "typeVersion": 2,
        "position": [0, 0],
        "webhookId": "uwu-rehearsal",
        "parameters": {"httpMethod": "POST", "path": "work", "responseMode": "onReceived", "options": {}},
    }
    steps = [
        {
            "name": f"Step {step + 1}",
            "type": "n8n-nodes-base.wait",
            "typeVersion": 1.1,
            "position": [200 * (step + 1), 0],
            "webhookId": f"uwu-rehearsal-{step}",
            "parameters": {
                "resume": "timeInterval",
                "unit": "seconds",
                "amount": f"={{{{ $('Asked').first().json.body.seconds[{step}] ?? 0 }}}}",
            },
        }
        for step in range(STEPS)
    ]
    names = [node["name"] for node in (asked, *steps)]
    return {
        "name": "A rehearsal's work",
        "nodes": [asked, *steps],
        "connections": {
            before: {"main": [[{"node": after, "type": "main", "index": 0}]]} for before, after in zip(names, names[1:])
        },
        "settings": {"executionOrder": "v1", "saveDataSuccessExecution": "all", "saveDataErrorExecution": "all"},
    }


def ready() -> None:
    owner = {
        "email": "owner@example.test",
        "firstName": "A",
        "lastName": "Rehearsal",
        "password": f"A1{secrets.token_hex(12)}",
    }
    _, cookie = ask("/rest/owner/setup", owner)
    made, _ = ask("/rest/api-keys", {"label": "rehearsal", "expiresAt": None, "scopes": SCOPES}, {"cookie": cookie})
    KEY.touch(mode=0o600)
    KEY.write_text(made["data"]["rawApiKey"])
    kept = api("/workflows", workflow())
    api(f"/workflows/{kept['id']}/activate", {})


def begin(seconds: list[int]) -> str:
    """The id of the run: the newest one there is, once there is one more than before."""
    before = newest()
    for _ in range(OPENS_WITHIN_S):
        try:
            ask("/webhook/work", {"seconds": seconds})
            break
        except urllib.error.HTTPError as refused:
            # a workflow's door opens a moment after n8n says that it is active, and until then is not there
            if refused.code != 404:
                raise
            time.sleep(1)
    while (begun := newest()) == before:
        time.sleep(0.2)
    return begun


def newest() -> str:
    """The run that began last, whatever became of it: n8n leaves out the ones under way unless asked for them."""
    runs = [run for status in ("", "running", "waiting") for run in under(status)]
    return max((str(run["id"]) for run in runs), key=int, default="0")


def under(status: str) -> list[dict]:
    return api(f"/executions?limit=20{f'&status={status}' if status else ''}")["data"]


def main() -> None:
    what, *said = sys.argv[1:]
    if what == "ready":
        ready()
    elif what == "begin":
        print(begin([int(seconds) for seconds in said]))
    elif what == "stand":
        print(api(f"/executions/{said[0]}")["status"])
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
