"""Waking the engine's workflow where it waits for a run.

The engine's workflow waits at an address it made for that one run and gave us when it started the run.
We never call the address as given: its path is taken, which must be the engine's waiting path, and its
query when that query is plain (n8n 2.x signs a waiting address with `?signature=`, and refuses one
without it); both are called on the engine's own address from our settings. So nothing a caller sends
can point this service at another host. And the shared key is never sent: the engine keeps the headers
of that call in its database, so the call carries a token signed with the key that expires in a minute
(`token.py`).

A stepped run (ADR-163) wakes one wait for each of its stages. n8n tells the waits of one run apart by a last
segment of the waiting path, the wait node's own suffix: the stage's name is added there, and the signature,
which n8n checks against the run and not against the path, stays as it was given.
"""

from __future__ import annotations

import json
import re
import time
from typing import Callable
from urllib.parse import urlsplit

from .progress import NAME
from .reporting import Post, post
from .token import bearer

KEY_HEADER = 'x-uwu-media-key'
"""The header the engine sends this service its key in. It is sent to us, on the shared network, and never stored."""
RESUME_PURPOSE = 'resume'
WAITING_PATH = re.compile(r'^/webhook-waiting/[A-Za-z0-9_-]{1,64}(/[A-Za-z0-9_-]{1,64})?$')
RUN_WAITING_PATH = re.compile(r'/webhook-waiting/[A-Za-z0-9_-]{1,64}')
"""A run's own waiting path, before any suffix: what `$execution.resumeUrl` names."""
PLAIN_QUERY = re.compile(r'^[A-Za-z0-9._~=&%+-]{0,512}$')
"""What the engine's own signature looks like. Anything else in a query is not passed on."""
LONGEST_ADDRESS = 2000
RESUME_WAITS_SECONDS = (0, 1, 2, 3, 5, 8, 13, 21)
"""A run may end before its workflow has reached the wait: the engine says so, and we ask again."""


class ResumeError(Exception):
    """The address to resume at is not one of the engine's waiting addresses."""


def is_waiting_address(address: object) -> bool:
    """Whether an address is a run's own waiting address as the engine gives it: its waiting path with no suffix,
    and a plain query. A stepped run is asked for a stage with one, and wakes that stage's wait at it."""
    if not isinstance(address, str) or not 0 < len(address) <= LONGEST_ADDRESS:
        return False
    try:
        parts = urlsplit(address)
    except ValueError:
        return False
    return bool(RUN_WAITING_PATH.fullmatch(parts.path) and PLAIN_QUERY.match(parts.query))


def resume_target(engine_url: str, resume_url: str, suffix: str | None = None) -> str:
    """The engine's own address joined to the path of the address it gave, and to its query when that is plain.
    With a suffix, the wait of that name: the address must then be a run's own, with no suffix of its own."""
    parts = urlsplit(resume_url)
    if not WAITING_PATH.match(parts.path) or not PLAIN_QUERY.match(parts.query):
        raise ResumeError('not a waiting address')
    path = parts.path
    if suffix is not None:
        if not RUN_WAITING_PATH.fullmatch(path) or not NAME.fullmatch(suffix):
            raise ResumeError('not a run of its own, or not a plain stage name')
        path = f'{path}/{suffix}'
    query = f'?{parts.query}' if parts.query else ''
    return f'{engine_url}{path}{query}'


def resume(
    engine_url: str,
    resume_url: str,
    key: str,
    summary: dict[str, object],
    send: Post = post,
    sleep: Callable[[float], None] = time.sleep,
    *,
    suffix: str | None = None,
) -> bool:
    """Wake the waiting workflow, at the wait named `suffix` when there is one. False when the engine never took it."""
    target = resume_target(engine_url, resume_url, suffix)
    body = json.dumps(summary, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    for wait in RESUME_WAITS_SECONDS:
        if wait:
            sleep(wait)
        if 200 <= send(target, body, bearer(key, RESUME_PURPOSE)) < 300:  # a fresh token at every try
            return True
    return False
