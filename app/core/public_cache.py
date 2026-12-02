"""In-memory cache for the public website's read endpoints (/cms/*).

Why: every visitor used to cost 9 database queries on arrival (hero slides, products, team, blog, ...) and again
every 5 minutes. With the database pool at 15 connections, a few hundred visitors at once queued behind it and
timed out. Now the answer is built ONCE, kept as ready-made JSON (plus a gzip copy), and handed to every visitor
straight from memory. A visitor no longer touches the database at all.

How it stays correct:
  * Every cached answer lives for PUBLIC_CACHE_TTL_SECONDS (default 30).
  * Any save in the CMS (hero slide, product, job, page, settings, ...) clears the cache the moment it is committed,
    so an editor sees their change on the next refresh. This is detected automatically from the database session,
    no router needs to remember to do it. (With several server processes, each one clears its own copy at once and
    the others catch up within the TTL.)
  * Jobs open and close on time: an answer is never kept past the next moment a job opens or closes.
  * If the database is down, the last good answer is kept being served (up to an hour) instead of an error page.
  * Many visitors arriving at the same instant on an empty cache cause ONE database build, not hundreds.
"""
from __future__ import annotations

import asyncio
import gzip
import hashlib
import logging
import os
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from itertools import chain
from typing import Callable

from fastapi import Request, Response
from pydantic import TypeAdapter
from sqlalchemy import event
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

logger = logging.getLogger("public_cache")

TTL_SECONDS = float(os.getenv("PUBLIC_CACHE_TTL_SECONDS", "30"))
STALE_IF_ERROR_SECONDS = float(os.getenv("PUBLIC_CACHE_STALE_SECONDS", "3600"))
MAX_ENTRIES = 512
_GZIP_MIN_BYTES = 1024


@dataclass
class Entry:
    """One ready-to-send JSON answer."""

    status: int
    raw: bytes
    gz: bytes | None
    etag: str
    built_at: float
    fresh_until: float


@dataclass
class Bundle:
    """Everything the home page needs, built together from one database session."""

    parts: dict[str, Entry]
    built_at: float
    fresh_until: float


def make_entry(raw: bytes, status: int = 200, valid_until: float | None = None) -> Entry:
    now = time.time()
    fresh_until = now + TTL_SECONDS
    if valid_until is not None:
        fresh_until = min(fresh_until, valid_until)
    gz = gzip.compress(raw, compresslevel=6) if len(raw) >= _GZIP_MIN_BYTES else None
    etag = '"' + hashlib.sha1(raw).hexdigest()[:20] + '"'
    return Entry(status=status, raw=raw, gz=gz, etag=etag, built_at=now, fresh_until=fresh_until)


# ------------------------------------------------------------------ storage
_lock = threading.Lock()
_store: "OrderedDict[str, Entry | Bundle]" = OrderedDict()
_generation = 0
_flights: dict[str, asyncio.Lock] = {}


def _fresh(key: str):
    with _lock:
        item = _store.get(key)
        if item is not None and item.fresh_until > time.time():
            _store.move_to_end(key)
            return item
    return None


def _peek(key: str):
    with _lock:
        return _store.get(key)


def _put(key: str, item, generation: int) -> None:
    with _lock:
        if generation != _generation:
            return  # something was saved while this was being built: do not keep a possibly old answer
        _store[key] = item
        _store.move_to_end(key)
        while len(_store) > MAX_ENTRIES:
            _store.popitem(last=False)


def invalidate() -> None:
    """Forget everything. Called automatically after any commit that touched public content."""
    global _generation
    with _lock:
        _generation += 1
        _store.clear()


async def get_cached(key: str, builder: Callable[[], Entry | Bundle]):
    item = _fresh(key)
    if item is not None:
        return item
    flight = _flights.setdefault(key, asyncio.Lock())
    async with flight:
        item = _fresh(key)
        if item is not None:
            return item
        with _lock:
            generation = _generation
        try:
            item = await run_in_threadpool(builder)
        except Exception:
            stale = _peek(key)
            if stale is not None and time.time() - stale.built_at < STALE_IF_ERROR_SECONDS:
                logger.exception("Could not rebuild %s; serving the last good copy", key)
                stale.fresh_until = time.time() + 5  # try the database again in 5 seconds, not on every request
                return stale
            raise
        finally:
            _flights.pop(key, None)
        _put(key, item, generation)
        return item


def respond(request: Request, entry: Entry) -> Response:
    """Sends an entry, honouring ETag (304 when the browser already has it) and gzip."""
    headers = {"ETag": entry.etag, "Vary": "Accept-Encoding"}
    sent = request.headers.get("if-none-match", "")
    if entry.status == 200 and sent:
        mine = entry.etag.strip('"')
        if any(tag.strip().removeprefix("W/").strip('"') == mine for tag in sent.split(",")):
            return Response(status_code=304, headers=headers)
    body = entry.raw
    if entry.gz is not None and "gzip" in request.headers.get("accept-encoding", "").lower():
        body = entry.gz
        headers["Content-Encoding"] = "gzip"
    return Response(content=body, status_code=entry.status, media_type="application/json", headers=headers)


def dump_list(adapter: TypeAdapter, rows) -> bytes:
    return adapter.dump_json(adapter.validate_python(rows, from_attributes=True), by_alias=True)


# ------------------------------------------------------------------ automatic invalidation
def _public_models() -> tuple[type, ...]:
    from models.blog_post import BlogPost
    from models.business_unit import BusinessSubLine, BusinessUnit
    from models.country_showcase import CountryShowcase
    from models.hero_slide import HeroSlide
    from models.job_posting import JobPosting
    from models.media_asset import MediaAsset
    from models.page import Page, PageBlock
    from models.product import Product
    from models.site_settings import SiteSettings
    from models.team_member import TeamMember

    return (
        BlogPost, BusinessSubLine, BusinessUnit, CountryShowcase, HeroSlide, JobPosting,
        MediaAsset, Page, PageBlock, Product, SiteSettings, TeamMember,
    )


_PUBLIC = _public_models()
_FLAG = "bwc_public_dirty"


@event.listens_for(Session, "after_flush")
def _note_public_change(session: Session, _ctx) -> None:
    if session.info.get(_FLAG):
        return
    for obj in chain(session.new, session.dirty, session.deleted):
        if isinstance(obj, _PUBLIC):
            session.info[_FLAG] = True
            return


@event.listens_for(Session, "after_commit")
def _clear_after_commit(session: Session) -> None:
    if session.info.pop(_FLAG, False):
        invalidate()


@event.listens_for(Session, "after_rollback")
def _forget_after_rollback(session: Session) -> None:
    session.info.pop(_FLAG, None)
