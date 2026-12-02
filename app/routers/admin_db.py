"""Superuser-only database admin: what is stored, backups (download / email / history), and the backup schedule."""
import os
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import Field
from sqlalchemy.orm import Session

from core import config, db_backup, notify
from core.audit import CRITICAL, record
from core.deps import get_db
from core.permissions import require_superuser
from models.admin_user import AdminUser
from models.db_backup import DbBackup
from schemas.base import CamelModel

router = APIRouter(prefix="/admin/db", tags=["admin-db"])


class BackupSettingsIn(CamelModel):
    enabled: bool = True
    interval_days: int = Field(14, ge=1, le=90)
    recipients: list[str] = Field(default_factory=list, max_length=10)


class BackupSettingsOut(CamelModel):
    enabled: bool
    interval_days: int
    recipients: list[str]
    last_attempt_at: datetime | None = None
    last_success_at: datetime | None = None
    last_status: str | None = None
    last_error: str | None = None
    next_due_at: datetime | None = None


class BackupOut(CamelModel):
    id: str
    created_at: datetime
    trigger: str
    created_by: str | None = None
    filename: str
    size_bytes: int
    sha256: str
    table_count: int
    row_count: int
    asset_count: int
    encrypted: bool
    emailed: bool
    email_error: str | None = None
    stored: bool


def _backup_out(r: DbBackup) -> BackupOut:
    return BackupOut(
        id=str(r.id), created_at=r.created_at, trigger=r.trigger, created_by=r.created_by, filename=r.filename,
        size_bytes=r.size_bytes, sha256=r.sha256, table_count=r.table_count, row_count=r.row_count,
        asset_count=r.asset_count, encrypted=r.encrypted, emailed=r.emailed, email_error=r.email_error,
        stored=bool(r.stored and r.storage_path and os.path.exists(r.storage_path)),
    )


def _settings_out(s) -> BackupSettingsOut:
    return BackupSettingsOut(
        enabled=s.enabled, interval_days=s.interval_days, recipients=list(s.recipients or []),
        last_attempt_at=s.last_attempt_at, last_success_at=s.last_success_at, last_status=s.last_status,
        last_error=s.last_error, next_due_at=db_backup.next_due_at(s),
    )


def _clean_recipients(values: list[str]) -> list[str]:
    out: list[str] = []
    for v in values:
        try:
            addr = notify.normalize_sender(v)
        except ValueError as e:
            raise HTTPException(422, str(e))
        if addr and addr.lower() not in [x.lower() for x in out]:
            out.append(addr)
    return out


def _health() -> list[str]:
    """Plain-language reasons the emailed backup would not work right now (empty = all good)."""
    problems: list[str] = []
    ok, why = db_backup.email_ready()
    if not ok and why:
        problems.append(why)
    ok, why = db_backup.attachment_allowed()
    if not ok and why:
        problems.append(why)
    if config.DISABLE_SCHEDULER or config.DISABLE_BACKUP_SCHEDULE:
        problems.append("The built-in scheduler is switched off here. Backups only run when something calls /internal/backup.")
    return problems


@router.get("/overview")
def overview(db: Session = Depends(get_db), _: AdminUser = Depends(require_superuser)):
    inv = db_backup.inventory(db)
    settings = db_backup.get_settings(db)
    latest = db.query(DbBackup).order_by(DbBackup.created_at.desc()).limit(5).all()
    return {
        **inv,
        "settings": _settings_out(settings),
        "latestBackups": [_backup_out(r) for r in latest],
        "problems": _health(),
        "encryption": bool(config.BACKUP_ZIP_PASSWORD),
        "maxEmailMb": config.BACKUP_MAX_EMAIL_MB,
        "keepFiles": config.BACKUP_KEEP_FILES,
    }


@router.get("/assets")
def assets(db: Session = Depends(get_db), _: AdminUser = Depends(require_superuser)):
    """Every Cloudinary link / private resume the database points to (business units, hero slides, pages, resumes ...)."""
    return db_backup.asset_inventory(db)


@router.get("/backups", response_model=list[BackupOut])
def history(limit: int = Query(50, ge=1, le=200), db: Session = Depends(get_db), _: AdminUser = Depends(require_superuser)):
    rows = db.query(DbBackup).order_by(DbBackup.created_at.desc()).limit(limit).all()
    return [_backup_out(r) for r in rows]


@router.get("/backup/settings", response_model=BackupSettingsOut)
def get_backup_settings(db: Session = Depends(get_db), _: AdminUser = Depends(require_superuser)):
    return _settings_out(db_backup.get_settings(db))


@router.put("/backup/settings", response_model=BackupSettingsOut)
def put_backup_settings(
    payload: BackupSettingsIn, request: Request, db: Session = Depends(get_db), user: AdminUser = Depends(require_superuser)
):
    s = db_backup.get_settings(db)
    recipients = _clean_recipients(payload.recipients)
    s.enabled, s.interval_days, s.recipients = payload.enabled, payload.interval_days, recipients
    record(
        db, request, user, category=CRITICAL, action="backup_settings_changed", resource="database",
        summary=f"Backup schedule: {'every ' + str(payload.interval_days) + ' days' if payload.enabled else 'off'}, {len(recipients)} recipient(s)",
        details={"recipients": recipients, "intervalDays": payload.interval_days, "enabled": payload.enabled},
    )
    db.commit()
    db.refresh(s)
    return _settings_out(s)


@router.post("/backup/test-email")
def test_email(request: Request, db: Session = Depends(get_db), user: AdminUser = Depends(require_superuser)):
    recipients = list(db_backup.get_settings(db).recipients or [])
    if not recipients:
        raise HTTPException(400, "Add at least one recipient and save first.")
    try:
        db_backup.send_test_email(recipients)
    except Exception as e:
        raise HTTPException(502, f"The test email could not be sent: {e}")
    return {"sent": True, "to": recipients}


@router.post("/backup/run")
def run_now(request: Request, db: Session = Depends(get_db), user: AdminUser = Depends(require_superuser)):
    """Make a backup now and email it to the configured recipients."""
    try:
        result = db_backup.run_backup(trigger="manual", created_by=user.email)
    except db_backup.BackupBusy as e:
        raise HTTPException(409, str(e))
    except Exception as e:
        raise HTTPException(500, f"The backup failed: {e}")
    record(
        db, request, user, category=CRITICAL, action="backup_created", resource="database", resource_id=result["id"],
        summary=f"Backup {result['filename']} created manually (emailed={result['emailed']})",
    )
    db.commit()
    return result


@router.get("/backup/download")
def download_new(request: Request, db: Session = Depends(get_db), user: AdminUser = Depends(require_superuser)):
    """Builds a fresh backup and sends it to the browser (not emailed). Use this to grab a copy before risky changes."""
    try:
        rec = db_backup.create_backup(trigger="manual", created_by=user.email)
    except db_backup.BackupBusy as e:
        raise HTTPException(409, str(e))
    except Exception as e:
        raise HTTPException(500, f"The backup failed: {e}")
    record(
        db, request, user, category=CRITICAL, action="backup_downloaded", resource="database", resource_id=rec.id,
        summary=f"Backup {rec.filename} created and downloaded",
    )
    db.commit()
    return FileResponse(rec.storage_path, filename=rec.filename, media_type="application/zip")


@router.get("/backups/{backup_id}/download")
def download_existing(backup_id: str, request: Request, db: Session = Depends(get_db), user: AdminUser = Depends(require_superuser)):
    try:
        rec = db.get(DbBackup, uuid.UUID(backup_id))
    except ValueError:
        rec = None
    if not rec:
        raise HTTPException(404, "Backup not found")
    if not (rec.stored and rec.storage_path and os.path.exists(rec.storage_path)):
        raise HTTPException(410, "That file is no longer on the server (only the newest few are kept). Use 'Download new backup'.")
    record(
        db, request, user, category=CRITICAL, action="backup_downloaded", resource="database", resource_id=rec.id,
        summary=f"Backup {rec.filename} downloaded",
    )
    db.commit()
    return FileResponse(rec.storage_path, filename=rec.filename, media_type="application/zip")
