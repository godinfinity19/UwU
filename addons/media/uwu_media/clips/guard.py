"""What keeps YouTube away from yt-dlp (ADR-173). YouTube is an official source: its video comes from the channel's
owner, never through yt-dlp. yt-dlp, ffmpeg and `youtube.py` stay for the other platforms; nothing reaches
`youtube.py` until YouTube approves that method in writing.

Two of the three locks are here. `refuse_youtube` is asked before every call by the one door yt-dlp is started
through (`youtube.run_ytdlp`), and `NO_YOUTUBE_EXTRACTORS` goes with every call. The third is in compose.yaml: the
media service resolves `ENTRY_HOSTS` to nowhere. The hosts are one list, `youtube-hosts.json`.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Sequence
from urllib.parse import urlsplit

from ..runs import Failed

REFUSED = 'youtube-official-only'
_HOSTS = json.loads(Path(__file__).with_name('youtube-hosts.json').read_text(encoding='utf-8'))
DOMAINS: frozenset[str] = frozenset(_HOSTS['domains'])
ENTRY_HOSTS: tuple[str, ...] = tuple(_HOSTS['entry'])
SEARCH = re.compile(_HOSTS['searches'], re.I)
NO_YOUTUBE_EXTRACTORS = ['--use-extractors', 'default,-.*youtube.*']
"""yt-dlp loads none of its YouTube extractors. Names are matched whole and in any case (`youtube`, `youtube:tab`,
`YoutubeYtBe`, `web.archive:youtube`), so a page of another platform that embeds a YouTube video cannot hand it on:
yt-dlp answers "No suitable extractor". Read in yt-dlp 2026.10.26 (`orderedSet_from_options`)."""
FACTS_FLAG = '--load-info-json'
LONGEST_FACTS = 32 * 1024 * 1024  # bytes: yt-dlp's facts of a long video with every format are a few megabytes
DEEPEST_FACTS = 16  # levels: yt-dlp's facts nest four or five deep
SCHEME = re.compile(r'[A-Za-z][A-Za-z0-9+.-]*:')


def refuse_youtube(args: Sequence[str]) -> None:
    """Failed('youtube-official-only') when a yt-dlp call would reach YouTube: an argument that is an address on one
    of YouTube's hosts (any case, with or without its scheme), one of yt-dlp's searches of YouTube, or facts given
    with `--load-info-json` that yt-dlp took from YouTube or that name its hosts. Facts that cannot be read are
    refused too: what they hold cannot be known."""
    for index, arg in enumerate(args):
        if is_youtube_address(arg) or SEARCH.match(arg):
            raise Failed(REFUSED)
        facts = _facts_named(args, index)
        if facts is not None and _facts_reach_youtube(facts):
            raise Failed(REFUSED)


def is_youtube_address(text: str) -> bool:
    """Whether `text` is an address on one of YouTube's hosts or their subdomains. An option is no address."""
    stripped = text.strip()
    if stripped.startswith('-'):
        return False
    try:
        host = urlsplit(stripped if SCHEME.match(stripped) else f'//{stripped}').hostname
    except ValueError:
        return False
    host = (host or '').rstrip('.')
    return any(host == domain or host.endswith(f'.{domain}') for domain in DOMAINS)


def _facts_named(args: Sequence[str], index: int) -> Path | None:
    """The facts file `args[index]` hands yt-dlp, in either of its spellings, or None."""
    arg = args[index]
    if arg == FACTS_FLAG:
        return Path(args[index + 1]) if index + 1 < len(args) else None
    return Path(arg.split('=', 1)[1]) if arg.startswith(f'{FACTS_FLAG}=') else None


def _facts_reach_youtube(path: Path) -> bool:
    try:
        if path.stat().st_size > LONGEST_FACTS:
            return True
        facts = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return True
    return _names_youtube(facts, 0)


def _names_youtube(value: object, depth: int) -> bool:
    """Whether facts came from YouTube: one of its extractors named, or one of its hosts in an address (a key ending
    in `url`). Text a person wrote, such as a description, is not read: it may mention YouTube freely."""
    if depth > DEEPEST_FACTS:
        return True
    if isinstance(value, list):
        return any(_names_youtube(item, depth + 1) for item in value)
    if not isinstance(value, dict):
        return False
    for key, item in value.items():
        if isinstance(item, str) and key in ('extractor', 'extractor_key') and 'youtube' in item.lower():
            return True
        if isinstance(item, str) and key.lower().endswith('url') and is_youtube_address(item):
            return True
        if isinstance(item, (dict, list)) and _names_youtube(item, depth + 1):
            return True
    return False
