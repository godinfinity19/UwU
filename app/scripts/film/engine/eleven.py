"""The film scripts' one door to ElevenLabs: a POST that saves the audio and says what it cost.

The key is never written to a file or a command line. It comes from ELEVENLABS_API_KEY when that is
set (a laptop) and reaches curl through stdin; when it is not set, the network is expected to add
the header (the cloud sandbox's proxy does).
"""
import json
import os
import subprocess

API = "https://api.elevenlabs.io/v1"


def post(path, body, out, timeout_s=120):
    """POSTs `body` as JSON to API + `path` and writes the answer to `out`.

    Returns (HTTP status, credits charged). A failed call leaves the error's body in `out`."""
    key = os.environ.get("ELEVENLABS_API_KEY")
    config = f'header = "xi-api-key: {key}"\n' if key else ""
    r = subprocess.run(["curl", "--config", "-", "-sS", "-m", str(timeout_s), "-D", "-", "-o", str(out), "-X", "POST",
                        API + path, "-H", "Content-Type: application/json", "-d", json.dumps(body)],
                       input=config, capture_output=True, text=True)
    lines = r.stdout.splitlines()
    status = next((int(l.split()[1]) for l in reversed(lines) if l.startswith("HTTP/")), 0)
    cost = next((l.split(":", 1)[1].strip() for l in lines if l.lower().startswith("character-cost")), "0")
    if not status:
        raise RuntimeError(f"ElevenLabs unreachable: {r.stderr.strip()[:200]}")
    return status, int(cost) if cost.isdigit() else 0
