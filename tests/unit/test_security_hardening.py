"""Audit trail, login lockout, idle timeout and HTTP hardening."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.core.config import settings
from app.core.rate_limit import limiter
from app.db.models import Role, User, UserSession
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.auth.dependencies import SESSION_IDLE_TIMEOUT
from app.modules.auth.security import hash_password

PASSWORD = "TestPassword!123"


@pytest.fixture(autouse=True)
def reset_rate_limit():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def make_user(db):
    def _make(username="doc.hard", role_name="Doctor", is_active=True):
        role = db.query(Role).filter(Role.name == role_name).first()
        if role is None:
            role = Role(name=role_name)
            db.add(role)
            db.flush()
        user = User(
            full_name=f"Full {username}",
            username=username,
            password_hash=hash_password(PASSWORD),
            role_id=role.id,
            is_active=is_active,
        )
        db.add(user)
        db.flush()
        return user

    return _make


def login(client, username, password=PASSWORD):
    return client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )


def audit_rows(db, action=None):
    stmt = select(AuditLog).order_by(AuditLog.id)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    return list(db.execute(stmt).scalars())


# --------------------------------------------------------------- audit trail


def test_successful_login_is_audited_and_recorded(client, db, make_user):
    user = make_user()

    response = login(client, "doc.hard")

    assert response.status_code == 200
    rows = audit_rows(db, audit.LOGIN_SUCCESS)
    assert len(rows) == 1
    assert rows[0].actor_user_id == user.id
    assert rows[0].actor_role == "Doctor"
    assert rows[0].outcome == "success"

    db.refresh(user)
    assert user.last_login_at is not None
    session = db.execute(select(UserSession)).scalars().one()
    assert session.client_type == "web"


def test_failed_logins_are_audited_without_the_password(client, db, make_user):
    make_user()

    login(client, "doc.hard", password="WrongPassword!999")
    login(client, "nobody.here")

    rows = audit_rows(db, audit.LOGIN_FAILED)
    assert [r.details["reason"] for r in rows] == ["bad_password", "unknown_user"]
    assert rows[1].actor_user_id is None
    assert rows[1].actor_username == "nobody.here"
    assert "WrongPassword" not in str(rows[0].details)


def test_audit_details_redact_sensitive_keys(db):
    entry = audit.record(
        db,
        action="test.event",
        details={"password": "hunter2", "cnic": "1234567890123", "note": "ok"},
    )

    assert entry.details["password"] == "[redacted]"
    assert entry.details["cnic"] == "[redacted]"
    assert entry.details["note"] == "ok"


def test_hash_chain_verifies_and_detects_tampering(db):
    for index in range(4):
        audit.record(db, action="test.event", details={"n": index})

    assert audit.verify_chain(db).ok is True
    assert audit.verify_chain(db).rows_checked >= 4

    target = audit_rows(db, "test.event")[1]
    # The append-only trigger normally blocks this; disable it only inside
    # this test's transaction to prove tampering would be detected.
    db.execute(text("ALTER TABLE audit_logs DISABLE TRIGGER USER"))
    db.execute(
        text("UPDATE audit_logs SET action = 'forged' WHERE id = :id"),
        {"id": target.id},
    )
    db.expire_all()

    result = audit.verify_chain(db)
    assert result.ok is False
    assert result.first_bad_id == target.id


def test_audit_table_is_append_only(db):
    entry = audit.record(db, action="test.event")

    with pytest.raises(DBAPIError):
        with db.begin_nested():
            db.execute(
                text("UPDATE audit_logs SET action = 'x' WHERE id = :id"),
                {"id": entry.id},
            )

    with pytest.raises(DBAPIError):
        with db.begin_nested():
            db.execute(
                text("DELETE FROM audit_logs WHERE id = :id"), {"id": entry.id}
            )


# ------------------------------------------------------------------ lockout


def test_account_locks_after_repeated_failures(client, db, make_user):
    user = make_user()

    for _ in range(settings.login_max_failed_attempts):
        assert login(client, "doc.hard", "WrongPassword!999").status_code == 401

    db.refresh(user)
    assert user.locked_until is not None
    assert len(audit_rows(db, audit.LOGIN_LOCKED)) == 1

    # Even the correct password is refused while locked, with the same
    # generic message as any other failure.
    locked = login(client, "doc.hard")
    wrong = login(client, "doc.hard", "WrongPassword!999")
    assert locked.status_code == 401
    assert locked.json() == wrong.json()
    assert audit_rows(db, audit.LOGIN_FAILED)[-2].details["reason"] == (
        "account_locked"
    )


def test_lock_expires_and_successful_login_resets_counter(client, db, make_user):
    user = make_user()
    user.failed_login_attempts = settings.login_max_failed_attempts
    user.locked_until = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.flush()

    assert login(client, "doc.hard").status_code == 200

    db.refresh(user)
    assert user.failed_login_attempts == 0
    assert user.locked_until is None


def test_failures_below_threshold_do_not_lock(client, db, make_user):
    user = make_user()

    for _ in range(settings.login_max_failed_attempts - 1):
        login(client, "doc.hard", "WrongPassword!999")

    assert login(client, "doc.hard").status_code == 200
    db.refresh(user)
    assert user.failed_login_attempts == 0


def test_admin_can_unlock_a_locked_account(client, db, make_user):
    locked = make_user("locked.doc")
    locked.failed_login_attempts = settings.login_max_failed_attempts
    locked.locked_until = datetime.now(timezone.utc) + timedelta(minutes=10)
    make_user("admin.hard", role_name="Admin")
    db.flush()

    admin_login = login(client, "admin.hard")
    csrf = admin_login.json()["csrf_token"]

    response = client.post(
        f"/api/v1/users/{locked.id}/unlock", headers={"X-CSRF-Token": csrf}
    )

    assert response.status_code == 200
    assert audit_rows(db, audit.USER_UNLOCKED)[0].entity_id == str(locked.id)

    limiter._storage.reset()
    client.cookies.clear()
    assert login(client, "locked.doc").status_code == 200


def test_non_admin_cannot_unlock_and_denial_is_audited(client, db, make_user):
    target = make_user("target.doc")
    make_user("other.doc")
    csrf = login(client, "other.doc").json()["csrf_token"]

    response = client.post(
        f"/api/v1/users/{target.id}/unlock", headers={"X-CSRF-Token": csrf}
    )

    assert response.status_code == 403
    denied = audit_rows(db, audit.PERMISSION_DENIED)
    assert len(denied) == 1
    assert denied[0].outcome == "denied"
    assert denied[0].actor_username == "other.doc"
    assert "Admin" in denied[0].details["required_roles"]


# ------------------------------------------------------------- idle timeout


def _only_session(db):
    return db.execute(select(UserSession)).scalars().one()


def test_idle_session_is_rejected_revoked_and_audited(client, db, make_user):
    make_user()
    login(client, "doc.hard")
    session = _only_session(db)
    session.last_seen_at = datetime.now(timezone.utc) - SESSION_IDLE_TIMEOUT - (
        timedelta(minutes=1)
    )
    db.flush()

    response = client.get("/api/v1/auth/me")

    assert response.status_code == 401
    assert "inactivity" in response.json()["detail"].lower()
    db.refresh(session)
    assert session.revoked_at is not None
    assert len(audit_rows(db, audit.SESSION_IDLE_EXPIRED)) == 1
    # And it stays dead afterwards.
    assert client.get("/api/v1/auth/me").status_code == 401


def test_activity_refreshes_last_seen(client, db, make_user):
    make_user()
    login(client, "doc.hard")
    session = _only_session(db)
    stale = datetime.now(timezone.utc) - timedelta(minutes=5)
    session.last_seen_at = stale
    db.flush()

    assert client.get("/api/v1/auth/me").status_code == 200

    db.refresh(session)
    assert session.last_seen_at > stale + timedelta(minutes=4)


# ------------------------------------------------------- admin audit access


def test_admin_audit_endpoints_and_role_restriction(client, db, make_user):
    make_user("admin.hard", role_name="Admin")
    make_user("doc.hard")

    login(client, "admin.hard")
    listing = client.get("/api/v1/audit-logs", params={"action": audit.LOGIN_SUCCESS})
    assert listing.status_code == 200
    assert listing.json()[0]["action"] == audit.LOGIN_SUCCESS
    assert "prev_hash" not in listing.json()[0]

    verify = client.get("/api/v1/audit-logs/verify")
    assert verify.status_code == 200
    assert verify.json()["ok"] is True

    client.cookies.clear()
    limiter._storage.reset()
    login(client, "doc.hard")
    assert client.get("/api/v1/audit-logs").status_code == 403


def test_user_management_actions_are_audited(client, db, make_user):
    make_user("admin.hard", role_name="Admin")
    doctor_role = Role(name="Pharmacy Assistant")
    db.add(doctor_role)
    db.flush()
    csrf = login(client, "admin.hard").json()["csrf_token"]
    headers = {"X-CSRF-Token": csrf}

    created = client.post(
        "/api/v1/users",
        headers=headers,
        json={
            "full_name": "New Pharmacist",
            "username": "new.pharm",
            "password": "AnotherLongPass!1",
            "role_id": doctor_role.id,
        },
    )
    assert created.status_code == 201
    new_id = created.json()["id"]

    status = client.patch(
        f"/api/v1/users/{new_id}/status",
        headers=headers,
        json={"is_active": False},
    )
    assert status.status_code == 200

    created_rows = audit_rows(db, audit.USER_CREATED)
    assert created_rows[0].entity_id == str(new_id)
    assert created_rows[0].actor_username == "admin.hard"
    assert "AnotherLongPass" not in str(created_rows[0].details)
    assert audit_rows(db, audit.USER_STATUS_CHANGED)[0].details == {
        "is_active": False
    }


def test_logout_is_audited(client, db, make_user):
    make_user()
    csrf = login(client, "doc.hard").json()["csrf_token"]

    response = client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf})

    assert response.status_code in (200, 204)
    assert len(audit_rows(db, audit.LOGOUT)) == 1


# ------------------------------------------------------------ HTTP hardening


def test_api_responses_carry_security_headers(client, make_user):
    make_user()

    response = login(client, "doc.hard", "WrongPassword!999")

    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert response.headers["Cache-Control"] == "no-store"
    assert response.headers["Referrer-Policy"] == "no-referrer"
    assert response.headers["X-Request-ID"]


def test_api_docs_default_off_in_production(monkeypatch):
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "enable_api_docs", None)
    assert settings.docs_enabled is False

    monkeypatch.setattr(settings, "enable_api_docs", True)
    assert settings.docs_enabled is True

    monkeypatch.setattr(settings, "app_env", "development")
    monkeypatch.setattr(settings, "enable_api_docs", None)
    assert settings.docs_enabled is True
