"""Database backup for the superuser "Database" section.

What a backup is: ONE zip with every table as a JSON-lines file (data/<table>.jsonl), a manifest (row counts, a checksum
per file, the migration revision), a list of every Cloudinary link / private resume id the database points to
(cloudinary_assets.csv) and restore instructions. It does not need pg_dump, so it works on any host.
Restore it into ANY empty Postgres with `python -m scripts.restore_backup <file.zip>` (see RESTORE.md inside the zip).

The images, videos and resumes themselves stay in Cloudinary: the database only holds links to them. Keep the Cloudinary
account safe too; the asset list in every backup says exactly what the restored site expects to find there.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import logging
import os
import tempfile
import threading
import uuid
import zipfile
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import Date, DateTime, LargeBinary, Numeric, Uuid, or_, select, text, update
from sqlalchemy.orm import Session

from core import config
from core.backup_codec import (
    B64_KEY,
    decode_bytes,
    encode_cell,
    find_cloudinary_urls,
    json_default,
)
from db.base import Base
from db.session import SessionLocal, engine
import models  # noqa: F401  (registers every table on Base.metadata)
from models.db_backup import BackupSettings, DbBackup

logger = logging.getLogger("db_backup")

# Never part of a backup: the history of backups itself, and alembic's own bookkeeping (its revision goes in the manifest).
ALWAYS_SKIP = {"db_backups", "alembic_version"}
# Tables that can never hold a Cloudinary link, so the asset scan skips them (they can be huge).
ASSET_SCAN_SKIP = {"analytics_events", "audit_logs"}
# Columns whose values are secrets. Shown masked in the CMS; they ARE in the backup (a restore needs them) which is
# why the backup is only emailed encrypted.
FORMAT_VERSION = 1
_BACKUP_LOCK = threading.Lock()  # one backup at a time per server process
RETRY_AFTER = timedelta(hours=12)  # after a failed scheduled backup, wait this long before trying again

RESTORE_MD = """\
# Restoring this backup

This zip holds every table of the Blueworld CMS database (data/<table>.jsonl), manifest.json (row counts, checksums,
migration revision) and cloudinary_assets.csv (every image / video / resume the database points to).

1. Create an empty Postgres database and put its address in app/.env as DATABASE_URL.
   (Keep the same CLOUDINARY_* settings so the restored site finds its images, videos and resumes.)
2. Create the tables:   cd app && alembic upgrade head
   (starting the API once does the same). The migration revision must match manifest.json.
3. Put this zip anywhere and run:
       cd app
       BACKUP_ZIP_PASSWORD=<the password> python -m scripts.restore_backup /path/to/this_backup.zip
   Add --dry-run first to only check the file. The restore replaces the contents of every table inside ONE
   transaction: it either completes fully or changes nothing.
4. Start the API. Everything (pages, brands, hero slides, applications, staff accounts) is back.

Images, videos and resumes are NOT inside this zip: they live in Cloudinary and the database links to them.
cloudinary_assets.csv lists them all, so you can check nothing is missing.
"""


class BackupBusy(RuntimeError):
    """Another backup is already being built."""


# --------------------------------------------------------------------------- #
# helpers
# --------------------------------------------------------------------------- #
def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def backup_tables() -> list:
    """Tables to back up, parents before children (so a restore can insert in this order)."""
    skip = ALWAYS_SKIP | set(config.BACKUP_SKIP_TABLES)
    return [t for t in Base.metadata.sorted_tables if t.name not in skip]


def _sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _open_zip(path: str, mode: str, password: str | None = None):
    """A plain zip, or an AES-256 encrypted one when a password is set."""
    if password:
        import pyzipper  # only needed when a password is set

        zf = pyzipper.AESZipFile(path, mode, compression=pyzipper.ZIP_DEFLATED, encryption=pyzipper.WZ_AES if mode == "w" else None)
        zf.setpassword(password.encode("utf-8"))
        return zf
    return zipfile.ZipFile(path, mode, compression=zipfile.ZIP_DEFLATED, allowZip64=True)


def _pk_value(table, mapping) -> str:
    cols = list(table.primary_key.columns)
    return str(mapping[cols[0].name]) if cols else ""


def _alembic_revision(conn) -> str | None:
    try:
        return conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
    except Exception:
        return None


# --------------------------------------------------------------------------- #
# building the archive
# --------------------------------------------------------------------------- #
def _write_archive(path: str) -> dict:
    """Writes the zip at `path`. Every table is read inside ONE repeatable-read transaction, so the backup is a single
    consistent moment in time even while the site keeps being edited. Returns the summary stored in the manifest."""
    password = config.BACKUP_ZIP_PASSWORD or None
    tables = backup_tables()
    summary_tables: dict[str, dict] = {}
    assets: list[tuple[str, str, str, str, str]] = []  # table, row id, field, kind, link / id
    seen_assets: set[str] = set()
    total_rows = 0

    with engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn:
        revision = _alembic_revision(conn)
        with _open_zip(path, "w", password) as zf:
            for table in tables:
                fd, tmp_path = tempfile.mkstemp(prefix="bk_", suffix=".jsonl", dir=os.path.dirname(path))
                digest = hashlib.sha256()
                rows = 0
                scan = table.name not in ASSET_SCAN_SKIP
                try:
                    with os.fdopen(fd, "wb") as out:
                        result = conn.execute(select(table).execution_options(stream_results=True, yield_per=500))
                        for row in result.mappings():
                            record = {k: encode_cell(v) for k, v in row.items()}
                            line = (json.dumps(record, default=json_default, ensure_ascii=False) + "\n").encode("utf-8")
                            out.write(line)
                            digest.update(line)
                            rows += 1
                            if scan:
                                rid = _pk_value(table, record)
                                for col, value in record.items():
                                    if col == "storage_id" and table.name == "career_application_files" and value:
                                        key = f"resume:{value}"
                                        if key not in seen_assets:
                                            seen_assets.add(key)
                                            assets.append((table.name, rid, col, "private resume (Cloudinary id)", str(value)))
                                        continue
                                    if isinstance(value, (str, dict, list)):
                                        for url in find_cloudinary_urls(value):
                                            if url not in seen_assets:
                                                seen_assets.add(url)
                                                assets.append((table.name, rid, col, "link", url))
                    zf.write(tmp_path, f"data/{table.name}.jsonl")
                finally:
                    try:
                        os.remove(tmp_path)
                    except OSError:
                        pass
                summary_tables[table.name] = {"rows": rows, "sha256": digest.hexdigest(), "file": f"data/{table.name}.jsonl"}
                total_rows += rows

            csv_buf = io.StringIO()
            writer = csv.writer(csv_buf)
            writer.writerow(["table", "row_id", "field", "kind", "link_or_id"])
            writer.writerows(assets)
            zf.writestr("cloudinary_assets.csv", csv_buf.getvalue())

            manifest = {
                "format_version": FORMAT_VERSION,
                "app": "blueworld-cms",
                "created_at": _now().isoformat(),
                "alembic_revision": revision,
                "cloudinary_cloud": config.CLOUDINARY_CLOUD_NAME,
                "encrypted": bool(password),
                "tables": summary_tables,
                "total_rows": total_rows,
                "cloudinary_asset_count": len(assets),
            }
            zf.writestr("manifest.json", json.dumps(manifest, indent=2))
            zf.writestr("RESTORE.md", RESTORE_MD)

    return {
        "table_count": len(summary_tables),
        "row_count": total_rows,
        "asset_count": len(assets),
        "encrypted": bool(password),
        "revision": revision,
    }


def _prune_old_files(db: Session) -> None:
    """Keeps only the newest BACKUP_KEEP_FILES files on the server's disk. History rows stay."""
    stored = db.query(DbBackup).filter(DbBackup.stored.is_(True)).order_by(DbBackup.created_at.desc()).all()
    for rec in stored[max(config.BACKUP_KEEP_FILES, 1):]:
        try:
            if rec.storage_path and os.path.exists(rec.storage_path):
                os.remove(rec.storage_path)
        except OSError:
            logger.warning("Could not delete old backup file %s", rec.storage_path)
        rec.stored = False
        rec.storage_path = None


def create_backup(*, trigger: str, created_by: str | None = None) -> DbBackup:
    """Builds a backup file now and records it. Raises on failure (and leaves no half-written file behind)."""
    if not _BACKUP_LOCK.acquire(blocking=False):
        raise BackupBusy("A backup is already running. Wait for it to finish.")
    try:
        return _create_backup_locked(trigger=trigger, created_by=created_by)
    finally:
        _BACKUP_LOCK.release()


def _create_backup_locked(*, trigger: str, created_by: str | None) -> DbBackup:
    os.makedirs(config.BACKUP_DIR, exist_ok=True)
    stamp = _now().strftime("%Y%m%d_%H%M%S")
    filename = f"blueworld_backup_{stamp}.zip"
    path = os.path.abspath(os.path.join(config.BACKUP_DIR, filename))
    try:
        info = _write_archive(path)
    except Exception:
        try:
            os.remove(path)
        except OSError:
            pass
        raise

    with SessionLocal() as db:
        rec = DbBackup(
            trigger=trigger,
            created_by=created_by,
            filename=filename,
            size_bytes=os.path.getsize(path),
            sha256=_sha256_file(path),
            table_count=info["table_count"],
            row_count=info["row_count"],
            asset_count=info["asset_count"],
            encrypted=info["encrypted"],
            stored=True,
            storage_path=path,
        )
        db.add(rec)
        db.flush()
        _prune_old_files(db)
        db.commit()
        db.refresh(rec)
        db.expunge(rec)
    return rec


# --------------------------------------------------------------------------- #
# settings + emailing
# --------------------------------------------------------------------------- #
def get_settings(db: Session) -> BackupSettings:
    row = db.get(BackupSettings, 1)
    if row is None:
        row = BackupSettings(id=1, enabled=True, interval_days=14, recipients=[])
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def email_ready() -> tuple[bool, str | None]:
    from core import notify

    if not (notify.email_configured() or notify.smtp_configured()):
        return False, "Email is not set up on the server (RESEND_API_KEY + MAIL_FROM, or SMTP_*)."
    return True, None


def attachment_allowed() -> tuple[bool, str | None]:
    if config.BACKUP_ZIP_PASSWORD or config.BACKUP_ALLOW_UNENCRYPTED:
        return True, None
    return False, (
        "BACKUP_ZIP_PASSWORD is not set. The backup contains applicants' details and staff password hashes, so it is "
        "only emailed when encrypted. Set BACKUP_ZIP_PASSWORD on the server."
    )


def _fmt_mb(n: int) -> str:
    return f"{n / 1024 / 1024:.2f} MB"


def email_backup(rec: DbBackup, recipients: list[str]) -> tuple[bool, str | None]:
    """Emails the backup file. Returns (emailed, problem). The file stays on the server either way."""
    from core import notify

    if not recipients:
        return False, "No recipients set. Add at least one email address in Backup settings."
    ok, why = email_ready()
    if not ok:
        return False, why
    allowed, why = attachment_allowed()
    if not allowed:
        return False, why

    path = rec.storage_path
    if not path or not os.path.exists(path):
        return False, "The backup file is no longer on the server."

    size = os.path.getsize(path)
    too_big = size > config.BACKUP_MAX_EMAIL_MB * 1024 * 1024
    rows_html = (
        f"<p style=\"margin:0 0 6px;font-family:Arial,sans-serif;font-size:14px;color:#2b3650\"><b>File:</b> {rec.filename}</p>"
        f"<p style=\"margin:0 0 6px;font-family:Arial,sans-serif;font-size:14px;color:#2b3650\"><b>Size:</b> {_fmt_mb(size)}</p>"
        f"<p style=\"margin:0 0 6px;font-family:Arial,sans-serif;font-size:14px;color:#2b3650\"><b>Tables:</b> {rec.table_count} &middot; <b>Rows:</b> {rec.row_count} &middot; <b>Cloudinary files referenced:</b> {rec.asset_count}</p>"
        f"<p style=\"margin:0 0 16px;font-family:Arial,sans-serif;font-size:14px;color:#2b3650\"><b>Protection:</b> {'AES-256 password' if rec.encrypted else 'NONE (not encrypted)'}</p>"
    )
    if too_big:
        body = (
            f"This backup is {_fmt_mb(size)}, too large to attach (limit {config.BACKUP_MAX_EMAIL_MB} MB). "
            "Sign in to the CMS, open Database and download it. Keep it somewhere safe."
        )
        subject = f"Blueworld CMS backup NOT attached (too large): {rec.filename}"
        attachments = None
    else:
        body = (
            "Your scheduled Blueworld CMS database backup is attached. Keep it somewhere safe. To restore it you need "
            "the backup password and the restore script (see RESTORE.md inside the zip)."
            if rec.trigger == "scheduled"
            else "The Blueworld CMS database backup you requested is attached. Keep it somewhere safe."
        )
        subject = f"Blueworld CMS backup: {rec.filename}"
        with open(path, "rb") as f:
            attachments = [(rec.filename, f.read())]

    html_body = notify._brand_email(
        preheader="Database backup",
        eyebrow="Database backup",
        title="Blueworld CMS backup",
        inner=rows_html + notify._paragraphs(body),
        note="This email contains confidential company data. Do not forward it.",
    )
    text_body = f"{body}\n\nFile: {rec.filename}\nSize: {_fmt_mb(size)}\nTables: {rec.table_count}  Rows: {rec.row_count}"
    try:
        notify.send_email(to=recipients, subject=subject, text=text_body, html_body=html_body, attachments=attachments)
    except Exception as e:  # NotifyError, NotConfigured, network
        return False, str(e)[:500]
    if too_big:
        return False, f"Too large to attach ({_fmt_mb(size)}). A notice was emailed; download it from the CMS."
    return True, None


def send_test_email(recipients: list[str]) -> None:
    from core import notify

    notify.send_email(
        to=recipients,
        subject="Blueworld CMS backup: test email",
        text="This is a test. If you can read it, the scheduled database backups can reach this address.",
        html_body=notify._brand_email(
            preheader="Test email",
            eyebrow="Database backup",
            title="Test email",
            inner=notify._paragraphs("If you can read this, scheduled database backups can reach this address."),
        ),
    )


def _alert_failure(recipients: list[str], problem: str) -> None:
    from core import notify

    if not recipients:
        return
    try:
        notify.send_email(
            to=recipients,
            subject="Blueworld CMS backup FAILED",
            text=f"The scheduled database backup did not complete:\n\n{problem}\n\nIt will be retried. Check the Database section of the CMS.",
        )
    except Exception:
        logger.exception("Could not send the backup failure alert either")


def run_backup(*, trigger: str, created_by: str | None = None) -> dict:
    """Make a backup, email it to the configured recipients, record the outcome. Used by 'Backup now' and the schedule."""
    with SessionLocal() as db:
        recipients = list(get_settings(db).recipients or [])
    try:
        rec = create_backup(trigger=trigger, created_by=created_by)
    except Exception as e:
        logger.exception("Backup failed")
        _record_outcome(ok=False, error=f"Backup could not be created: {e}")
        if trigger == "scheduled":
            _alert_failure(recipients, f"The backup could not be created: {e}")
        raise

    emailed, problem = email_backup(rec, recipients)
    with SessionLocal() as db:
        row = db.get(DbBackup, rec.id)
        row.emailed, row.email_error = emailed, problem
        db.commit()
    _record_outcome(ok=emailed, error=problem)
    if not emailed and trigger == "scheduled":
        _alert_failure(recipients, problem or "The backup could not be emailed.")
    return {"id": str(rec.id), "filename": rec.filename, "sizeBytes": rec.size_bytes, "emailed": emailed, "emailError": problem}


def _record_outcome(*, ok: bool, error: str | None) -> None:
    with SessionLocal() as db:
        s = get_settings(db)
        s.last_status = "ok" if ok else "failed"
        s.last_error = None if ok else (error or "Unknown error")[:1000]
        if ok:
            s.last_success_at = _now()
        db.commit()


# --------------------------------------------------------------------------- #
# the schedule
# --------------------------------------------------------------------------- #
def run_scheduled_if_due(*, respect_hour: bool = False) -> dict | None:
    """Runs a backup when one is due (every `interval_days`, default 14). Safe in several server processes: the attempt
    is claimed with one atomic UPDATE, so only one of them proceeds. Returns the result, or None when nothing was due."""
    now = _now()
    if respect_hour:
        lagos = now.astimezone(timezone(timedelta(hours=1)))
        if lagos.hour < config.BACKUP_HOUR:
            return None
    with SessionLocal() as db:
        s = get_settings(db)
        if not s.enabled or not s.recipients:
            return None
        last = _aware(s.last_success_at)
        # an hour of slack so "every 14 days" does not drift by a day each time
        if last is not None and now - last < timedelta(days=s.interval_days) - timedelta(hours=1):
            return None
        claimed = db.execute(
            update(BackupSettings)
            .where(
                BackupSettings.id == 1,
                or_(BackupSettings.last_attempt_at.is_(None), BackupSettings.last_attempt_at < now - RETRY_AFTER),
            )
            .values(last_attempt_at=now)
        ).rowcount
        db.commit()
    if not claimed:
        return None
    logger.info("Scheduled database backup starting")
    return run_backup(trigger="scheduled")


def next_due_at(s: BackupSettings) -> datetime | None:
    if not s.enabled:
        return None
    last = _aware(s.last_success_at)
    if last is None:
        return _now()
    return last + timedelta(days=s.interval_days)


# --------------------------------------------------------------------------- #
# inventory for the Database page
# --------------------------------------------------------------------------- #
def inventory(db: Session) -> dict:
    """What the database holds right now: size, every table with its rows and size, migration revision."""
    db_size = db.execute(text("SELECT pg_database_size(current_database())")).scalar() or 0
    stats = {
        r.relname: r
        for r in db.execute(
            text(
                "SELECT relname, n_live_tup AS est, pg_total_relation_size(relid) AS bytes "
                "FROM pg_stat_user_tables"
            )
        )
    }
    tables = []
    for table in sorted(Base.metadata.tables.values(), key=lambda t: t.name):
        st = stats.get(table.name)
        est = int(st.est) if st else 0
        size_bytes = int(st.bytes) if st else 0
        if est < 200_000:
            rows, approx = db.execute(text(f'SELECT count(*) FROM "{table.name}"')).scalar() or 0, False
        else:
            rows, approx = est, True  # a huge table: the quick estimate is plenty for a dashboard
        tables.append(
            {
                "name": table.name,
                "rows": int(rows),
                "approx": approx,
                "sizeBytes": size_bytes,
                "inBackup": table.name not in (ALWAYS_SKIP | set(config.BACKUP_SKIP_TABLES)),
            }
        )
    return {
        "dbSizeBytes": int(db_size),
        "revision": _alembic_revision(db.connection()),
        "tables": tables,
    }


def asset_inventory(db: Session) -> dict:
    """Every Cloudinary link (and private resume id) the database points to right now, grouped by table."""
    found: dict[str, dict[str, list]] = {}
    seen: set[str] = set()
    for table in Base.metadata.sorted_tables:
        if table.name in ASSET_SCAN_SKIP | ALWAYS_SKIP:
            continue
        # never pull file bytes (older resumes live in a binary column) into memory just to look for links
        cols = [c for c in table.c if not isinstance(c.type, LargeBinary)]
        for row in db.execute(select(*cols)).mappings():
            for col, value in row.items():
                if col == "storage_id" and table.name == "career_application_files" and value:
                    key = f"resume:{value}"
                    if key not in seen:
                        seen.add(key)
                        found.setdefault(table.name, {"links": [], "resumes": []})["resumes"].append(str(value))
                    continue
                if isinstance(value, (str, dict, list)):
                    for url in find_cloudinary_urls(value):
                        if url not in seen:
                            seen.add(url)
                            found.setdefault(table.name, {"links": [], "resumes": []})["links"].append(url)
    groups = [
        {"table": t, "linkCount": len(v["links"]), "resumeCount": len(v["resumes"]), "sample": v["links"][:5]}
        for t, v in sorted(found.items())
    ]
    return {
        "total": sum(g["linkCount"] + g["resumeCount"] for g in groups),
        "groups": groups,
    }


# --------------------------------------------------------------------------- #
# reading a backup back (used by scripts/restore_backup.py)
# --------------------------------------------------------------------------- #
def decode_cell(column, value):
    """JSON value -> what the column's type wants on insert."""
    if value is None:
        return None
    t = column.type
    if isinstance(t, LargeBinary):
        return decode_bytes(value)
    if isinstance(t, Uuid) and isinstance(value, str):
        return uuid.UUID(value)
    if isinstance(t, DateTime) and isinstance(value, str):
        return datetime.fromisoformat(value)
    if isinstance(t, Date) and not isinstance(t, DateTime) and isinstance(value, str):
        return date.fromisoformat(value)
    if isinstance(t, Numeric) and getattr(t, "asdecimal", False) and isinstance(value, str):
        return Decimal(value)
    return value
