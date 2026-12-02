"""Job open/close window. Values are "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM", read as Lagos time (UTC+1, no DST).

A date alone opens at 00:00 and closes at the END of that day.
"""
from datetime import datetime, timedelta, timezone

LAGOS = timezone(timedelta(hours=1))


def _parse(value: str | None, end_of_day: bool) -> datetime | None:
    v = (value or "").strip()
    if not v:
        return None
    try:
        if len(v) <= 10:
            d = datetime.strptime(v, "%Y-%m-%d")
            return d.replace(hour=23, minute=59, second=59, tzinfo=LAGOS) if end_of_day else d.replace(tzinfo=LAGOS)
        d = datetime.fromisoformat(v)
        return d if d.tzinfo else d.replace(tzinfo=LAGOS)
    except ValueError:
        return None


def is_job_live(job, now: datetime | None = None) -> bool:
    now = now or datetime.now(LAGOS)
    opens = _parse(job.posted_at, False)
    closes = _parse(job.closes_at, True)
    if opens and now < opens:
        return False
    if closes and now > closes:
        return False
    return True


def next_transition(jobs, now: datetime | None = None) -> datetime | None:
    """The soonest moment any of these jobs opens or closes (so a cached list is never kept past it)."""
    now = now or datetime.now(LAGOS)
    soonest: datetime | None = None
    for job in jobs:
        opens = _parse(job.posted_at, False)
        closes = _parse(job.closes_at, True)
        for moment in (opens, closes + timedelta(seconds=1) if closes else None):
            if moment and moment > now and (soonest is None or moment < soonest):
                soonest = moment
    return soonest
