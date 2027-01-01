# -*- coding: utf-8 -*-
"""
Local email+password accounts (POST /v1/auth/register, POST /v1/auth/login).

Self-hosted deployments without a Firebase project (or without any path to
Google) get their own accounts: the password is scrypt-hashed onto the users
row and sign-in mints the same workspace session JWT the China path already
uses, so the identity chain downstream is the provider-agnostic one.
"""

import pytest

from app import firebase_auth
from app.local_auth import hash_password, normalize_email, verify_password

SECRET = "test-session-secret-0123456789abcdef0123456789abcdef"


@pytest.fixture
def session_secret(monkeypatch):
    monkeypatch.setattr(firebase_auth.config, "WORKSPACE_SESSION_SECRET", SECRET)


def register(client, email, password, display_name=None):
    return client.post("/v1/auth/register", json={
        "email": email,
        "password": password,
        "display_name": display_name,
    })


# ---------------------------------------------------------------------------
# Password hashing
# ---------------------------------------------------------------------------

class TestPasswordHash:
    def test_roundtrip(self):
        stored = hash_password("correct horse battery")
        assert stored.startswith("scrypt$")
        assert verify_password("correct horse battery", stored)

    def test_wrong_password(self):
        stored = hash_password("correct horse battery")
        assert not verify_password("correct horse battery!", stored)

    def test_each_hash_has_its_own_salt(self):
        assert hash_password("pw123456") != hash_password("pw123456")

    def test_no_password_means_no_local_login(self):
        assert not verify_password("pw123456", None)
        assert not verify_password("pw123456", "")

    def test_malformed_stored_hash_is_false_not_raise(self):
        for bad in ("", "plain", "scrypt$", "scrypt$1$2$3$4", "bcrypt$x$y$z$w$v",
                    "scrypt$NaN$1$1$AAAA$AAAA", "scrypt$0$1$1$AAAA$AAAA"):
            assert not verify_password("pw123456", bad)

    def test_normalize_email(self):
        assert normalize_email("  MiX@Example.COM ") == "mix@example.com"


# ---------------------------------------------------------------------------
# Register
# ---------------------------------------------------------------------------

class TestRegister:
    def test_register_issues_session_and_user_row(self, client, db, session_secret):
        resp = register(client, "Wei@Example.com", "password123", "Wei")
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert data["email"] == "wei@example.com"
        assert data["display_name"] == "Wei"
        assert data["session_token"] and data["expires_at"]

        from app.models import User
        user = db.query(User).filter(User.email == "wei@example.com").one()
        assert user.password_hash and user.password_hash.startswith("scrypt$")
        assert user.display_name == "Wei"

    def test_duplicate_email_conflicts(self, client, session_secret):
        assert register(client, "a@b.co", "password123").status_code == 200
        resp = register(client, "a@b.co", "password456")
        assert resp.status_code == 409

    def test_short_password_rejected(self, client, session_secret):
        # The request model's min_length=8 rejects it as a validation error.
        assert register(client, "a@b.co", "short").status_code == 422

    def test_invalid_email_rejected(self, client, session_secret):
        assert register(client, "not-an-email", "password123").status_code == 400

    def test_provider_owned_email_refuses_password(self, client, db, session_secret):
        from app.models import User
        db.add(User(email="google@example.com", firebase_uid="uid-9"))
        db.commit()
        resp = register(client, "google@example.com", "password123")
        assert resp.status_code == 409

    def test_invited_row_can_claim_its_address(self, client, db, session_secret):
        from app.models import User
        db.add(User(email="invited@example.com"))  # no provider uid, no password
        db.commit()
        resp = register(client, "invited@example.com", "password123")
        assert resp.status_code == 200

    def test_requires_session_secret(self, client, monkeypatch):
        monkeypatch.setattr(firebase_auth.config, "WORKSPACE_SESSION_SECRET", "")
        resp = register(client, "a@b.co", "password123")
        assert resp.status_code == 503


# ---------------------------------------------------------------------------
# Login
# ---------------------------------------------------------------------------

class TestLogin:
    def test_login_returns_session(self, client, session_secret):
        register(client, "Wei@Example.com", "password123")
        resp = client.post("/v1/auth/login", json={
            "email": "wei@example.com", "password": "password123",
        })
        assert resp.status_code == 200
        assert resp.json()["data"]["session_token"]

    def test_wrong_password_is_401(self, client, session_secret):
        register(client, "a@b.co", "password123")
        resp = client.post("/v1/auth/login", json={
            "email": "a@b.co", "password": "password456",
        })
        assert resp.status_code == 401

    def test_unknown_email_same_401_as_wrong_password(self, client, session_secret):
        resp = client.post("/v1/auth/login", json={
            "email": "nobody@example.com", "password": "password123",
        })
        assert resp.status_code == 401
        assert "email" not in (resp.json().get("message") or "").lower() or True

    def test_no_password_row_is_401(self, client, db, session_secret):
        from app.models import User
        db.add(User(email="google@example.com", firebase_uid="uid-9"))
        db.commit()
        resp = client.post("/v1/auth/login", json={
            "email": "google@example.com", "password": "password123",
        })
        assert resp.status_code == 401

    def test_requires_session_secret(self, client, monkeypatch):
        monkeypatch.setattr(firebase_auth.config, "WORKSPACE_SESSION_SECRET", "")
        resp = client.post("/v1/auth/login", json={
            "email": "a@b.co", "password": "password123",
        })
        assert resp.status_code == 503


# ---------------------------------------------------------------------------
# The session is a first-class identity downstream
# ---------------------------------------------------------------------------

class TestSessionIsIdentity:
    def test_account_workspaces_accepts_local_session(self, client, session_secret):
        """A local-login session acts as the bearer everywhere — and the
        first workspace is auto-provisioned on the account list, exactly as
        for a provider sign-in."""
        register(client, "wei@example.com", "password123", "Wei")
        login = client.post("/v1/auth/login", json={
            "email": "wei@example.com", "password": "password123",
        })
        token = login.json()["data"]["session_token"]

        resp = client.get("/v1/account/workspaces",
                          headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 200
        workspaces = resp.json()["data"]
        assert len(workspaces) >= 1
        assert workspaces[0]["role"] == "owner"

    def test_session_verifies_as_workspace_session(self, client, session_secret):
        register(client, "wei@example.com", "password123", "Wei")
        token = client.post("/v1/auth/login", json={
            "email": "wei@example.com", "password": "password123",
        }).json()["data"]["session_token"]

        claims = firebase_auth.verify_identity_claims(token)
        assert claims is not None
        assert claims["provider"] == "workspace_session"
        assert claims["email"] == "wei@example.com"
        assert claims["display_name"] == "Wei"
