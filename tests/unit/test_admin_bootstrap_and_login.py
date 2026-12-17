"""Tests for empty-database Admin bootstrap, password reset, login, cookies, and CSRF."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, select

from app.core.rate_limit import limiter
from app.db.models import Role, User, UserSession
from app.modules.audit import service as audit
from app.modules.auth.dependencies import ALL_ROLES, SESSION_COOKIE_NAME
from scripts.create_user import (
    create_user_account,
    ensure_standard_roles,
    reset_user_password,
)


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


def test_admin_bootstrap_on_empty_roles_authenticates_with_cookie_and_csrf(client, db):
    # Ensure roles/users start empty inside the rolled-back test savepoint
    assert db.scalar(select(Role.id).limit(1)) is None

    admin_pw = "StrongAdminPass!2026"
    created = create_user_account(
        db,
        username="Admin",
        full_name="System Administrator",
        role_name="Admin",
        password=admin_pw,
    )

    # Username normalized to lowercase and all 7 standard roles seeded
    assert created.username == "admin"
    assert created.is_active is True
    assert created.password_hash.startswith("$argon2")
    seeded_roles = set(db.scalars(select(Role.name)).all())
    assert seeded_roles == set(ALL_ROLES)

    # 1. Incorrect password is rejected with generic 401
    bad_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "admin", "password": "WrongPassword!999"},
    )
    assert bad_resp.status_code == 401
    assert bad_resp.json()["detail"] == "Invalid username or password."
    assert SESSION_COOKIE_NAME not in bad_resp.cookies

    # 2. Correct credentials succeed, issue HttpOnly session cookie, and return CSRF token
    ok_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "admin", "password": admin_pw},
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["requires_2fa"] is False
    assert body["user"]["username"] == "admin"
    assert body["user"]["role"] == "Admin"
    csrf_token = body["csrf_token"]
    assert len(csrf_token) >= 32

    set_cookie_header = ok_resp.headers.get("set-cookie", "").lower()
    assert SESSION_COOKIE_NAME.lower() in set_cookie_header
    assert "httponly" in set_cookie_header
    assert "samesite=lax" in set_cookie_header

    # 3. Authenticated Admin can query /auth/me and Admin-only /users/roles
    me_resp = client.get("/api/v1/auth/me")
    assert me_resp.status_code == 200
    assert me_resp.json()["role"] == "Admin"

    roles_resp = client.get("/api/v1/users/roles")
    assert roles_resp.status_code == 200
    assert {r["name"] for r in roles_resp.json()} == set(ALL_ROLES)

    # 4. CSRF protection remains enforced on state-changing requests
    no_csrf_logout = client.post("/api/v1/auth/logout")
    assert no_csrf_logout.status_code == 403

    csrf_logout = client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": csrf_token},
    )
    assert csrf_logout.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401


def test_inactive_admin_cannot_authenticate_and_password_reset_recovers_locked_account(
    client, db
):
    old_pw = "InitialAdminPass!123"
    new_pw = "RotatedAdminPass!456"

    admin = create_user_account(
        db,
        username="admin.reset",
        full_name="Resettable Admin",
        role_name="Admin",
        password=old_pw,
    )

    # Establish an active session before locking/deactivating
    first_login = client.post(
        "/api/v1/auth/login",
        json={"username": "admin.reset", "password": old_pw},
    )
    assert first_login.status_code == 200
    old_cookie = client.cookies.get(SESSION_COOKIE_NAME)
    assert old_cookie

    # Mark account inactive -> login with valid password must be rejected
    admin.is_active = False
    admin.failed_login_attempts = 5
    admin.locked_until = datetime.now(timezone.utc) + timedelta(minutes=15)
    db.flush()

    client.cookies.clear()
    inactive_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "admin.reset", "password": old_pw},
    )
    assert inactive_resp.status_code == 401
    assert inactive_resp.json()["detail"] == "Invalid username or password."

    # Safe password reset with --activate clears lockout, revokes prior sessions, and rotates hash
    reset_user_password(
        db,
        username="admin.reset",
        new_password=new_pw,
        activate=True,
    )

    # Prior session cookie was revoked by reset_user_password
    client.cookies.set(SESSION_COOKIE_NAME, old_cookie)
    assert client.get("/api/v1/auth/me").status_code == 401
    client.cookies.clear()

    # Old password no longer works
    old_pw_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "admin.reset", "password": old_pw},
    )
    assert old_pw_resp.status_code == 401

    # New password succeeds and audit hash chain remains valid
    new_pw_resp = client.post(
        "/api/v1/auth/login",
        json={"username": "admin.reset", "password": new_pw},
    )
    assert new_pw_resp.status_code == 200
    assert new_pw_resp.json()["user"]["role"] == "Admin"
    assert audit.verify_chain(db).ok is True
