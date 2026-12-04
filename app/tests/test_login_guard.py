import pytest

from core import login_guard


@pytest.fixture(autouse=True)
def fresh_counters():
    login_guard._by_ip_email.clear()
    login_guard._by_email.clear()
    yield
    login_guard._by_ip_email.clear()
    login_guard._by_email.clear()


def test_locks_after_five_failures_from_one_ip():
    for _ in range(login_guard.MAX_PER_IP_AND_EMAIL - 1):
        login_guard.register_failure("1.1.1.1", "boss@example.com")
    assert not login_guard.is_locked("1.1.1.1", "boss@example.com")
    login_guard.register_failure("1.1.1.1", "boss@example.com")
    assert login_guard.is_locked("1.1.1.1", "boss@example.com")


def test_attacker_cannot_lock_the_real_admin_out_from_another_ip():
    for _ in range(login_guard.MAX_PER_IP_AND_EMAIL):
        login_guard.register_failure("6.6.6.6", "boss@example.com")
    assert login_guard.is_locked("6.6.6.6", "boss@example.com")
    assert not login_guard.is_locked("2.2.2.2", "boss@example.com")


def test_many_ips_against_one_email_hit_the_per_email_ceiling():
    for i in range(login_guard.MAX_PER_EMAIL):
        login_guard.register_failure(f"10.0.0.{i}", "boss@example.com")
    assert login_guard.is_locked("99.99.99.99", "boss@example.com")


def test_email_is_case_and_space_insensitive():
    for _ in range(login_guard.MAX_PER_IP_AND_EMAIL):
        login_guard.register_failure("1.1.1.1", "Boss@Example.com ")
    assert login_guard.is_locked("1.1.1.1", "boss@example.com")


def test_success_clears_the_per_visitor_counter_only():
    for _ in range(login_guard.MAX_PER_IP_AND_EMAIL):
        login_guard.register_failure("1.1.1.1", "boss@example.com")
    login_guard.clear("1.1.1.1", "boss@example.com")
    assert not login_guard.is_locked("1.1.1.1", "boss@example.com")
    assert len(login_guard._by_email["boss@example.com"]) == login_guard.MAX_PER_IP_AND_EMAIL
