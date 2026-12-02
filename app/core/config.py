import os
from dotenv import load_dotenv

load_dotenv()  # reads app/.env into the process environment, must run before any os.getenv() call

DATABASE_URL = os.getenv("DATABASE_URL")
JWT_SECRET = os.getenv("JWT_SECRET")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "90"))
REFRESH_TOKEN_EXPIRE_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7"))
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:8080").split(",")

# Refresh token in an httpOnly cookie (page scripts cannot read it, so a script-injection bug can no longer steal a 7 day session).
# Off by default so nothing changes until you turn it on. Turn it on when the website and the API share a parent domain
# (www.example.com and api.example.com): set REFRESH_COOKIE=true. If they are on unrelated domains, also set
# REFRESH_COOKIE_SAMESITE=none (needs https, and Safari may refuse such cookies, so prefer a shared domain).
REFRESH_COOKIE = os.getenv("REFRESH_COOKIE", "false").lower() == "true"
REFRESH_COOKIE_NAME = "bwc_refresh"
REFRESH_COOKIE_SAMESITE = os.getenv("REFRESH_COOKIE_SAMESITE", "lax").lower()
REFRESH_COOKIE_SECURE = os.getenv("REFRESH_COOKIE_SECURE", "true").lower() == "true"

CLOUDINARY_CLOUD_NAME = os.getenv("CLOUDINARY_CLOUD_NAME")
CLOUDINARY_API_KEY = os.getenv("CLOUDINARY_API_KEY")
CLOUDINARY_API_SECRET = os.getenv("CLOUDINARY_API_SECRET")
CLOUDINARY_UPLOAD_FOLDER = os.getenv("CLOUDINARY_UPLOAD_FOLDER", "blueworld")



# --- Rate limiting -----------------------------------------------------------
# How many reverse proxies sit in front of the API (Railway/Render = 1, plus 1 if
# you also put Cloudflare in front). 0 = connect directly, never trust X-Forwarded-For.
TRUSTED_PROXY_COUNT = int(os.getenv("TRUSTED_PROXY_COUNT", "0"))

# --- Email (Resend), leave unset until the account exists; sending is skipped ---
RESEND_API_KEY = os.getenv("RESEND_API_KEY")
# Official sender, e.g.  Blueworld Cosmetics <sales@blueworldcosmetics.org>
# (the domain must be verified in Resend)
MAIL_FROM = os.getenv("MAIL_FROM")
# The sender for everything HR sends (interview and decline letters) and for the "applications are waiting" alert, e.g.
#   Blueworld Cosmetics <hr@blueworldcosmetics.ng>   (the domain must be verified in Resend; nothing else to create there)
# Unset = HR mail goes out as MAIL_FROM.
HR_MAIL_FROM = os.getenv("HR_MAIL_FROM")
# Where replies from customers should go (defaults to the first notify address)
MAIL_REPLY_TO = os.getenv("MAIL_REPLY_TO")
# Comma-separated inboxes that get an alert for every new contact message
SALES_NOTIFY_EMAILS = [e.strip() for e in os.getenv("SALES_NOTIFY_EMAILS", "").split(",") if e.strip()]
# Newsletter list in Resend (optional): a segment id and/or audience id
RESEND_SEGMENT_ID = os.getenv("RESEND_SEGMENT_ID")
RESEND_AUDIENCE_ID = os.getenv("RESEND_AUDIENCE_ID")

# Display name used with any sender address picked in the CMS ("Blueworld Cosmetics <hr@...>")
MAIL_FROM_NAME = os.getenv("MAIL_FROM_NAME", "Blueworld Cosmetics")
# Extra addresses to suggest in the CMS "Send from" box (comma-separated). Staff can still type any address.
MAIL_SENDERS = [e.strip() for e in os.getenv("MAIL_SENDERS", "").split(",") if e.strip()]

# Sending from a mailbox that is NOT on a domain verified in Resend (e.g. blueworldserve@gmail.com):
# SMTP with an app password. When the chosen sender equals SMTP_USER, the mail goes out through SMTP.
SMTP_HOST = os.getenv("SMTP_HOST")  # Gmail: smtp.gmail.com
SMTP_PORT = int(os.getenv("SMTP_PORT", "465"))  # 465 = SSL, 587 = STARTTLS
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")

# --- Mailboxes the CMS reads over IMAP (customer replies, applicant replies, mail sent straight to sales@) ---
# Up to four mailboxes. The first uses IMAP_USER / IMAP_PASSWORD (falls back to SMTP_USER / SMTP_PASSWORD);
# extra ones use the same names with a suffix:  IMAP_USER_2, IMAP_PASSWORD_2, IMAP_HOST_2 ... IMAP_USER_4.
# IMAP_HOST is optional: gmail.com addresses use imap.gmail.com, any other address uses mail.<its domain>
# (right for most cPanel hosts). Set it when your mail provider uses another server (Zoho: imap.zoho.com).
_GMAIL_DOMAINS = {"gmail.com", "googlemail.com"}


def _load_imap_accounts() -> list[dict]:
    accounts: list[dict] = []
    for suffix in ("", "_2", "_3", "_4"):
        user = (os.getenv(f"IMAP_USER{suffix}") or (os.getenv("SMTP_USER") if not suffix else "") or "").strip().strip("\"'")
        raw = os.getenv(f"IMAP_PASSWORD{suffix}") or (os.getenv("SMTP_PASSWORD") if not suffix else "") or ""
        if not user or not raw.strip():
            continue
        domain = user.rsplit("@", 1)[-1].lower()
        is_gmail = domain in _GMAIL_DOMAINS
        host = (os.getenv(f"IMAP_HOST{suffix}") or ("imap.gmail.com" if is_gmail else f"mail.{domain}")).strip()
        # Google shows app passwords as "abcd efgh ijkl mnop"; pasted env vars also tend to pick up quotes / newlines.
        password = "".join(raw.split()) if (is_gmail or "gmail.com" in host) else raw.strip()
        password = password.strip("\"'")
        accounts.append(
            {
                "user": user,
                "password": password,
                "host": host,
                "port": int(os.getenv(f"IMAP_PORT{suffix}", "993")),
            }
        )
    return accounts


IMAP_ACCOUNTS = _load_imap_accounts()
# Kept for older code: the first mailbox.
IMAP_HOST = IMAP_ACCOUNTS[0]["host"] if IMAP_ACCOUNTS else os.getenv("IMAP_HOST", "imap.gmail.com")
IMAP_USER = IMAP_ACCOUNTS[0]["user"] if IMAP_ACCOUNTS else None
IMAP_PASSWORD = IMAP_ACCOUNTS[0]["password"] if IMAP_ACCOUNTS else None
IMAP_FOLDER = os.getenv("IMAP_FOLDER", "INBOX")
IMAP_POLL_SECONDS = int(os.getenv("IMAP_POLL_SECONDS", "180"))
# How far back each check looks (days), and how far back an email from someone NEW may be to open an inbox thread
# (so the very first check doesn't dump two weeks of old mail into the CMS).
IMAP_LOOKBACK_DAYS = int(os.getenv("IMAP_LOOKBACK_DAYS", "14"))
IMAP_NEW_THREAD_DAYS = int(os.getenv("IMAP_NEW_THREAD_DAYS", "2"))
# Off by default: the CMS only collects mail from people it already knows (contact-form senders and applicants who
# were answered). Set to "true" to also open a new inbox thread for a stranger, but ONLY when their email was addressed
# to a company address (see COMPANY_ADDRESSES). Verification codes, receipts and newsletters sent to a personal
# mailbox are never imported either way.
IMAP_IMPORT_UNKNOWN = os.getenv("IMAP_IMPORT_UNKNOWN", "false").lower() == "true"
# Addresses that count as "the company" for the rule above: the senders you configured plus anything in IMAP_ACCEPT_TO.
from email.utils import parseaddr as _parseaddr

COMPANY_ADDRESSES = {
    a.strip().lower()
    for a in [
        _parseaddr(MAIL_FROM or "")[1],
        _parseaddr(HR_MAIL_FROM or "")[1],
        _parseaddr(MAIL_REPLY_TO or "")[1],
        *MAIL_SENDERS,
        *os.getenv("IMAP_ACCEPT_TO", "").split(","),
    ]
    if a and a.strip()
}

# --- Email branding ---------------------------------------------------------
# Public address of the website, e.g. https://blueworldcosmetics.org (no trailing slash).
# Used for the logo (SITE_URL/blueworld.png) and the buttons inside emails.
SITE_URL = (os.getenv("SITE_URL") or "").strip().rstrip("/")
# Override only if the logo lives somewhere else
MAIL_LOGO_URL = (os.getenv("MAIL_LOGO_URL") or (f"{SITE_URL}/blueworld.png" if SITE_URL else "")).strip()

# --- Job-application alerts to admins + HR ----------------------------------
# Email as soon as this many applications are waiting...
APPLICATION_ALERT_THRESHOLD = int(os.getenv("APPLICATION_ALERT_THRESHOLD", "5"))
# Extra inboxes for that alert (comma-separated), on top of the active admin and HR users in the CMS.
# Unset = the HR_MAIL_FROM address, if there is one.
HR_NOTIFY_EMAILS = [e.strip() for e in os.getenv("HR_NOTIFY_EMAILS", "").split(",") if e.strip()]
# ...and a roundup of whatever is waiting at this hour every day (Lagos time, 24-hour clock).
APPLICATION_DIGEST_HOUR = int(os.getenv("APPLICATION_DIGEST_HOUR", "14"))
# Optional: lets an outside scheduler trigger the roundup (see routers/internal.py). Unset = endpoint disabled.
CRON_SECRET = os.getenv("CRON_SECRET")
# Set to "true" to turn off the built-in 2 PM scheduler (e.g. when you use an outside cron instead).
DISABLE_SCHEDULER = os.getenv("DISABLE_SCHEDULER", "").lower() == "true"


# --- Database backups (superuser "Database" section in the CMS) ---------------------------------------------
# Where backup files are written on the server. Hosts like Railway/Render wipe the disk on every deploy, so the emailed
# copy is the real backup; this folder only keeps the newest few for quick download.
BACKUP_DIR = os.getenv("BACKUP_DIR", "./backups")
BACKUP_KEEP_FILES = int(os.getenv("BACKUP_KEEP_FILES", "3"))
# The backup holds applicants' details, resumes (older ones) and staff password hashes, so it is emailed ONLY when it is
# encrypted: set a long random password here (AES-256 zip). You need the same password to open or restore a backup.
BACKUP_ZIP_PASSWORD = os.getenv("BACKUP_ZIP_PASSWORD", "")
# Set to "true" to allow emailing an UNENCRYPTED backup (not recommended).
BACKUP_ALLOW_UNENCRYPTED = os.getenv("BACKUP_ALLOW_UNENCRYPTED", "").lower() == "true"
# Backups bigger than this are not attached (a notice is emailed instead; download it from the CMS).
BACKUP_MAX_EMAIL_MB = int(os.getenv("BACKUP_MAX_EMAIL_MB", "15"))
# The scheduled backup runs once it is due and the Lagos hour has reached this (0-23).
BACKUP_HOUR = int(os.getenv("BACKUP_HOUR", "3"))
# Comma-separated tables to leave out of backups (e.g. analytics_events if it grows huge).
BACKUP_SKIP_TABLES = {t.strip() for t in os.getenv("BACKUP_SKIP_TABLES", "").split(",") if t.strip()}
# Set to "true" to turn off the scheduled backup (manual download / email still work).
DISABLE_BACKUP_SCHEDULE = os.getenv("DISABLE_BACKUP_SCHEDULE", "").lower() == "true"


if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is not set, check that app/.env exists and is being loaded.")
if not JWT_SECRET:
    raise RuntimeError("JWT_SECRET is not set, check that app/.env exists and is being loaded.")
if len(JWT_SECRET) < 32:
    # Anyone who can guess this value can forge an admin login token. Generate one with:
    #   python -c "import secrets; print(secrets.token_hex(32))"
    import logging
    logging.getLogger("startup").warning("JWT_SECRET is shorter than 32 characters. Replace it with a long random value.")
if not (CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET):
    raise RuntimeError("Cloudinary credentials are incomplete, check CLOUDINARY_* vars in app/.env.")