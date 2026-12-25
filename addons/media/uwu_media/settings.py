"""The service's settings, read once at start and checked before anything listens.

Secrets come from files, never from variables: a variable shows in `docker inspect` and in every child
process, a mounted file does not. An error names the variable and never prints a value.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping
from urllib.parse import urlsplit

from .kept import DAY_SECONDS, MIN_AGE_DAYS, Keeping

MIN_KEY_LENGTH = 32
DEFAULT_HOME = '/var/lib/uwu-media'
DEFAULT_PORT = 8080
EGRESS_PREFIX = 'http://'
"""How the bought address begins, written exactly so. ffmpeg, which yt-dlp fetches a section with, takes a proxy
only when its address begins with these seven characters, and fetches from the server's own address otherwise."""


class SettingsError(Exception):
    """A setting is missing or wrong."""


@dataclass(frozen=True)
class Settings:
    key: str
    """Shared with the engine: it sends this to start a run, and gets it back when the run ends."""
    home: Path
    """Where runs and this server's measurements are kept."""
    engine_url: str
    """The engine's own address on the shared network. A waiting run is resumed there and nowhere else."""
    port: int
    report_url: str | None
    """The control plane's run-event address for this connection. None: reports stay in this service."""
    report_secret: str | None
    egress_proxy: str | None = None
    """http://host:port of the address bought for this server: a clips run reaches YouTube through it and
    nothing else. None: a clips run fails at its first stage (`no-egress`)."""
    keeping: Keeping = Keeping()
    """What ended runs may keep on the disk."""


def _secret(env: Mapping[str, str], name: str) -> str | None:
    path = env.get(name, '').strip()
    if not path:
        return None
    try:
        value = Path(path).read_text(encoding='utf-8').strip()
    except OSError:
        raise SettingsError(f'{name} names a file that cannot be read') from None
    if not value:
        raise SettingsError(f'{name} names an empty file')
    return value


def _address(env: Mapping[str, str], name: str, schemes: tuple[str, ...], *, with_path: bool) -> str | None:
    value = env.get(name, '').strip()
    if not value:
        return None
    parts = urlsplit(value)
    plain = parts.scheme in schemes and parts.hostname and not parts.username and not parts.password and not parts.fragment
    if not plain or (not with_path and (parts.path.strip('/') or parts.query)):
        kind = ' or '.join(schemes)
        raise SettingsError(f'{name} must be a plain {kind} address' + ('' if with_path else ' with no path'))
    return value if with_path else value.rstrip('/')


def _port(env: Mapping[str, str]) -> int:
    text = env.get('UWU_MEDIA_PORT', str(DEFAULT_PORT)).strip()
    if not text.isdigit() or not 1 <= int(text) <= 65535:
        raise SettingsError('UWU_MEDIA_PORT must be a port number')
    return int(text)


def _whole(env: Mapping[str, str], name: str, least: int, most: int) -> int | None:
    """A whole number between `least` and `most`, or None when the variable is not set."""
    text = env.get(name, '').strip()
    if not text:
        return None
    if not (text.isascii() and text.isdigit() and least <= int(text) <= most):
        raise SettingsError(f'{name} must be a whole number from {least} to {most}')
    return int(text)


def _keeping(env: Mapping[str, str]) -> Keeping:
    gigabytes = _whole(env, 'UWU_KEPT_RUNS_MAX_GB', 1, 1_000_000)
    days = _whole(env, 'UWU_KEPT_RUNS_MIN_DAYS', 0, 3650)
    return Keeping(
        max_bytes=None if gigabytes is None else gigabytes * 1024**3,
        min_seconds=(MIN_AGE_DAYS if days is None else days) * DAY_SECONDS,
    )


def prepare_home(home: Path) -> None:
    """Make the home ready before anything listens, or say that it cannot be written.

    A service that starts on a folder it cannot write fails at its first run instead, where the engine
    is already waiting (the first run on customer zero, 2026-11-11).
    """
    try:
        (home / 'runs').mkdir(parents=True, exist_ok=True)
        probe = home / '.writable'
        probe.write_text('', encoding='utf-8')
        probe.unlink()
    except OSError:
        raise SettingsError('UWU_MEDIA_HOME cannot be written by this service') from None


def load(env: Mapping[str, str] = os.environ) -> Settings:
    """The settings, or a `SettingsError` that says which one is wrong."""
    key = _secret(env, 'UWU_MEDIA_KEY_FILE')
    if key is None:
        raise SettingsError('UWU_MEDIA_KEY_FILE is not set')
    if len(key) < MIN_KEY_LENGTH:
        raise SettingsError(f'UWU_MEDIA_KEY_FILE holds a key shorter than {MIN_KEY_LENGTH} characters')
    engine_url = _address(env, 'UWU_ENGINE_URL', ('http', 'https'), with_path=False)
    if engine_url is None:
        raise SettingsError('UWU_ENGINE_URL is not set')
    report_url = _address(env, 'UWU_REPORT_URL', ('https',), with_path=True)
    report_secret = _secret(env, 'UWU_REPORT_SECRET_FILE')
    if (report_url is None) != (report_secret is None):
        raise SettingsError('UWU_REPORT_URL and UWU_REPORT_SECRET_FILE are set together or not at all')
    egress_proxy = _address(env, 'UWU_EGRESS_PROXY', ('http',), with_path=False)
    if egress_proxy is not None and not egress_proxy.startswith(EGRESS_PREFIX):
        raise SettingsError(f'UWU_EGRESS_PROXY must begin with {EGRESS_PREFIX} written in lowercase')
    return Settings(
        key=key,
        home=Path(env.get('UWU_MEDIA_HOME', DEFAULT_HOME)),
        engine_url=engine_url,
        port=_port(env),
        report_url=report_url,
        report_secret=report_secret,
        egress_proxy=egress_proxy,
        keeping=_keeping(env),
    )
