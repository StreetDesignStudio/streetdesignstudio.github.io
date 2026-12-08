"""Jurisdiction adapter registry for Street Design Studio aerial reconstruction."""
from __future__ import annotations

from .base import JurisdictionAdapter
from .burbank import BurbankAdapter
from .pasadena import PasadenaAdapter

ADAPTERS: dict[str, type[JurisdictionAdapter]] = {
    "burbank": BurbankAdapter,
    "pasadena": PasadenaAdapter,
}


def get_adapter(jurisdiction: str) -> JurisdictionAdapter:
    key = jurisdiction.strip().lower()
    if key not in ADAPTERS:
        raise KeyError(f"Unknown jurisdiction {jurisdiction!r}; available: {sorted(ADAPTERS)}")
    return ADAPTERS[key]()


def list_jurisdictions() -> list[str]:
    return sorted(ADAPTERS.keys())
