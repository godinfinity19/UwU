"""The kinds of run this service knows. A kind plans its stages and does them; adding one is adding it here."""

from __future__ import annotations

from typing import Mapping

from ..runs import Kind
from . import check
from .clips import Clips


def kinds(egress_proxy: str | None = None) -> Mapping[str, Kind]:
    """Every kind, made with what it needs: a clips run reaches YouTube only through this server's egress address."""
    return {'check': check, 'clips': Clips(egress_proxy or '')}


KINDS: Mapping[str, Kind] = kinds()
"""The kinds as the contract sees them, by the stages they plan. A clips run made from this one has no egress."""
