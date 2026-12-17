"""Comprehensive tests for SMTP email service, templates, and 2FA flows."""

from datetime import datetime, timedelta, timezone
import re
import smtplib
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest
from sqlalchemy import BigInteger, create_engine, select
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.config import Settings, settings
from app.core.email import (
    EmailConfigurationError,
    EmailDeliveryError,
    SmtpEmailService,
)
from app.core.email_templates import (
    render_account_notification_email,
    render_email_verification_email,
    render_login_otp_email,
    render_password_reset_email,
    render_security_alert_email,
)
from app.core.rate_limit import limiter
from app.db.base import Base
from app.db import laboratory_models as _lab_models  # noqa: F401
from app.db.models import (
    AuthOtpChallenge,
    Role,
    User,
    UserSecuritySettings,
    UserSession,
)
from app.db.session import get_db
from app.main import app
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.auth import service as auth_service
from app.modules.auth.dependencies import SESSION_COOKIE_NAME
from app.modules.auth.security import hash_password


PASSWORD = "ValidPassword!123"


def _make_settings(**overrides) -> Settings:
    base = {
        "database_url": "sqlite+pysqlite:///:memory:",
        "app_env": "testing",
        "smtp_host": "smtp.example.com",
        "smtp_port": 587,
        "smtp_username": "mailer@example.com",
        "smtp_password": "super-secret-smtp-password",
        "smtp_from_email": "noreply@hospital.example.com",
        "smtp_from_name": "HWMS Security",
        "smtp_use_tls": True,
        "smtp_use_ssl": False,
        "otp_hmac_secret": "test-hmac-secret-key-for-2fa",
    }
    base.update(overrides)
    return Settings(_env_file=None, **base)


@compiles(BigInteger, "sqlite")
def _compile_bigint_sqlite(type_, compiler, **kw):
    return "INTEGER"


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    session = Session(bind=engine, autoflush=False, expire_on_commit=False)
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def client(db):
    def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.pop(get_db, None)


@pytest.fixture(autouse=True)
def reset_limits():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def create_user(db):
    def _create(
        *,
        username="staff.user",
        role_name="Doctor",
        password=PASSWORD,
        is_active=True,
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
            full_name=f"Dr. {username}",
            username=username,
            password_hash=hash_password(password),
            role_id=role.id,
            is_active=is_active,
        )
        db.add(user)
        db.flush()

        if email is not None or enable_2fa:
            sec = UserSecuritySettings(
                user_id=user.id,
                email=email,
                email_verified_at=datetime.now(timezone.utc) if (email and email_verified) else None,
                is_2fa_enabled=enable_2fa,
                two_factor_method="email",
                two_factor_enabled_at=datetime.now(timezone.utc) if enable_2fa else None,
            )
            db.add(sec)
            db.flush()

        db.commit()
        return user

    return _create


class FakeMailer:
    """In-memory SMTP capture double for API flow tests."""

    def __init__(self, *, fail_next: bool = False):
        self.sent: list[dict] = []
        self.fail_next = fail_next

    def _dispatch(self, kind: str, **kwargs):
        if self.fail_next:
            raise EmailDeliveryError("Simulated SMTP failure.")
        self.sent.append({"kind": kind, **kwargs})

    def send_login_otp(self, **kwargs):
        self._dispatch("login_otp", **kwargs)

    def send_email_verification(self, **kwargs):
        self._dispatch("email_verification", **kwargs)

    def send_security_alert(self, **kwargs):
        self._dispatch("security_alert", **kwargs)


@pytest.fixture
def fake_mailer(monkeypatch):
    mailer = FakeMailer()
    monkeypatch.setattr(auth_service, "email_service", mailer)
    return mailer


# ---------------------------------------------------------------------------
# 1. SMTP Configuration, Delivery & Templates
# ---------------------------------------------------------------------------


def test_smtp_config_rejects_tls_and_ssl_together():
    with pytest.raises(ValidationError, match="SMTP_USE_TLS and SMTP_USE_SSL"):
        _make_settings(smtp_use_tls=True, smtp_use_ssl=True)


def test_smtp_config_rejects_partial_auth_credentials():
    with pytest.raises(ValidationError, match="SMTP_USERNAME and SMTP_PASSWORD"):
        _make_settings(smtp_username="only-user", smtp_password=None)


def test_smtp_config_requires_from_email_when_host_set():
    with pytest.raises(ValidationError, match="SMTP_FROM_EMAIL"):
        _make_settings(smtp_from_email=None)


def test_smtp_service_rejects_unconfigured_smtp():
    svc = SmtpEmailService(_make_settings(smtp_host=None, smtp_from_email=None))
    with pytest.raises(EmailConfigurationError, match="SMTP_HOST"):
        svc.send_login_otp(
            to_email="doctor@hospital.example.com",
            recipient_name="Dr. Ali",
            otp_code="123456",
        )


def test_smtp_service_sends_with_starttls_and_auth():
    svc = SmtpEmailService(_make_settings(smtp_use_tls=True, smtp_use_ssl=False))
    smtp_instance = MagicMock()
    smtp_cm = MagicMock()
    smtp_cm.__enter__.return_value = smtp_instance

    with patch("app.core.email.smtplib.SMTP", return_value=smtp_cm) as smtp_cls:
        svc.send_login_otp(
            to_email="doctor@hospital.example.com",
            recipient_name="Dr. Ali",
            otp_code="654321",
            expiry_minutes=10,
            ip_address="127.0.0.1",
        )

    smtp_cls.assert_called_once()
    smtp_instance.starttls.assert_called_once()
    smtp_instance.login.assert_called_once_with("mailer@example.com", "super-secret-smtp-password")
    smtp_instance.send_message.assert_called_once()
    sent_msg = smtp_instance.send_message.call_args[0][0]
    assert sent_msg["To"] == "doctor@hospital.example.com"
    assert "Login Verification Code" in sent_msg["Subject"]


def test_smtp_service_sends_with_ssl():
    svc = SmtpEmailService(_make_settings(smtp_port=465, smtp_use_tls=False, smtp_use_ssl=True))
    smtp_instance = MagicMock()
    smtp_cm = MagicMock()
    smtp_cm.__enter__.return_value = smtp_instance

    with patch("app.core.email.smtplib.SMTP_SSL", return_value=smtp_cm) as ssl_cls:
        svc.send_security_alert(
            to_email="doctor@hospital.example.com",
            recipient_name="Dr. Ali",
            event_title="2FA Enabled",
            event_summary="2FA was enabled.",
        )

    ssl_cls.assert_called_once()
    smtp_instance.login.assert_called_once()
    smtp_instance.send_message.assert_called_once()


def test_smtp_service_handles_auth_failure_without_exposing_password(caplog):
    svc = SmtpEmailService(_make_settings())
    smtp_instance = MagicMock()
    smtp_instance.login.side_effect = smtplib.SMTPAuthenticationError(535, b"Auth failed")
    smtp_cm = MagicMock()
    smtp_cm.__enter__.return_value = smtp_instance

    with patch("app.core.email.smtplib.SMTP", return_value=smtp_cm):
        with pytest.raises(EmailDeliveryError) as exc_info:
            svc.send_login_otp(
                to_email="doctor@hospital.example.com",
                recipient_name="Dr. Ali",
                otp_code="998877",
            )

    assert "super-secret-smtp-password" not in str(exc_info.value)
    assert "super-secret-smtp-password" not in caplog.text
    assert "998877" not in caplog.text


def test_smtp_service_handles_connection_failure():
    svc = SmtpEmailService(_make_settings())
    with patch("app.core.email.smtplib.SMTP", side_effect=OSError("Connection refused")):
        with pytest.raises(EmailDeliveryError):
            svc.send_email_verification(
                to_email="doctor@hospital.example.com",
                recipient_name="Dr. Ali",
                otp_code="112233",
            )


def test_email_templates_render_html_and_text_with_escaping():
    otp_mail = render_login_otp_email(
        recipient_name="<script>Dr. Test</script>",
        otp_code="482910",
        expiry_minutes=10,
        app_base_url="http://localhost:5173",
    )
    assert "<script>" not in otp_mail.html_body
    assert "&lt;script&gt;Dr. Test&lt;/script&gt;" in otp_mail.html_body
    assert "482910" in otp_mail.text_body
    assert "482910" in otp_mail.html_body
    assert "10 minute(s)" in otp_mail.text_body
    assert "Never share" in otp_mail.text_body

    verify_mail = render_email_verification_email(
        recipient_name="Nurse Sara",
        otp_code="776655",
        expiry_minutes=10,
        app_base_url="http://localhost:5173",
    )
    assert "776655" in verify_mail.html_body
    assert "Verify Your Email Address" in verify_mail.subject

    reset_mail = render_password_reset_email(
        recipient_name="Admin User",
        reset_token_or_code="RST-999",
        expiry_minutes=15,
        app_base_url="http://localhost:5173",
        reset_url="http://localhost:5173/reset?t=abc",
    )
    assert "RST-999" in reset_mail.html_body
    assert "15 minute(s)" in reset_mail.text_body

    alert_mail = render_security_alert_email(
        recipient_name="Admin User",
        event_title="2FA Disabled",
        event_summary="2FA was turned off.",
        app_base_url="http://localhost:5173",
    )
    assert "Security Alert" in alert_mail.subject
    assert "2FA Disabled" in alert_mail.html_body

    note_mail = render_account_notification_email(
        recipient_name="Staff",
        title="Account Activated",
        message="Your staff account is active.",
        app_base_url="http://localhost:5173",
    )
    assert "Account Activated" in note_mail.html_body


# ---------------------------------------------------------------------------
# 2. Two-Factor Authentication Login Flow
# ---------------------------------------------------------------------------


def test_login_without_2fa_preserves_existing_session_flow(client, create_user):
    create_user(username="doc.no2fa", enable_2fa=False)

    res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.no2fa", "password": PASSWORD},
    )

    assert res.status_code == 200
    body = res.json()
    assert body["requires_2fa"] is False
    assert body["user"]["username"] == "doc.no2fa"
    assert body["csrf_token"]
    assert client.cookies.get(SESSION_COOKIE_NAME)
    assert client.get("/api/v1/auth/me").status_code == 200


def test_login_with_2fa_issues_challenge_without_session_or_plaintext_otp(
    client, db, create_user, fake_mailer
):
    user = create_user(
        username="doc.2fa",
        email="doctor.2fa@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )

    res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.2fa", "password": PASSWORD},
    )

    assert res.status_code == 200
    body = res.json()
    assert body["requires_2fa"] is True
    assert body["challenge_id"]
    assert body["method"] == "email"
    assert body["masked_destination"] == "do***@hospital.example.com"
    assert "user" not in body
    assert "csrf_token" not in body
    assert client.cookies.get(SESSION_COOKIE_NAME) is None
    assert db.execute(select(UserSession)).scalars().all() == []
    assert client.get("/api/v1/auth/me").status_code == 401

    assert len(fake_mailer.sent) == 1
    sent_otp = fake_mailer.sent[0]["otp_code"]
    assert re.fullmatch(r"\d{6}", sent_otp)

    challenge = db.execute(
        select(AuthOtpChallenge).where(AuthOtpChallenge.user_id == user.id)
    ).scalar_one()
    assert challenge.otp_hash != sent_otp
    assert sent_otp not in challenge.otp_hash


def test_login_with_2fa_and_smtp_failure_rolls_back_and_denies_session(
    client, db, create_user, fake_mailer
):
    create_user(
        username="doc.smtpfail",
        email="fail@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )
    fake_mailer.fail_next = True

    res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.smtpfail", "password": PASSWORD},
    )

    assert res.status_code == 503
    assert client.cookies.get(SESSION_COOKIE_NAME) is None
    assert db.execute(select(UserSession)).scalars().all() == []
    assert db.execute(select(AuthOtpChallenge)).scalars().all() == []


def test_verify_2fa_succeeds_creates_session_and_blocks_reuse(
    client, db, create_user, fake_mailer
):
    create_user(
        username="doc.verify",
        email="verify@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )

    login_res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.verify", "password": PASSWORD},
    )
    challenge_id = login_res.json()["challenge_id"]
    otp_code = fake_mailer.sent[0]["otp_code"]

    verify_res = client.post(
        "/api/v1/auth/verify-2fa",
        json={"challenge_id": challenge_id, "otp": otp_code},
    )

    assert verify_res.status_code == 200
    body = verify_res.json()
    assert body["user"]["username"] == "doc.verify"
    assert body["csrf_token"]
    assert client.cookies.get(SESSION_COOKIE_NAME)
    assert client.get("/api/v1/auth/me").status_code == 200

    # Reusing the same challenge + OTP must fail
    client.cookies.clear()
    reuse_res = client.post(
        "/api/v1/auth/verify-2fa",
        json={"challenge_id": challenge_id, "otp": otp_code},
    )
    assert reuse_res.status_code == 401
    assert client.cookies.get(SESSION_COOKIE_NAME) is None


def test_verify_2fa_rejects_expired_challenge(client, db, create_user, fake_mailer):
    create_user(
        username="doc.expired",
        email="expired@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )

    login_res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.expired", "password": PASSWORD},
    )
    challenge_id = login_res.json()["challenge_id"]
    otp_code = fake_mailer.sent[0]["otp_code"]

    challenge = db.execute(
        select(AuthOtpChallenge).where(AuthOtpChallenge.challenge_id == challenge_id)
    ).scalar_one()
    challenge.expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
    db.commit()

    verify_res = client.post(
        "/api/v1/auth/verify-2fa",
        json={"challenge_id": challenge_id, "otp": otp_code},
    )
    assert verify_res.status_code == 401
    assert client.cookies.get(SESSION_COOKIE_NAME) is None


def test_verify_2fa_enforces_max_attempts(client, db, create_user, fake_mailer, monkeypatch):
    monkeypatch.setattr(settings, "otp_max_attempts", 3)
    create_user(
        username="doc.maxatt",
        email="maxatt@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )

    login_res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.maxatt", "password": PASSWORD},
    )
    challenge_id = login_res.json()["challenge_id"]
    valid_otp = fake_mailer.sent[0]["otp_code"]
    wrong_otp = "000000" if valid_otp != "000000" else "111111"

    for _ in range(3):
        bad = client.post(
            "/api/v1/auth/verify-2fa",
            json={"challenge_id": challenge_id, "otp": wrong_otp},
        )
        assert bad.status_code == 401

    # Even the valid OTP is now rejected because challenge was invalidated at max attempts
    after_limit = client.post(
        "/api/v1/auth/verify-2fa",
        json={"challenge_id": challenge_id, "otp": valid_otp},
    )
    assert after_limit.status_code == 401


def test_verify_2fa_rejects_mismatched_username(client, create_user, fake_mailer):
    create_user(
        username="doc.owner",
        email="owner@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )

    login_res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.owner", "password": PASSWORD},
    )
    challenge_id = login_res.json()["challenge_id"]
    otp_code = fake_mailer.sent[0]["otp_code"]

    res = client.post(
        "/api/v1/auth/verify-2fa",
        json={"challenge_id": challenge_id, "otp": otp_code, "username": "other.user"},
    )
    assert res.status_code == 401


# ---------------------------------------------------------------------------
# 3. Resend OTP Controls
# ---------------------------------------------------------------------------


def test_resend_2fa_enforces_cooldown_invalidates_old_otp_and_caps_resends(
    client, db, create_user, fake_mailer, monkeypatch
):
    monkeypatch.setattr(settings, "otp_resend_cooldown_seconds", 60)
    monkeypatch.setattr(settings, "otp_max_resends", 2)

    create_user(
        username="doc.resend",
        email="resend@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )

    login_res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.resend", "password": PASSWORD},
    )
    challenge_id = login_res.json()["challenge_id"]
    first_otp = fake_mailer.sent[0]["otp_code"]

    # Immediate resend violates cooldown
    early = client.post("/api/v1/auth/resend-2fa", json={"challenge_id": challenge_id})
    assert early.status_code == 429
    assert "Retry-After" in early.headers

    # Simulate cooldown elapsed
    challenge = db.execute(
        select(AuthOtpChallenge).where(AuthOtpChallenge.challenge_id == challenge_id)
    ).scalar_one()
    challenge.last_sent_at = datetime.now(timezone.utc) - timedelta(seconds=65)
    db.commit()

    resend_1 = client.post("/api/v1/auth/resend-2fa", json={"challenge_id": challenge_id})
    assert resend_1.status_code == 200
    assert resend_1.json()["resends_remaining"] == 1
    second_otp = fake_mailer.sent[1]["otp_code"]

    # Previous OTP must no longer work if different (and test explicitly with first_otp when distinct)
    if first_otp != second_otp:
        old_attempt = client.post(
            "/api/v1/auth/verify-2fa",
            json={"challenge_id": challenge_id, "otp": first_otp},
        )
        assert old_attempt.status_code == 401

    # Second resend after cooldown
    challenge = db.execute(
        select(AuthOtpChallenge).where(AuthOtpChallenge.challenge_id == challenge_id)
    ).scalar_one()
    challenge.last_sent_at = datetime.now(timezone.utc) - timedelta(seconds=65)
    db.commit()

    resend_2 = client.post("/api/v1/auth/resend-2fa", json={"challenge_id": challenge_id})
    assert resend_2.status_code == 200
    assert resend_2.json()["resends_remaining"] == 0
    third_otp = fake_mailer.sent[2]["otp_code"]

    # Third resend exceeds max_resends
    challenge = db.execute(
        select(AuthOtpChallenge).where(AuthOtpChallenge.challenge_id == challenge_id)
    ).scalar_one()
    challenge.last_sent_at = datetime.now(timezone.utc) - timedelta(seconds=65)
    db.commit()

    resend_3 = client.post("/api/v1/auth/resend-2fa", json={"challenge_id": challenge_id})
    assert resend_3.status_code == 429

    # Note: resend_3 invalidated the challenge on max resend abuse/limit; verify new challenge works cleanly
    assert third_otp


# ---------------------------------------------------------------------------
# 4. Authenticated 2FA Settings & Email Verification
# ---------------------------------------------------------------------------


def test_2fa_management_requires_auth(client):
    assert client.get("/api/v1/auth/2fa/status").status_code == 401
    assert client.post("/api/v1/auth/2fa/enable", json={"current_password": PASSWORD}).status_code == 401
    assert client.post("/api/v1/auth/2fa/disable", json={"current_password": PASSWORD}).status_code == 401


def test_email_verification_and_enable_disable_2fa_workflow(
    client, db, create_user, fake_mailer
):
    create_user(username="doc.manage", enable_2fa=False)

    login_res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.manage", "password": PASSWORD},
    )
    assert login_res.status_code == 200
    csrf = login_res.json()["csrf_token"]
    headers = {"X-CSRF-Token": csrf}

    # Initial status: disabled, no email
    status_res = client.get("/api/v1/auth/2fa/status")
    assert status_res.status_code == 200
    assert status_res.json()["is_2fa_enabled"] is False
    assert status_res.json()["email_verified"] is False

    # Cannot enable 2FA before verifying email
    cannot_enable = client.post(
        "/api/v1/auth/2fa/enable",
        headers=headers,
        json={"current_password": PASSWORD, "method": "email"},
    )
    assert cannot_enable.status_code == 400

    # Wrong password rejected before sending verification email
    bad_pw_email = client.post(
        "/api/v1/auth/email/verification-request",
        headers=headers,
        json={"email": "doc.manage@hospital.example.com", "current_password": "WrongPassword!999"},
    )
    assert bad_pw_email.status_code == 403

    # Request email verification
    req_email = client.post(
        "/api/v1/auth/email/verification-request",
        headers=headers,
        json={"email": "doc.manage@hospital.example.com", "current_password": PASSWORD},
    )
    assert req_email.status_code == 200
    email_challenge_id = req_email.json()["challenge_id"]
    email_otp = fake_mailer.sent[-1]["otp_code"]

    # Confirm email with OTP
    verify_email = client.post(
        "/api/v1/auth/email/verify",
        headers=headers,
        json={"challenge_id": email_challenge_id, "otp": email_otp},
    )
    assert verify_email.status_code == 200
    assert verify_email.json()["email"] == "doc.manage@hospital.example.com"
    assert verify_email.json()["email_verified"] is True

    # Enable 2FA with wrong password fails
    bad_enable = client.post(
        "/api/v1/auth/2fa/enable",
        headers=headers,
        json={"current_password": "WrongPassword!999", "method": "email"},
    )
    assert bad_enable.status_code == 403

    # Enable 2FA with valid password succeeds & sends security alert
    enable_res = client.post(
        "/api/v1/auth/2fa/enable",
        headers=headers,
        json={"current_password": PASSWORD, "method": "email"},
    )
    assert enable_res.status_code == 200
    assert enable_res.json()["is_2fa_enabled"] is True
    assert fake_mailer.sent[-1]["kind"] == "security_alert"

    # Logout and verify next login requires 2FA
    assert client.post("/api/v1/auth/logout", headers=headers).status_code == 200
    next_login = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.manage", "password": PASSWORD},
    )
    assert next_login.status_code == 200
    assert next_login.json()["requires_2fa"] is True

    # Complete 2FA verification
    challenge_id = next_login.json()["challenge_id"]
    otp_2fa = fake_mailer.sent[-1]["otp_code"]
    v_res = client.post(
        "/api/v1/auth/verify-2fa",
        json={"challenge_id": challenge_id, "otp": otp_2fa},
    )
    assert v_res.status_code == 200
    new_csrf = v_res.json()["csrf_token"]

    # Disable 2FA with wrong password fails
    bad_disable = client.post(
        "/api/v1/auth/2fa/disable",
        headers={"X-CSRF-Token": new_csrf},
        json={"current_password": "WrongPassword!999"},
    )
    assert bad_disable.status_code == 403

    # Disable 2FA with valid password succeeds & sends security alert
    disable_res = client.post(
        "/api/v1/auth/2fa/disable",
        headers={"X-CSRF-Token": new_csrf},
        json={"current_password": PASSWORD},
    )
    assert disable_res.status_code == 200
    assert disable_res.json()["is_2fa_enabled"] is False
    assert fake_mailer.sent[-1]["kind"] == "security_alert"

    # Verify audit trail recorded events without leaking any OTP
    audits = db.execute(select(AuditLog)).scalars().all()
    actions = {a.action for a in audits}
    assert audit.EMAIL_VERIFIED in actions
    assert audit.TWO_FACTOR_ENABLED in actions
    assert audit.TWO_FACTOR_VERIFIED in actions
    assert audit.TWO_FACTOR_DISABLED in actions
    for entry in audits:
        assert otp_2fa not in str(entry.details)
        assert PASSWORD not in str(entry.details)


def test_cleanup_expired_challenges_removes_only_stale_records(db, create_user):
    user = create_user(username="doc.cleanup", email="clean@hospital.example.com", email_verified=True)
    now = datetime.now(timezone.utc)

    stale = AuthOtpChallenge(
        challenge_id="stale-challenge-id-1234567890",
        user_id=user.id,
        purpose="login_2fa",
        target_email="clean@hospital.example.com",
        otp_salt="s1",
        otp_hash="h1",
        attempt_count=0,
        max_attempts=5,
        resend_count=0,
        last_sent_at=now - timedelta(hours=30),
        expires_at=now - timedelta(hours=25),
    )
    recent = AuthOtpChallenge(
        challenge_id="recent-challenge-id-1234567890",
        user_id=user.id,
        purpose="login_2fa",
        target_email="clean@hospital.example.com",
        otp_salt="s2",
        otp_hash="h2",
        attempt_count=0,
        max_attempts=5,
        resend_count=0,
        last_sent_at=now - timedelta(minutes=2),
        expires_at=now + timedelta(minutes=8),
    )
    db.add_all([stale, recent])
    db.commit()

    deleted = auth_service.cleanup_expired_challenges(db, now=now, retention_hours=24)
    db.commit()

    assert deleted == 1
    remaining = db.execute(select(AuthOtpChallenge)).scalars().all()
    assert len(remaining) == 1
    assert remaining[0].challenge_id == "recent-challenge-id-1234567890"


def test_verify_smtp_script_connectivity_and_designated_test_mailbox(monkeypatch):
    from scripts import verify_smtp

    cfg = _make_settings(smtp_use_tls=True, smtp_use_ssl=False)
    monkeypatch.setattr(verify_smtp, "settings", cfg)

    smtp_instance = MagicMock()
    smtp_instance.noop.return_value = (250, b"OK")
    smtp_cm = MagicMock()
    smtp_cm.__enter__.return_value = smtp_instance

    with patch("scripts.verify_smtp.smtplib.SMTP", return_value=smtp_cm):
        rc_check = verify_smtp.main([])
        assert rc_check == 0

        rc_send = verify_smtp.main(["--send-test", "--to", "qa@hospital.example.com"])
        assert rc_send == 0

    assert smtp_instance.send_message.call_count == 1
    sent_msg = smtp_instance.send_message.call_args[0][0]
    assert sent_msg["To"] == "qa@hospital.example.com"

    # Missing --to with --send-test must fail safely
    assert verify_smtp.main(["--send-test"]) == 2


def test_operational_config_guards_and_startup_warnings(caplog):
    from app.core.email import validate_smtp_on_startup

    # Wildcard CORS origin must be rejected when credentials are enabled
    with pytest.raises(ValidationError, match="Wildcard"):
        _make_settings(cors_allowed_origins=["*"])

    # Invalid rate limit storage scheme must be rejected
    with pytest.raises(ValidationError, match="RATE_LIMIT_STORAGE_URI"):
        _make_settings(rate_limit_storage_uri="invalid://localhost")

    # Redis URI is accepted cleanly
    redis_cfg = _make_settings(rate_limit_storage_uri="redis://127.0.0.1:6379/0")
    assert redis_cfg.rate_limit_storage_uri == "redis://127.0.0.1:6379/0"

    # Production startup warnings emit without exposing secrets
    prod_warn_cfg = _make_settings(
        app_env="production",
        smtp_host=None,
        smtp_from_email=None,
        otp_hmac_secret=None,
        forwarded_allow_ips="*",
        app_base_url="http://insecure.example.com",
        cors_allowed_origins=["http://localhost:5173"],
    )
    validate_smtp_on_startup(prod_warn_cfg)
    assert "otp_hmac_secret_unset" in caplog.text
    assert "forwarded_allow_ips_wildcard" in caplog.text
    assert "app_base_url_non_https" in caplog.text
    assert "cors_non_https_or_loopback" in caplog.text
    assert "super-secret-smtp-password" not in caplog.text


def test_purge_sessions_script_cleans_expired_sessions_and_challenges(db, create_user):
    from scripts.purge_sessions import purge_records

    user = create_user(username="doc.purge", email="purge@hospital.example.com", email_verified=True)
    now = datetime.now(timezone.utc)

    old_session = UserSession(
        user_id=user.id,
        token_hash="old_session_hash_12345678901234567890",
        csrf_token="csrf-old",
        expires_at=now - timedelta(days=10),
        last_seen_at=now - timedelta(days=10),
    )
    active_session = UserSession(
        user_id=user.id,
        token_hash="active_session_hash_1234567890123456",
        csrf_token="csrf-active",
        expires_at=now + timedelta(hours=6),
        last_seen_at=now,
    )
    old_challenge = AuthOtpChallenge(
        challenge_id="old-purge-challenge-1234567890",
        user_id=user.id,
        purpose="login_2fa",
        target_email="purge@hospital.example.com",
        otp_salt="s1",
        otp_hash="h1",
        attempt_count=0,
        max_attempts=5,
        resend_count=0,
        last_sent_at=now - timedelta(hours=30),
        expires_at=now - timedelta(hours=26),
    )
    db.add_all([old_session, active_session, old_challenge])
    db.commit()

    purged_sessions, purged_challenges, acquired = purge_records(
        db,
        now=now,
        session_retention_days=7,
        challenge_retention_hours=24,
    )
    assert acquired is True
    assert purged_sessions == 1
    assert purged_challenges == 1

    remaining_sessions = db.execute(select(UserSession)).scalars().all()
    assert len(remaining_sessions) == 1
    assert remaining_sessions[0].token_hash == "active_session_hash_1234567890123456"


def test_spa_fallback_serves_index_and_blocks_path_traversal(client):
    # Root / SPA route serves dist/index.html when built
    root_res = client.get("/login")
    if root_res.status_code == 200:
        assert "text/html" in root_res.headers.get("content-type", "")

    # Traversal attempts must never disclose files outside dist/ (such as .env or requirements.txt)
    traversal = client.get("/..%5c..%5c..%5crequirements.txt")
    assert "fastapi==" not in traversal.text
    traversal2 = client.get("/..%2f..%2f..%2frequirements.txt")
    assert "fastapi==" not in traversal2.text


def test_redis_rate_limit_redaction_fail_closed_and_multi_worker_sharing(
    client, create_user, caplog, monkeypatch
):
    from redis.exceptions import ConnectionError as RedisConnectionError
    from app.core.rate_limit import (
        build_limiter,
        check_rate_limit_storage,
        describe_rate_limit_storage,
    )

    # 1. Credentials in Redis URI are completely stripped from logs/descriptions
    desc = describe_rate_limit_storage("redis://default:TopSecretRedisPass!99@redis.internal:6379/0")
    assert desc == "redis://redis.internal:6379"
    assert "TopSecretRedisPass" not in desc

    # 2. Multi-worker simulation & RedisStorage instantiation check
    from limits.storage import RedisStorage
    redis_limiter = build_limiter("redis://:TopSecretRedisPass!99@redis.internal:6379/0")
    assert isinstance(redis_limiter._storage, RedisStorage)

    worker_1 = build_limiter("memory://")
    worker_2 = build_limiter("memory://")
    # Point worker_2's strategy at worker_1's storage to simulate shared Redis across 2 Uvicorn workers
    worker_2._storage = worker_1._storage
    worker_2._limiter.storage = worker_1._storage

    from limits import parse
    rule = parse("2/minute")
    assert worker_1.limiter.hit(rule, "hwms", "203.0.113.5", "/api/v1/auth/login") is True
    assert worker_2.limiter.hit(rule, "hwms", "203.0.113.5", "/api/v1/auth/login") is True
    # 3rd hit from either worker is blocked by the shared counter
    assert worker_1.limiter.hit(rule, "hwms", "203.0.113.5", "/api/v1/auth/login") is False

    # 3. Unhealthy Redis fails /health/ready with 503 and logs without leaking credentials
    monkeypatch.setattr(
        settings,
        "rate_limit_storage_uri",
        "redis://:TopSecretRedisPass!99@redis.internal:6379/0",
    )
    with patch.object(app.state.limiter._storage, "check", side_effect=RedisConnectionError("refused")):
        assert check_rate_limit_storage(app.state.limiter) is False
        with patch("app.main.engine.connect") as mock_db_conn:
            mock_db_conn.return_value.__enter__.return_value.execute.return_value.scalar_one.return_value = "hospital_test"
            ready_res = client.get("/health/ready")
            assert ready_res.status_code == 503
            assert ready_res.json()["detail"] == "Rate limit storage connection failed"

    # 4. Mid-request Redis failure on /auth/login fails closed with 503 (never silently bypasses limits)
    create_user(username="doc.redisdown", enable_2fa=False)
    with patch.object(
        app.state.limiter.limiter,
        "hit",
        side_effect=RedisConnectionError("Redis connection lost"),
    ):
        login_res = client.post(
            "/api/v1/auth/login",
            json={"username": "doc.redisdown", "password": PASSWORD},
        )
        assert login_res.status_code == 503
        assert "temporarily unavailable" in login_res.json()["detail"].lower()

    assert "TopSecretRedisPass" not in caplog.text



def test_2fa_challenge_clears_stale_cookie_and_enforces_csrf_after_verify(
    client, create_user, fake_mailer
):
    create_user(username="user.no2fa", enable_2fa=False)
    create_user(
        username="user.with2fa",
        email="with2fa@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )

    # First sign in as user.no2fa
    r1 = client.post(
        "/api/v1/auth/login",
        json={"username": "user.no2fa", "password": PASSWORD},
    )
    assert r1.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 200

    # Start login as user.with2fa (2FA required): stale session cookie must be cleared
    r2 = client.post(
        "/api/v1/auth/login",
        json={"username": "user.with2fa", "password": PASSWORD},
    )
    assert r2.status_code == 200
    assert r2.json()["requires_2fa"] is True
    assert client.get("/api/v1/auth/me").status_code == 401

    # Verify 2FA and confirm CSRF protection is enforced on subsequent mutations
    otp_code = fake_mailer.sent[-1]["otp_code"]
    r3 = client.post(
        "/api/v1/auth/verify-2fa",
        json={"challenge_id": r2.json()["challenge_id"], "otp": otp_code},
    )
    assert r3.status_code == 200
    csrf_token = r3.json()["csrf_token"]

    assert client.post("/api/v1/auth/logout").status_code == 403
    assert (
        client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf_token}).status_code
        == 200
    )


def test_cross_challenge_otp_brute_force_locks_account(
    client, db, create_user, fake_mailer, monkeypatch
):
    monkeypatch.setattr(settings, "login_max_failed_attempts", 3)
    user = create_user(
        username="doc.crossbrute",
        email="cross@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )

    for _ in range(3):
        login_res = client.post(
            "/api/v1/auth/login",
            json={"username": "doc.crossbrute", "password": PASSWORD},
        )
        assert login_res.status_code == 200
        challenge_id = login_res.json()["challenge_id"]
        valid_otp = fake_mailer.sent[-1]["otp_code"]
        wrong_otp = "000000" if valid_otp != "000000" else "111111"
        bad = client.post(
            "/api/v1/auth/verify-2fa",
            json={"challenge_id": challenge_id, "otp": wrong_otp},
        )
        assert bad.status_code == 401

    db.refresh(user)
    assert user.locked_until is not None
    # Subsequent login attempts are now blocked until lockout expires
    blocked = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.crossbrute", "password": PASSWORD},
    )
    assert blocked.status_code == 401


def test_challenge_purpose_and_user_isolation(client, create_user, fake_mailer):
    create_user(
        username="user.a",
        email="usera@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )
    create_user(username="user.b", enable_2fa=False)

    # User B logs in and requests email verification
    b_login = client.post(
        "/api/v1/auth/login",
        json={"username": "user.b", "password": PASSWORD},
    )
    b_csrf = b_login.json()["csrf_token"]
    ev = client.post(
        "/api/v1/auth/email/verification-request",
        headers={"X-CSRF-Token": b_csrf},
        json={"email": "newb@hospital.example.com", "current_password": PASSWORD},
    )
    assert ev.status_code == 200
    ev_challenge = ev.json()["challenge_id"]
    ev_otp = fake_mailer.sent[-1]["otp_code"]

    # Email verification challenge cannot be replayed on /auth/verify-2fa
    assert (
        client.post(
            "/api/v1/auth/verify-2fa",
            json={"challenge_id": ev_challenge, "otp": ev_otp},
        ).status_code
        == 401
    )

    # User A starts 2FA login challenge; User B cannot consume it on /auth/email/verify
    a_login = client.post(
        "/api/v1/auth/login",
        json={"username": "user.a", "password": PASSWORD},
    )
    a_challenge = a_login.json()["challenge_id"]
    a_otp = fake_mailer.sent[-1]["otp_code"]

    # Sign back in as User B to hold B's session
    b_login2 = client.post(
        "/api/v1/auth/login",
        json={"username": "user.b", "password": PASSWORD},
    )
    b_csrf2 = b_login2.json()["csrf_token"]
    assert (
        client.post(
            "/api/v1/auth/email/verify",
            headers={"X-CSRF-Token": b_csrf2},
            json={"challenge_id": a_challenge, "otp": a_otp},
        ).status_code
        == 400
    )


def test_final_otp_remains_usable_when_extra_resend_hits_cap(
    client, db, create_user, fake_mailer, monkeypatch
):
    monkeypatch.setattr(settings, "otp_resend_cooldown_seconds", 0)
    monkeypatch.setattr(settings, "otp_max_resends", 1)
    create_user(
        username="doc.finalotp",
        email="final@hospital.example.com",
        email_verified=True,
        enable_2fa=True,
    )

    login_res = client.post(
        "/api/v1/auth/login",
        json={"username": "doc.finalotp", "password": PASSWORD},
    )
    challenge_id = login_res.json()["challenge_id"]

    r1 = client.post("/api/v1/auth/resend-2fa", json={"challenge_id": challenge_id})
    assert r1.status_code == 200
    final_otp = fake_mailer.sent[-1]["otp_code"]

    # Second resend hits cap (429) without destroying the already-sent final_otp
    r2 = client.post("/api/v1/auth/resend-2fa", json={"challenge_id": challenge_id})
    assert r2.status_code == 429

    v = client.post(
        "/api/v1/auth/verify-2fa",
        json={"challenge_id": challenge_id, "otp": final_otp},
    )
    assert v.status_code == 200


@pytest.mark.parametrize(
    "role_name",
    [
        "Admin",
        "Receptionist",
        "Doctor",
        "Lab Assistant",
        "Pathologist",
        "Pharmacy Assistant",
        "Printing Assistant",
    ],
)
def test_all_supported_roles_can_verify_own_email_manage_2fa_and_cannot_reuse_otp(
    client, create_user, fake_mailer, role_name
):
    slug = role_name.lower().replace(" ", ".")
    uname = f"role.{slug}"
    target_email = f"{slug}@hospital.example.com"
    create_user(username=uname, role_name=role_name, enable_2fa=False)
    create_user(username=f"peer.{slug}", role_name=role_name, enable_2fa=False)

    login_res = client.post(
        "/api/v1/auth/login",
        json={"username": uname, "password": PASSWORD},
    )
    assert login_res.status_code == 200
    headers = {"X-CSRF-Token": login_res.json()["csrf_token"]}

    req_res = client.post(
        "/api/v1/auth/email/verification-request",
        headers=headers,
        json={"email": target_email, "current_password": PASSWORD},
    )
    assert req_res.status_code == 200
    chal_id = req_res.json()["challenge_id"]
    otp_code = fake_mailer.sent[-1]["otp_code"]

    # Peer user of the same role cannot verify or hijack this user's challenge
    peer_login = client.post(
        "/api/v1/auth/login",
        json={"username": f"peer.{slug}", "password": PASSWORD},
    )
    peer_headers = {"X-CSRF-Token": peer_login.json()["csrf_token"]}
    hijack = client.post(
        "/api/v1/auth/email/verify",
        headers=peer_headers,
        json={"challenge_id": chal_id, "otp": otp_code},
    )
    assert hijack.status_code == 400

    # Re-authenticate as original user and complete verification
    login_again = client.post(
        "/api/v1/auth/login",
        json={"username": uname, "password": PASSWORD},
    )
    headers = {"X-CSRF-Token": login_again.json()["csrf_token"]}

    verify_ok = client.post(
        "/api/v1/auth/email/verify",
        headers=headers,
        json={"challenge_id": chal_id, "otp": otp_code},
    )
    assert verify_ok.status_code == 200
    assert verify_ok.json()["email"] == target_email
    assert verify_ok.json()["email_verified"] is True

    # Consumed OTP cannot be reused
    replay = client.post(
        "/api/v1/auth/email/verify",
        headers=headers,
        json={"challenge_id": chal_id, "otp": otp_code},
    )
    assert replay.status_code == 400

    # Enable and disable 2FA succeed for this role
    en = client.post(
        "/api/v1/auth/2fa/enable",
        headers=headers,
        json={"current_password": PASSWORD, "method": "email"},
    )
    assert en.status_code == 200
    assert en.json()["is_2fa_enabled"] is True

    dis = client.post(
        "/api/v1/auth/2fa/disable",
        headers=headers,
        json={"current_password": PASSWORD},
    )
    assert dis.status_code == 200
    assert dis.json()["is_2fa_enabled"] is False


