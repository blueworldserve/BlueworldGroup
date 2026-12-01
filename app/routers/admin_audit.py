import re
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from core.deps import get_db
from core.permissions import require_admin
from models.admin_user import AdminUser
from models.audit_log import AuditLog
from schemas.audit import AuditLogOut, AuditPage

router = APIRouter(prefix="/admin/audit", tags=["admin-audit"])

_EMAIL = re.compile(r"[A-Za-z0-9._%+'\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")


def _names_for(db: Session, rows: list[AuditLog]) -> dict[str, str]:
    """email (lower-case) -> the person's name, for every known account mentioned on this page of the log."""
    emails: set[str] = set()
    for r in rows:
        if r.actor_email:
            emails.add(r.actor_email.strip().lower())
        emails.update(m.lower() for m in _EMAIL.findall(r.summary or ""))
    if not emails:
        return {}
    users = db.query(AdminUser).filter(func.lower(AdminUser.email).in_(emails)).all()
    return {u.email.lower(): (u.full_name or "").strip() or u.email.split("@")[0] for u in users}


def _out(r: AuditLog, names: dict[str, str]) -> AuditLogOut:
    """Same entry, but with people shown by name. Stored rows keep the email (needed as evidence); only the reply changes."""
    out = AuditLogOut.model_validate(r)
    out.summary = _EMAIL.sub(lambda m: names.get(m.group(0).lower(), m.group(0)), out.summary)
    out.actor_name = names.get((r.actor_email or "").strip().lower())
    return out


@router.get("", response_model=AuditPage)
def list_audit(
    category: str | None = Query(None, pattern="^(critical|activity)$"),
    q: str | None = Query(None, max_length=100),
    since: datetime | None = Query(None, description="Only entries at or after this time"),
    until: datetime | None = Query(None, description="Only entries before this time"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    _=Depends(require_admin),
):
    query = db.query(AuditLog)
    if category:
        query = query.filter(AuditLog.category == category)
    if q:
        like = f"%{q.strip()}%"
        # Search by a person's NAME too: find the accounts whose name matches, then their emails in the log.
        by_name = db.query(func.lower(AdminUser.email)).filter(AdminUser.full_name.ilike(like))
        query = query.filter(or_(AuditLog.summary.ilike(like), AuditLog.actor_email.ilike(like),
                                 func.lower(AuditLog.actor_email).in_(by_name),
                                 AuditLog.resource.ilike(like), AuditLog.action.ilike(like)))
    if since:
        query = query.filter(AuditLog.created_at >= since)
    if until:
        query = query.filter(AuditLog.created_at < until)
    total = query.count()
    rows = query.order_by(AuditLog.created_at.desc()).offset(offset).limit(limit).all()
    names = _names_for(db, rows)
    return AuditPage(items=[_out(r, names) for r in rows], total=total)