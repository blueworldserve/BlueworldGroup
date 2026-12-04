from datetime import timedelta

import jwt

from core import config, security


def test_password_hash_roundtrip():
    hashed = security.hash_password("correct horse battery")
    assert hashed != "correct horse battery"
    assert security.verify_password("correct horse battery", hashed)
    assert not security.verify_password("wrong password", hashed)


def test_access_and_refresh_tokens_carry_type_and_version():
    access = security.decode_token(security.create_access_token("42", version=3))
    refresh = security.decode_token(security.create_refresh_token("42", version=3))
    assert access["sub"] == "42" and access["type"] == "access" and access["tv"] == 3
    assert refresh["sub"] == "42" and refresh["type"] == "refresh" and refresh["tv"] == 3


def test_tampered_token_is_rejected():
    token = security.create_access_token("42")
    assert security.decode_token(token + "x") is None
    assert security.decode_token("not-a-token") is None


def test_token_signed_with_another_secret_is_rejected():
    forged = jwt.encode({"sub": "1", "type": "access", "tv": 0}, "some-other-secret-value-0123456789", algorithm="HS256")
    assert security.decode_token(forged) is None


def test_expired_token_is_rejected():
    token = security._create_token("42", timedelta(seconds=-5), "access")
    assert security.decode_token(token) is None


def test_none_algorithm_token_is_rejected():
    unsigned = jwt.encode({"sub": "1", "type": "access", "tv": 0}, None, algorithm="none")
    assert security.decode_token(unsigned) is None
    assert config.JWT_ALGORITHM != "none"
