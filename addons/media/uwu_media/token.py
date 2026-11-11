"""A proof that expires, in place of a key that would be kept.

The engine keeps the headers of every request that starts or wakes a run in its database, in clear, for as
long as it keeps the run: while it waits, after it fails, and for about an hour after it succeeds
(measured on customer zero's n8n, 2026-11-11). So a key never travels to the engine. The caller sends a
token signed with the key, which the engine checks with its own stored copy and which stops being
accepted a minute later. What rests in the engine's database is then worth nothing.

A JSON Web Token with HMAC-SHA256 (RFC 7519, RFC 7515), written with the standard library.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

LIFETIME_SECONDS = 60


def _part(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def signature(signing_input: str, key: bytes) -> str:
    """The third part of a token: HMAC-SHA256 over the first two, as RFC 7515 writes it."""
    return _part(hmac.new(key, signing_input.encode('ascii'), hashlib.sha256).digest())


def mint(key: str, purpose: str, now: float | None = None) -> str:
    """A token that says what it is for and expires a minute after it was made."""
    issued = int(time.time() if now is None else now)
    header = _part(json.dumps({'alg': 'HS256', 'typ': 'JWT'}, separators=(',', ':')).encode('ascii'))
    claims = _part(json.dumps({'sub': purpose, 'iat': issued, 'exp': issued + LIFETIME_SECONDS}, separators=(',', ':')).encode('ascii'))
    return f'{header}.{claims}.{signature(f"{header}.{claims}", key.encode("utf-8"))}'


def bearer(key: str, purpose: str, now: float | None = None) -> dict[str, str]:
    """The header that carries a fresh token."""
    return {'authorization': f'Bearer {mint(key, purpose, now)}'}
