"""PostgreSQL E2E tests for 2FA flows and real loopback TCP SMTP wire tests."""

from datetime import datetime, timedelta, timezone
from email import policy
from email.parser import BytesParser
import socket
import threading

import pytest
from sqlalchemy import select

from app.core.config import Settings, settings
from app.core.email import EmailDeliveryError, SmtpEmailService
from app.core.rate_limit import limiter
from app.db.models import AuthOtpChallenge, Role, User, UserSecuritySettings, UserSession
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.auth import service as auth_service
from app.modules.auth.dependencies import SESSION_COOKIE_NAME
from app.modules.auth.security import hash_password


PASSWORD = "ValidPgPassword!123"


@pytest.fixture(autouse=True)
def reset_limits():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def pg_user(db):
    def _create(
        *,
        username="pg.2fa.doc",
        role_name="Doctor",
        email: str | None = None,
        email_verified: bool = False,
        enable_2fa: bool = False,
    ):
        role = db.execute(select(Role).where(Role.name == role_name)).scalar_one_or_none()
        if role is None:
            role = Role(name=role_name)
            db.add(role)
            db.flush()

        user = User(
            full_name=f"PG {username}",
            username=username,
            password_hash=hash_password(PASSWORD),
            role_id=role.id,
            is_active=True,
        )
        db.add(user)
        db.flush()

        if email is not None or enable_2fa:
            db.add(
                UserSecuritySettings(
                    user_id=user.id,
                    email=email,
                    email_verified_at=(
                        datetime.now(timezone.utc) if (email and email_verified) else None
                    ),
                    is_2fa_enabled=enable_2fa,
                    two_factor_method="email",
                    two_factor_enabled_at=(
                        datetime.now(timezone.utc) if enable_2fa else None
                    ),
                )
            )
            db.flush()
        return user

    return _create


class _CaptureMailer:
    def __init__(self):
        self.sent: list[dict] = []

    def send_login_otp(self, **kwargs):
        self.sent.append({"kind": "login_otp", **kwargs})

    def send_email_verification(self, **kwargs):
        self.sent.append({"kind": "email_verification", **kwargs})

    def send_security_alert(self, **kwargs):
        self.sent.append({"kind": "security_alert", **kwargs})


def test_real_tcp_smtp_wire_delivery_and_timeout_handling():
    """Exercise real smtplib.SMTP TCP socket, EHLO, AUTH, MIME HTML+text, and timeout."""
    received_raw = bytearray()
    auth_seen = []

    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.bind(("127.0.0.1", 0))
    srv.listen(2)
    port = srv.getsockname()[1]

    def _serve_smtp_once():
        conn, _ = srv.accept()
        with conn:
            conn.sendall(b"220 localhost ESMTP HWMS-Test\r\n")
            data_mode = False
            buf = b""
            while True:
                chunk = conn.recv(4096)
                if not chunk:
                    break
                buf += chunk
                if data_mode:
                    if b"\r\n.\r\n" in buf:
                        payload, _, _ = buf.partition(b"\r\n.\r\n")
                        received_raw.extend(payload)
                        conn.sendall(b"250 2.0.0 OK queued\r\n")
                        data_mode = False
                        buf = b""
                    continue
                while b"\r\n" in buf:
                    line, _, buf = buf.partition(b"\r\n")
                    upper = line.upper()
                    if upper.startswith(b"EHLO") or upper.startswith(b"HELO"):
                        conn.sendall(b"250-localhost\r\n250 AUTH PLAIN\r\n")
                    elif upper.startswith(b"AUTH PLAIN"):
                        auth_seen.append(True)
                        conn.sendall(b"235 2.7.0 Authentication successful\r\n")
                    elif upper.startswith(b"MAIL FROM"):
                        conn.sendall(b"250 2.1.0 Ok\r\n")
                    elif upper.startswith(b"RCPT TO"):
                        conn.sendall(b"250 2.1.5 Ok\r\n")
                    elif upper == b"DATA":
                        conn.sendall(b"354 End data with <CR><LF>.<CR><LF>\r\n")
                        data_mode = True
                        break
                    elif upper == b"QUIT":
                        conn.sendall(b"221 2.0.0 Bye\r\n")
                        return
                    else:
                        conn.sendall(b"250 Ok\r\n")

    t = threading.Thread(target=_serve_smtp_once, daemon=True)
    t.start()
    try:
        cfg = Settings(
            _env_file=None,
            database_url="postgresql+psycopg://u:p@localhost:5432/hospital",
            app_env="testing",
            smtp_host="127.0.0.1",
            smtp_port=port,
            smtp_username="mailer@hospital.example.com",
            smtp_password="test-smtp-secret-value",
            smtp_from_email="noreply@hospital.example.com",
            smtp_from_name="HWMS Security",
            smtp_use_tls=False,
            smtp_use_ssl=False,
            smtp_timeout_seconds=3,
        )
        svc = SmtpEmailService(cfg)
        svc.send_login_otp(
            to_email="mailbox@hospital.example.com",
            recipient_name="Test Doctor",
            otp_code="739201",
            expiry_minutes=10,
            ip_address="127.0.0.1",
        )
    finally:
        t.join(timeout=3)

    assert auth_seen == [True]
    parsed = BytesParser(policy=policy.default).parsebytes(bytes(received_raw))
    assert parsed["To"] == "mailbox@hospital.example.com"
    assert "Login Verification Code" in parsed["Subject"]
    plain_part = parsed.get_body(preferencelist=("plain",))
    html_part = parsed.get_body(preferencelist=("html",))
    assert plain_part is not None and "739201" in plain_part.get_content()
    assert html_part is not None and "739201" in html_part.get_content()

    # Now test SMTP timeout behavior against a silent socket
    def _stall_once():
        conn, _ = srv.accept()
        with conn:
            threading.Event().wait(2.0)

    t2 = threading.Thread(target=_stall_once, daemon=True)
    t2.start()
    try:
        timeout_cfg = Settings(
            _env_file=None,
            database_url="postgresql+psycopg://u:p@localhost:5432/hospital",
            app_env="testing",
            smtp_host="127.0.0.1",
            smtp_port=port,
            smtp_from_email="noreply@hospital.example.com",
            smtp_use_tls=False,
            smtp_use_ssl=False,
            smtp_timeout_seconds=1,
        )
        with pytest.raises(EmailDeliveryError):
            SmtpEmailService(timeout_cfg).send_security_alert(
                to_email="mailbox@hospital.example.com",
                recipient_name="Test Doctor",
                event_title="Timeout Check",
                event_summary="Testing timeout",
            )
    finally:
        t2.join(timeout=3)
        srv.close()


def test_postgres_e2e_2fa_login_verify_resend_audit_and_settings(
    client, db, pg_user, monkeypatch
):
    mailer = _CaptureMailer()
    monkeypatch.setattr(auth_service, "email_service", mailer)
    monkeypatch.setattr(settings, "otp_resend_cooldown_seconds", 60)
    monkeypatch.setattr(settings, "otp_max_resends", 2)

    user = pg_user(username="pg.e2e.user")

    # 1. Login with 2FA disabled -> immediate session & cookie
    r1 = client.post(
        "/api/v1/auth/login",
        json={"username": "pg.e2e.user", "password": PASSWORD},
    )
    assert r1.status_code == 200
    assert r1.json()["requires_2fa"] is False
    csrf = r1.json()["csrf_token"]
    headers = {"X-CSRF-Token": csrf}

    # 2. Verify email & enable 2FA on PostgreSQL
    ev_req = client.post(
        "/api/v1/auth/email/verification-request",
        headers=headers,
        json={"email": "pg.e2e@hospital.example.com", "current_password": PASSWORD},
    )
    assert ev_req.status_code == 200
    ev_res = client.post(
        "/api/v1/auth/email/verify",
        headers=headers,
        json={
            "challenge_id": ev_req.json()["challenge_id"],
            "otp": mailer.sent[-1]["otp_code"],
        },
    )
    assert ev_res.status_code == 200
    assert ev_res.json()["email_verified"] is True

    en_res = client.post(
        "/api/v1/auth/2fa/enable",
        headers=headers,
        json={"current_password": PASSWORD, "method": "email"},
    )
    assert en_res.status_code == 200
    assert en_res.json()["is_2fa_enabled"] is True

    # Logout and clear sessions count check
    assert client.post("/api/v1/auth/logout", headers=headers).status_code == 200

    # 3. Login with 2FA enabled -> challenge only, no session cookie, no UserSession
    active_sessions_before = db.execute(
        select(UserSession).where(
            UserSession.user_id == user.id, UserSession.revoked_at.is_(None)
        )
    ).scalars().all()
    assert active_sessions_before == []

    r2 = client.post(
        "/api/v1/auth/login",
        json={"username": "pg.e2e.user", "password": PASSWORD},
    )
    assert r2.status_code == 200
    assert r2.json()["requires_2fa"] is True
    chal_id = r2.json()["challenge_id"]
    first_otp = mailer.sent[-1]["otp_code"]
    assert client.cookies.get(SESSION_COOKIE_NAME) is None

    # 4. Resend cooldown + new OTP invalidating old OTP
    assert (
        client.post("/api/v1/auth/resend-2fa", json={"challenge_id": chal_id}).status_code
        == 429
    )
    chal = db.execute(
        select(AuthOtpChallenge).where(AuthOtpChallenge.challenge_id == chal_id)
    ).scalar_one()
    chal.last_sent_at = datetime.now(timezone.utc) - timedelta(seconds=65)
    db.flush()

    resend_res = client.post("/api/v1/auth/resend-2fa", json={"challenge_id": chal_id})
    assert resend_res.status_code == 200
    second_otp = mailer.sent[-1]["otp_code"]
    if first_otp != second_otp:
        assert (
            client.post(
                "/api/v1/auth/verify-2fa",
                json={"challenge_id": chal_id, "otp": first_otp},
            ).status_code
            == 401
        )

    # 5. Verify with new OTP -> session + cookie + CSRF + audit hash chain intact
    v_res = client.post(
        "/api/v1/auth/verify-2fa",
        json={"challenge_id": chal_id, "otp": second_otp},
    )
    assert v_res.status_code == 200
    assert v_res.json()["user"]["username"] == "pg.e2e.user"
    assert v_res.json()["csrf_token"]
    assert client.get("/api/v1/auth/me").status_code == 200

    # Verify PostgreSQL audit hash chain remains completely valid
    assert audit.verify_chain(db).ok is True
    actions = {row.action for row in db.execute(select(AuditLog)).scalars().all()}
    assert audit.TWO_FACTOR_CHALLENGE_SENT in actions
    assert audit.TWO_FACTOR_RESENT in actions
    assert audit.TWO_FACTOR_VERIFIED in actions


def test_postgres_singleton_advisory_lock_prevents_concurrent_purge(test_engine):
    from sqlalchemy import text
    from sqlalchemy.orm import Session
    from scripts.purge_sessions import _MAINTENANCE_LOCK_KEY, purge_records

    now = datetime.now(timezone.utc)
    conn1 = test_engine.connect()
    tx1 = conn1.begin()
    conn2 = None
    tx2 = None
    try:
        # Acquire the maintenance advisory lock on connection 1 first so its
        # transaction is active before opening a second pooled connection.
        locked = conn1.execute(
            text("SELECT pg_try_advisory_xact_lock(:key)"),
            {"key": _MAINTENANCE_LOCK_KEY},
        ).scalar_one()
        assert locked is True

        conn2 = test_engine.connect()
        tx2 = conn2.begin()
        # Connection 2 attempting purge_records must detect lock_held and skip safely
        s2 = Session(bind=conn2, join_transaction_mode="create_savepoint")
        try:
            purged_s, purged_c, acquired = purge_records(s2, now=now)
            assert acquired is False
            assert purged_s == 0
            assert purged_c == 0
        finally:
            s2.close()
    finally:
        if tx2 is not None and tx2.is_active:
            tx2.rollback()
        if tx1.is_active:
            tx1.rollback()
        if conn2 is not None:
            conn2.close()
        conn1.close()
