"""The kinds of run this service knows. A kind plans its stages and does them; adding one is adding a module here."""

from __future__ import annotations

from typing import Mapping

from ..runs import Kind
from . import check

KINDS: Mapping[str, Kind] = {'check': check}
