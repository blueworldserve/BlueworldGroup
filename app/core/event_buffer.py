"""Analytics events are queued in memory and written to the database in bulk every few seconds.

Before: every visitor's tracker call opened a database connection and ran its own INSERT. A rush of visitors
meant a rush of tiny writes, competing with real work (job applications, contact messages) for the same few
connections. Now a tracker call only appends to a list (microseconds, no database), and ONE background thread
writes a thousand events per query. If the database is slow or down, the list is capped, so memory stays safe and
the website is never affected (the oldest-first rule is simple: when full, new events are dropped).
"""
import collections
import logging
import os
import threading
import time

from sqlalchemy import insert

from db.session import SessionLocal
from models.analytics_event import AnalyticsEvent

logger = logging.getLogger("analytics")

MAX_QUEUED = int(os.getenv("ANALYTICS_QUEUE_MAX", "50000"))
FLUSH_EVERY_SECONDS = float(os.getenv("ANALYTICS_FLUSH_SECONDS", "5"))
BATCH_SIZE = 1000

_queue: "collections.deque[dict]" = collections.deque()
_stop = threading.Event()
_thread: threading.Thread | None = None
dropped = 0


def add(rows: list[dict]) -> None:
    global dropped
    if len(_queue) + len(rows) > MAX_QUEUED:
        dropped += len(rows)
        return
    _queue.extend(rows)


def _flush_batch() -> int:
    batch: list[dict] = []
    while _queue and len(batch) < BATCH_SIZE:
        batch.append(_queue.popleft())
    if not batch:
        return 0
    db = SessionLocal()
    try:
        db.execute(insert(AnalyticsEvent), batch)
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Could not store %d analytics events", len(batch))
        if len(_queue) + len(batch) <= MAX_QUEUED:  # put them back and try again next round
            _queue.extendleft(reversed(batch))
        return 0
    finally:
        db.close()
    return len(batch)


def flush_all() -> None:
    while _queue:
        if _flush_batch() == 0:
            break


def _loop() -> None:
    while not _stop.wait(FLUSH_EVERY_SECONDS):
        try:
            flush_all()
        except Exception:
            logger.exception("Analytics flush failed")
            time.sleep(1)


def start() -> None:
    global _thread
    if _thread is not None:
        return
    _thread = threading.Thread(target=_loop, name="analytics-writer", daemon=True)
    _thread.start()


def stop() -> None:
    _stop.set()
    try:
        flush_all()
    except Exception:
        logger.exception("Final analytics flush failed")
