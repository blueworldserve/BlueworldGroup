from core import permissions as p
from models.admin_user import AdminRole as R


def test_admin_can_write_everything_and_viewer_nothing():
    assert p.writable_resources(R.admin) == sorted(p.WRITE_ROLES)
    assert p.writable_resources(R.viewer) == []


def test_every_write_rule_includes_admin():
    for resource, roles in p.WRITE_ROLES.items():
        assert R.admin in roles, resource


def test_hr_can_only_manage_jobs():
    assert p.writable_resources(R.hr) == ["jobs"]


def test_sales_cannot_touch_site_structure():
    writable = p.writable_resources(R.sales)
    for forbidden in ("pages", "team", "settings", "hero-slides", "business-units"):
        assert forbidden not in writable
    for allowed in ("products", "blog-posts", "inbox", "media-upload"):
        assert allowed in writable


def test_database_section_is_superuser_only():
    assert "database" not in p.readable_resources(R.admin)
    assert "database" not in p.readable_resources(R.editor)
    assert "database" not in p.readable_resources(R.viewer)
    assert "database" in p.readable_resources(R.admin, is_superuser=True)


def test_every_role_sees_the_dashboard():
    for role in R:
        assert "dashboard" in p.readable_resources(role)


def test_read_rules_only_mention_known_roles():
    known = set(R)
    for resource, roles in p.READ_ROLES.items():
        assert set(roles) <= known, resource
