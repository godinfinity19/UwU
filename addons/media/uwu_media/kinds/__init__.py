"""The kinds of run this service knows. A kind plans its stages and does them; adding one is adding it here."""

from __future__ import annotations

from typing import Mapping

from ..runs import Kind
from . import check
from .clips import Clips
from .hooks import Hooks
from .owner_file import Files


def kinds(egress_proxy: str | None = None, files: Files | None = None) -> Mapping[str, Kind]:
    """Every kind, made with what it needs: a clips run reaches YouTube only through this server's egress address,
    and reads an owner's own file from where `files` keeps it; a hooks run reaches nothing outside this server."""
    return {'check': check, 'clips': Clips(egress_proxy or '', files=files), 'hooks': Hooks()}


KINDS: Mapping[str, Kind] = kinds()
"""The kinds as the contract sees them, by the stages they plan. A clips run made from this one has no egress."""
