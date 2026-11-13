"""Telling the engine that a run has ended.

The engine's workflow waits at an address it made for that one run and gave us when it started the run.
We never call the address as given: its path is taken, which must be the engine's waiting path, and its
query when that query is plain (n8n 2.x signs a waiting address with `?signature=`, and refuses one
without it); both are called on the engine's own address from our settings. So nothing a caller sends
can point this service at another host. And the shared key is never sent: the engine keeps the headers
of that call in its database, so the call carries a token signed with the key that expires in a minute
(`token.py`).
"""

from __future__ import annotations

import json
import re
import time
from typing import Callable
from urllib.parse import urlsplit

from .reporting import Post, post
from .token import bearer

KEY_HEADER = 'x-uwu-media-key'
"""The header the engine sends this service its key in. It is sent to us, on the shared network, and never stored."""
RESUME_PURPOSE = 'resume'
WAITING_PATH = re.compile(r'^/webhook-waiting/[A-Za-z0-9_-]{1,64}(/[A-Za-z0-9_-]{1,64})?$')
PLAIN_QUERY = re.compile(r'^[A-Za-z0-9._~=&%+-]{0,512}$')
"""What the engine's own signature looks like. Anything else in a query is not passed on."""
RESUME_WAITS_SECONDS = (0, 1, 2, 3, 5, 8, 13, 21)
"""A run may end before its workflow has reached the wait: the engine says so, and we ask again."""


class ResumeError(Exception):
    """The address to resume at is not one of the engine's waiting addresses."""


def resume_target(engine_url: str, resume_url: str) -> str:
    """The engine's own address joined to the path of the address it gave, and to its query when that is plain."""
    parts = urlsplit(resume_url)
    if not WAITING_PATH.match(parts.path) or not PLAIN_QUERY.match(parts.query):
        raise ResumeError('not a waiting address')
    query = f'?{parts.query}' if parts.query else ''
    return f'{engine_url}{parts.path}{query}'


def resume(
    engine_url: str,
    resume_url: str,
    key: str,
    summary: dict[str, object],
    send: Post = post,
    sleep: Callable[[float], None] = time.sleep,
) -> bool:
    """Wake the waiting workflow with the run's summary. False when the engine never took it."""
    target = resume_target(engine_url, resume_url)
    body = json.dumps(summary, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    for wait in RESUME_WAITS_SECONDS:
        if wait:
            sleep(wait)
        if 200 <= send(target, body, bearer(key, RESUME_PURPOSE)) < 300:  # a fresh token at every try
            return True
    return False
