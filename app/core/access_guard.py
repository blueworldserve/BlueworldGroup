"""
Limits for "Request CMS access".

  - each EMAIL may ask TWICE per 24 hours (third try is refused, whether or not an account exists,
    so the answer never reveals which emails are real accounts)
  - the DB is checked too (access_requested rows in the audit log), so a restart cannot reset the count
  - the whole pending queue is capped, so a bot cannot bury real requests under thousands of fake ones

The per-IP limit (3/hour, 10/day) sits on the route itself, in routers/auth.py.
Counters live in this process's memory, like core/login_guard.py (exact with one worker).
"""
import re
import time
from collections import deque

MAX_PER_EMAIL = 2
WINDOW_SECONDS = 24 * 60 * 60
MAX_PENDING = 50

_attempts: dict[str, deque] = {}

_COMMON = {
    "password", "password1", "password12", "password123", "passw0rd123", "qwertyuiop", "qwerty12345",
    "1234567890", "12345678910", "123456789012", "letmein1234", "welcome1234", "admin12345", "blueworld",
    "blueworld1", "blueworld123", "iloveyou123", "abc1234567", "changeme123",
}


def _key(email: str) -> str:
    return email.strip().lower()


def register_attempt(email: str, now: float | None = None) -> bool:
    """Count this attempt. False = this email has used up its allowance (the attempt is NOT counted then)."""
    now = time.monotonic() if now is None else now
    bucket = _attempts.setdefault(_key(email), deque())
    while bucket and now - bucket[0] > WINDOW_SECONDS:
        bucket.popleft()
    if len(bucket) >= MAX_PER_EMAIL:
        return False
    bucket.append(now)
    if len(_attempts) > 5000:  # keep memory flat under a flood of made-up emails
        for k in [k for k, d in _attempts.items() if not d or now - d[-1] > WINDOW_SECONDS]:
            _attempts.pop(k, None)
    return True


def password_problem(password: str, email: str = "") -> str | None:
    """Plain-words reason a password is too weak, or None when it is fine. Same rules are shown on the form."""
    if len(password) < 10:
        return "Use at least 10 characters."
    if len(password) > 128:
        return "Use at most 128 characters."
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return "Include at least one letter and one number."
    low = password.lower()
    if low in _COMMON:
        return "That password is too common. Pick something less guessable."
    local = _key(email).split("@")[0]
    if len(local) >= 4 and local in low:
        return "Your password should not contain your email name."
    if len(set(password)) < 5:
        return "That password repeats too much. Mix more characters."
    return None
