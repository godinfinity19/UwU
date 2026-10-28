"""Which door to Google's image and video models opens from this machine, and if one is shut, why.

Two doors, each tried with free calls that generate nothing:
  AI Studio  the Gemini API (generativelanguage.googleapis.com) with an AI Studio key, which a
             network secret adds as `x-goog-api-key` (or GEMINI_API_KEY, on a laptop).
  Vertex     Vertex AI, renamed Gemini Enterprise Agent Platform in 2026 (aiplatform.googleapis.com),
             with a service-account key that a network secret of type "GCP access token" turns into
             a bearer token. It needs the project id, which is not a secret.

    python app/scripts/film/engine/google_check.py [--project PROJECT_ID]

No key is printed or written: the AI Studio key reaches curl through stdin, as in eleven.py.
"""
import argparse
import json
import os
import re
import subprocess
import sys

STUDIO = "https://generativelanguage.googleapis.com/v1beta"
VERTEX = "https://aiplatform.googleapis.com/v1"
VERTEX_REGIONAL = "https://us-central1-aiplatform.googleapis.com/v1beta1"
MEDIA_WORDS = ("image", "banana", "veo", "omni")
# Ids the docs and third-party listings give for the image models on Vertex; countTokens says which exist.
VERTEX_IMAGE_MODELS = ("gemini-nano-banana-2.1", "gemini-3-pro-image", "gemini-3-pro-image-preview",
                       "gemini-3.1-flash-image", "gemini-3.1-flash-image-preview")
VERTEX_VIDEO_MODELS = ("veo-3.1-generate-001", "veo-3.1-fast-generate-001", "gemini-omni-1.1-flash")
ONE_WORD = {"contents": [{"role": "user", "parts": [{"text": "hello"}]}]}

# Each rule: (door or None for both, HTTP status, words that must all appear in the error, what to do).
RULES = [
    ("studio", 403, ("unregistered callers",),
     "No key arrived. Add the network secret, with its host exactly generativelanguage.googleapis.com."),
    ("studio", 401, ("oauth 2",),
     "The key arrived as 'Authorization: Bearer'. In the secret, rename the header to x-goog-api-key and clear the prefix."),
    ("studio", 400, ("api key not valid",),
     "Google rejects the key: the value is wrong, or 'Bearer' is still in front of it (clear the prefix)."),
    (None, 403, ("service_disabled",), "The API is switched off in the key's project. Enable it, wait a minute, run again."),
    (None, 403, ("api_key_service_blocked",),
     "The key is restricted to other APIs. Restrict it to the Generative Language API (the Gemini API)."),
    (None, 403, ("billing",), "Billing is off for this project. Link a billing account to it."),
    ("vertex", 401, (),
     "No token arrived. The secret's type must be 'GCP access token (with Service Account Key)' and its allowed "
     "websites must list this host."),
    ("vertex", 403, ("permission",),
     "The service account lacks permission here, or the project id is wrong. Grant it Vertex AI User "
     "(roles/aiplatform.user) on this project."),
    ("vertex", 404, ("publisher model",), "Vertex knows none of these model ids: they have changed, send this line to Claude."),
    ("vertex", 404, (), "This project id does not exist or the service account cannot see it."),
    (None, 502, ("injection failed",),
     "The proxy could not turn the service-account key into a token: paste the whole JSON file again."),
    (None, 429, (), "Quota or rate limit. On the free tier image models allow no requests: set up billing."),
]


def call(url, body=None, key=None, timeout_s=30):
    """GETs `url`, or POSTs `body` as JSON. Returns (HTTP status, body text); status 0 means no answer."""
    config = f'header = "x-goog-api-key: {key}"\n' if key else ""
    args = ["curl", "--config", "-", "-sS", "-m", str(timeout_s), "-w", "\n%{http_code}", url]
    if body is not None:
        args += ["-X", "POST", "-H", "Content-Type: application/json", "-d", json.dumps(body)]
    r = subprocess.run(args, input=config, capture_output=True, text=True)
    text, _, code = r.stdout.rpartition("\n")
    return (int(code) if code.isdigit() else 0), (text or r.stderr.strip())


def error_of(body):
    """Google's error as (status word, reason code, message); a body that is not one comes back as the message."""
    try:
        err = json.loads(body).get("error", {})
    except (ValueError, AttributeError):
        return "", "", body[:200]
    if not isinstance(err, dict):
        return "", "", str(err)[:200]
    reasons = [d.get("reason", "") for d in err.get("details", []) if isinstance(d, dict)]
    return err.get("status", ""), next((r for r in reasons if r), ""), err.get("message", "")


def diagnose(door, status, body):
    """One line saying what an answer means for `door` ('studio' or 'vertex') and what to do about it."""
    if status == 200:
        return "works"
    if status == 0:
        return f"no answer from Google: {body[:160]}"
    word, reason, message = error_of(body)
    text = f"{word} {reason} {message} {body if not message else ''}".lower()
    for rule_door, rule_status, words, advice in RULES:
        if rule_door in (None, door) and rule_status == status and all(w in text for w in words):
            link = re.search(r"https://console\.(?:developers|cloud)\.google\.com/\S+", message)
            return advice + (f" ({link.group(0).rstrip('.')})" if link else "")
    return f"HTTP {status}: {message or body[:200]}"


def check_studio():
    """Lists the Gemini API's models; returns (works, what was found)."""
    key = os.environ.get("GEMINI_API_KEY")
    status, body = call(f"{STUDIO}/models?pageSize=1000", key=key)
    if status != 200:
        return False, diagnose("studio", status, body)
    names = [m.get("name", "").split("/", 1)[-1] for m in json.loads(body).get("models", [])]
    media = [n for n in names if any(w in n for w in MEDIA_WORDS)]
    return True, (f"works through {'GEMINI_API_KEY' if key else 'the network secret'}; "
                  f"image and video models: {', '.join(media) or 'none listed'}")


def check_vertex(project):
    """Asks Vertex to count one word's tokens on each image model and to describe each video model."""
    if not project:
        return False, "no project id: pass --project or set GOOGLE_CLOUD_PROJECT"
    found, problems = [], []
    for model in VERTEX_IMAGE_MODELS:
        status, body = call(f"{VERTEX}/projects/{project}/locations/global/publishers/google/models/{model}:countTokens",
                            body=ONE_WORD)
        (found if status == 200 else problems).append(model if status == 200 else (status, body))
    for model in VERTEX_VIDEO_MODELS:
        status, body = call(f"{VERTEX_REGIONAL}/publishers/google/models/{model}")
        (found if status == 200 else problems).append(model if status == 200 else (status, body))
    if found:
        return True, f"works through the network secret; models that answered: {', '.join(found)}"
    blocking = next((p for p in problems if p[0] != 404), problems[0])
    return False, diagnose("vertex", *blocking)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", default=os.environ.get("GOOGLE_CLOUD_PROJECT"))
    args = parser.parse_args()
    results = [("AI Studio", check_studio()), ("Vertex", check_vertex(args.project))]
    for name, (works, line) in results:
        print(f"{name:10} {'OK  ' if works else 'NO  '} {line}")
    return 0 if any(works for _, (works, _) in results) else 1


if __name__ == "__main__":
    sys.exit(main())
