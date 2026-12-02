"""Pure helpers for the database backup: turning rows into JSON lines and back, and finding Cloudinary links.

No database or web imports on purpose, so they are easy to test on their own.
"""
from __future__ import annotations

import base64
import re
import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from typing import Any, Iterator

B64_KEY = "__b64__"

# Any Cloudinary delivery link: images, videos, raw files. Stops at quotes, spaces, brackets (works inside rich-text HTML).
CLOUDINARY_URL = re.compile(r"""https?://res\.cloudinary\.com/[^\s"'<>)\\]+""")


def json_default(value: Any) -> Any:
    """json.dumps `default=` hook for the types a database row can hold."""
    if isinstance(value, Enum):
        return value.name  # the database stores the enum NAME
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, (uuid.UUID, Decimal)):
        return str(value)
    if isinstance(value, (bytes, bytearray, memoryview)):
        return {B64_KEY: base64.b64encode(bytes(value)).decode("ascii")}
    if isinstance(value, (set, frozenset)):
        return sorted(value, key=str)
    raise TypeError(f"Cannot back up a value of type {type(value).__name__}")


def encode_cell(value: Any) -> Any:
    """Top-level column value -> something json.dumps can write. Bytes become {"__b64__": "..."}.

    Enums are written by NAME, because that is what the database stores. This must happen here and not in json_default:
    json.dumps writes a `class X(str, Enum)` member as its VALUE without ever calling `default`, and for
    EmploymentType the name ("full_time") and value ("Full-time") differ."""
    if isinstance(value, Enum):
        return value.name
    if isinstance(value, (bytes, bytearray, memoryview)):
        return {B64_KEY: base64.b64encode(bytes(value)).decode("ascii")}
    return value


def decode_bytes(value: Any) -> Any:
    if isinstance(value, dict) and B64_KEY in value:
        return base64.b64decode(value[B64_KEY])
    return value


def walk_strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from walk_strings(v)
    elif isinstance(value, (list, tuple)):
        for v in value:
            yield from walk_strings(v)


def find_cloudinary_urls(value: Any) -> list[str]:
    """Every Cloudinary link inside a column value (plain text, rich-text HTML or nested JSON)."""
    found: list[str] = []
    for text in walk_strings(value):
        if "cloudinary.com" in text:
            found.extend(m.rstrip(".,;") for m in CLOUDINARY_URL.findall(text))
    return found
