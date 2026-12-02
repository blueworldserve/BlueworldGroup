"""
Single source of truth for "who may change what".

The CMS frontend receives the result as `writable` on /auth/me and /auth/login,
so the buttons it shows can never drift from what the API actually enforces.
Every role can READ every section; this table only controls WRITES.
"""
from fastapi import Depends, HTTPException, status

from core.deps import get_current_user, require_role
from models.admin_user import AdminRole as R, AdminUser

ALL_ROLES = (R.admin, R.editor, R.sales, R.hr, R.viewer)

# resource key -> roles allowed to create / edit / delete in it (admin is always included)
WRITE_ROLES: dict[str, tuple[R, ...]] = {
    "hero-slides":       (R.admin, R.editor),
    "business-units":    (R.admin, R.editor),
    "pages":             (R.admin, R.editor),
    "country-showcases": (R.admin, R.editor),
    "company-apps":      (R.admin, R.editor),
    "team":              (R.admin, R.editor),
    "settings":          (R.admin, R.editor),
    "media":             (R.admin, R.editor),             # rename / delete library items
    "media-upload":      (R.admin, R.editor, R.sales),    # upload / register images (sales need it for products + blog covers)
    "products":          (R.admin, R.editor, R.sales),
    "blog-posts":        (R.admin, R.editor, R.sales),
    "jobs":              (R.admin, R.editor, R.hr),
    "inbox":             (R.admin, R.editor, R.sales),
}

# Who may SEE each section of the CMS. Anything not listed is visible to every role.
# A section a role is not listed for is hidden from their menu entirely AND refused by the API.
_E = (R.admin, R.editor)
READ_ROLES: dict[str, tuple[R, ...]] = {
    "hero-slides":        _E + (R.viewer,),
    "business-units":     _E + (R.viewer,),
    "pages":              _E + (R.viewer,),
    "country-showcases":  _E + (R.viewer,),
    "team":               _E + (R.viewer,),
    "products":           _E + (R.sales, R.viewer),
    "blog-posts":         _E + (R.sales, R.viewer),
    "jobs":               _E + (R.hr, R.viewer),
    "media":              _E + (R.sales, R.viewer),
    "inbox":              _E + (R.sales,),
    "applications":       _E + (R.hr,),
    "responses":          _E + (R.hr,),
    "analytics":          _E,
    "company-apps-admin": _E,   # the Company Apps manager (everyone still sees the apps launcher)
    "settings":           _E,
    "access-requests":    (R.admin,),
    "audit":              (R.admin,),
    "database":           (),          # superuser only (see SUPERUSER_ONLY): no role is listed on purpose
}
# Sections that even a plain admin never sees. Only the superuser (Master Key) does.
SUPERUSER_ONLY = frozenset({"database"})
# Every key the CMS menu knows about ("dashboard" and anything unlisted is open to all roles).
SECTION_KEYS = ("dashboard",) + tuple(READ_ROLES)

require_read = require_role(*ALL_ROLES)


def require_read_of(resource: str):
    return require_role(*READ_ROLES.get(resource, ALL_ROLES))
require_admin = require_role(R.admin)
# Applicants' details and resumes are personal data: only people who hire may see them.
require_applications_access = require_role(R.admin, R.editor, R.hr)


def require_write(resource: str):
    return require_role(*WRITE_ROLES[resource])


def require_superuser(user: AdminUser = Depends(get_current_user)) -> AdminUser:
    if not user.is_superuser:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the superuser can do this")
    return user


def writable_resources(role: R, is_superuser: bool = False) -> list[str]:
    if is_superuser or role == R.admin:
        return sorted(WRITE_ROLES)
    return sorted(k for k, roles in WRITE_ROLES.items() if role in roles)


def readable_resources(role: R, is_superuser: bool = False) -> list[str]:
    if is_superuser:
        return list(SECTION_KEYS)
    if role == R.admin:
        return [k for k in SECTION_KEYS if k not in SUPERUSER_ONLY]
    return [k for k in SECTION_KEYS if k not in SUPERUSER_ONLY and role in READ_ROLES.get(k, ALL_ROLES)]
