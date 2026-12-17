"""Authentication, lockout, session, and Two-Factor Authentication (2FA) service."""

from datetime import datetime, timedelta, timezone
import logging
import math
import secrets

from fastapi import HTTPException, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.email import EmailError, SmtpEmailService, email_service
from app.db.models import (
    AuthOtpChallenge,
    Role,
    User,
    UserSecuritySettings,
    UserSession,
)
from app.modules.audit import service as audit
from app.modules.auth.dependencies import (
    COOKIE_SECURE,
    SESSION_COOKIE_NAME,
    SESSION_TTL_HOURS,
    SESSION_TTL_SECONDS,
)
from app.modules.auth.schemas import (
    Disable2FARequest,
    EmailVerificationChallengeResponse,
    EmailVerificationRequest,
    Enable2FARequest,
    LoginResponse,
    Resend2FARequest,
    Resend2FAResponse,
    TwoFactorChallengeResponse,
    TwoFactorStatusResponse,
    UserPublic,
    Verify2FARequest,
    VerifyEmailRequest,
)
from app.modules.auth.security import (
    generate_challenge_id,
    generate_numeric_otp,
    generate_otp_salt,
    hash_otp,
    hash_session_token,
    mask_email,
    verify_otp_hash,
    verify_password,
)

logger = logging.getLogger("hospital.auth")


def _aware(moment: datetime | None) -> datetime | None:
    if moment is not None and moment.tzinfo is None:
        return moment.replace(tzinfo=timezone.utc)
    return moment


def is_locked(user: User, now: datetime) -> bool:
    locked_until = _aware(user.locked_until)
    return locked_until is not None and locked_until > now


def clear_expired_lock(user: User, now: datetime) -> None:
    """Reset the counter once a lockout period has fully elapsed."""
    locked_until = _aware(user.locked_until)
    if locked_until is not None and locked_until <= now:
        user.locked_until = None
        user.failed_login_attempts = 0


def record_unknown_user_attempt(db: Session, *, username: str, request) -> None:
    audit.record(
        db,
        action=audit.LOGIN_FAILED,
        outcome="failure",
        actor_username=username,
        request=request,
        details={"reason": "unknown_user"},
    )


def record_blocked_attempt(
    db: Session, *, user: User, reason: str, request
) -> None:
    """Attempt rejected before the password counted (locked or inactive)."""
    audit.record(
        db,
        action=audit.LOGIN_FAILED,
        outcome="failure",
        actor_username=user.username,
        entity_type="user",
        entity_id=user.id,
        request=request,
        details={"reason": reason},
    )


def record_failed_password(
    db: Session, *, user: User, now: datetime, request
) -> bool:
    """Count a bad password. Returns True if this attempt locked the account."""
    user.failed_login_attempts = (user.failed_login_attempts or 0) + 1

    audit.record(
        db,
        action=audit.LOGIN_FAILED,
        outcome="failure",
        actor_username=user.username,
        entity_type="user",
        entity_id=user.id,
        request=request,
        details={
            "reason": "bad_password",
            "attempt": user.failed_login_attempts,
        },
    )

    if user.failed_login_attempts >= settings.login_max_failed_attempts:
        user.locked_until = now + timedelta(
            minutes=settings.login_lockout_minutes
        )
        audit.record(
            db,
            action=audit.LOGIN_LOCKED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"locked_minutes": settings.login_lockout_minutes},
        )
        return True

    return False


def record_successful_login(
    db: Session, *, user: User, role_name: str, now: datetime, request
) -> None:
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now

    class _Actor:  # minimal actor view for the audit helper
        id = user.id
        username = user.username
        role = role_name

    audit.record(
        db,
        action=audit.LOGIN_SUCCESS,
        actor=_Actor,
        entity_type="user",
        entity_id=user.id,
        request=request,
    )


def unlock_account(db: Session, *, user: User, admin, request) -> None:
    user.failed_login_attempts = 0
    user.locked_until = None
    audit.record(
        db,
        action=audit.USER_UNLOCKED,
        actor=admin,
        entity_type="user",
        entity_id=user.id,
        request=request,
    )


def establish_user_session(
    db: Session,
    *,
    user: User,
    role_name: str,
    now: datetime,
    request,
    response: Response,
) -> LoginResponse:
    """Create a server-side session, set the session cookie, and return LoginResponse."""
    raw_token = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(32)
    expires_at = now + timedelta(hours=SESSION_TTL_HOURS)

    db.add(
        UserSession(
            user_id=user.id,
            token_hash=hash_session_token(raw_token),
            csrf_token=csrf_token,
            expires_at=expires_at,
            last_seen_at=now,
            client_type="web",
            ip_address=audit.client_ip(request),
            user_agent=(request.headers.get("user-agent") or "")[:255] or None,
        )
    )
    record_successful_login(
        db, user=user, role_name=role_name, now=now, request=request
    )

    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to establish a session.",
        ) from None

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        max_age=SESSION_TTL_SECONDS,
        path="/",
    )

    return LoginResponse(
        user=UserPublic(
            id=user.id,
            username=user.username,
            full_name=user.full_name,
            role=role_name,
            department_id=user.department_id,
        ),
        csrf_token=csrf_token,
    )


# ---------------------------------------------------------------------------
# Two-Factor Authentication & Email Verification
# ---------------------------------------------------------------------------


def cleanup_expired_challenges(
    db: Session,
    *,
    now: datetime,
    retention_hours: int = 24,
) -> int:
    """Delete stale OTP challenges older than the retention window."""
    cutoff = now - timedelta(hours=retention_hours)
    result = db.execute(
        delete(AuthOtpChallenge)
        .where(AuthOtpChallenge.expires_at < cutoff)
        .execution_options(synchronize_session=False)
    )
    return int(result.rowcount or 0)


def get_security_settings(
    db: Session,
    *,
    user_id: int,
) -> UserSecuritySettings | None:
    return db.execute(
        select(UserSecuritySettings).where(
            UserSecuritySettings.user_id == user_id
        )
    ).scalar_one_or_none()


def get_or_create_security_settings(
    db: Session,
    *,
    user_id: int,
) -> UserSecuritySettings:
    sec = get_security_settings(db, user_id=user_id)
    if sec is None:
        sec = UserSecuritySettings(
            user_id=user_id,
            is_2fa_enabled=False,
            two_factor_method="email",
        )
        db.add(sec)
        db.flush()
    return sec


def build_2fa_status(
    sec: UserSecuritySettings | None,
) -> TwoFactorStatusResponse:
    if sec is None:
        return TwoFactorStatusResponse(
            is_2fa_enabled=False,
            method="email",
            email=None,
            email_verified=False,
            pending_email=None,
            two_factor_enabled_at=None,
        )
    return TwoFactorStatusResponse(
        is_2fa_enabled=bool(sec.is_2fa_enabled),
        method=sec.two_factor_method,  # type: ignore[arg-type]
        email=sec.email,
        email_verified=bool(sec.email and sec.email_verified_at is not None),
        pending_email=sec.pending_email,
        two_factor_enabled_at=sec.two_factor_enabled_at,
    )


def _invalidate_active_challenges(
    db: Session,
    *,
    user_id: int,
    purpose: str,
    now: datetime,
) -> None:
    db.execute(
        update(AuthOtpChallenge)
        .where(
            AuthOtpChallenge.user_id == user_id,
            AuthOtpChallenge.purpose == purpose,
            AuthOtpChallenge.consumed_at.is_(None),
            AuthOtpChallenge.invalidated_at.is_(None),
        )
        .values(invalidated_at=now)
        .execution_options(synchronize_session=False)
    )


def create_login_2fa_challenge(
    db: Session,
    *,
    user: User,
    security_settings: UserSecuritySettings,
    now: datetime,
    request,
    response: Response | None = None,
    smtp_service: SmtpEmailService | None = None,
) -> TwoFactorChallengeResponse:
    """Create a 2FA OTP challenge and send it via SMTP without creating a session."""
    if response is not None:
        # Clear any pre-existing session cookie on the browser before 2FA completes.
        response.delete_cookie(
            key=SESSION_COOKIE_NAME,
            path="/",
            secure=COOKIE_SECURE,
            httponly=True,
            samesite="lax",
        )

    if not security_settings.email or security_settings.email_verified_at is None:
        raise HTTPException(
            status_code=503,
            detail="Two-factor authentication email is not verified. Contact an administrator.",
        )

    window_start = now - timedelta(minutes=settings.otp_expiry_minutes)
    recent_challenges = db.execute(
        select(func.count(AuthOtpChallenge.id)).where(
            AuthOtpChallenge.user_id == user.id,
            AuthOtpChallenge.purpose == "login_2fa",
            AuthOtpChallenge.created_at >= window_start,
        )
    ).scalar_one()
    if recent_challenges >= settings.otp_max_resends + 3:
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "too_many_challenges"},
        )
        db.commit()
        raise HTTPException(
            status_code=429,
            detail="Too many verification code requests. Please wait before signing in again.",
        )

    cleanup_expired_challenges(db, now=now)
    _invalidate_active_challenges(
        db,
        user_id=user.id,
        purpose="login_2fa",
        now=now,
    )

    otp_code = generate_numeric_otp(settings.otp_length)
    otp_salt = generate_otp_salt()
    challenge_id = generate_challenge_id()
    expiry_seconds = settings.otp_expiry_minutes * 60
    expires_at = now + timedelta(seconds=expiry_seconds)

    challenge = AuthOtpChallenge(
        challenge_id=challenge_id,
        user_id=user.id,
        purpose="login_2fa",
        target_email=security_settings.email,
        otp_salt=otp_salt,
        otp_hash=hash_otp(
            otp_code,
            salt=otp_salt,
            purpose="login_2fa",
            user_id=user.id,
        ),
        attempt_count=0,
        max_attempts=settings.otp_max_attempts,
        resend_count=0,
        last_sent_at=now,
        expires_at=expires_at,
        ip_address=audit.client_ip(request),
    )
    db.add(challenge)
    db.flush()

    mailer = smtp_service or email_service
    try:
        mailer.send_login_otp(
            to_email=security_settings.email,
            recipient_name=user.full_name,
            otp_code=otp_code,
            expiry_minutes=settings.otp_expiry_minutes,
            ip_address=audit.client_ip(request),
        )
    except EmailError:
        db.rollback()
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "smtp_delivery_failed"},
        )
        db.commit()
        raise HTTPException(
            status_code=503,
            detail="Unable to deliver verification code via email. Please try again shortly.",
        ) from None

    audit.record(
        db,
        action=audit.TWO_FACTOR_CHALLENGE_SENT,
        actor_username=user.username,
        entity_type="user",
        entity_id=user.id,
        request=request,
        details={"method": security_settings.two_factor_method},
    )
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to create login verification challenge.",
        ) from None

    return TwoFactorChallengeResponse(
        challenge_id=challenge_id,
        method="email",
        masked_destination=mask_email(security_settings.email),
        expires_in_seconds=expiry_seconds,
        resend_cooldown_seconds=settings.otp_resend_cooldown_seconds,
        resends_remaining=settings.otp_max_resends,
    )


def verify_login_2fa_challenge(
    db: Session,
    *,
    data: Verify2FARequest,
    now: datetime,
    request,
    response: Response,
) -> LoginResponse:
    """Validate a 2FA OTP challenge and establish a session on success."""
    generic_failure = HTTPException(
        status_code=401,
        detail="Invalid or expired verification code.",
    )

    challenge = db.execute(
        select(AuthOtpChallenge)
        .where(AuthOtpChallenge.challenge_id == data.challenge_id)
        .with_for_update()
    ).scalar_one_or_none()

    if challenge is None or challenge.purpose != "login_2fa":
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=data.username,
            request=request,
            details={"reason": "unknown_challenge"},
        )
        db.commit()
        raise generic_failure

    user_row = db.execute(
        select(User, Role.name)
        .join(Role, Role.id == User.role_id)
        .where(User.id == challenge.user_id)
        .with_for_update(of=User)
    ).one_or_none()

    if user_row is None:
        challenge.invalidated_at = now
        db.commit()
        raise generic_failure

    user, role_name = user_row
    clear_expired_lock(user, now)

    if not user.is_active or is_locked(user, now):
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "account_blocked"},
        )
        db.commit()
        raise generic_failure

    if data.username is not None and data.username != user.username:
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=data.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "username_mismatch"},
        )
        db.commit()
        raise generic_failure

    if challenge.consumed_at is not None or challenge.invalidated_at is not None:
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "challenge_already_used_or_invalidated"},
        )
        db.commit()
        raise generic_failure

    if _aware(challenge.expires_at) <= now:
        challenge.invalidated_at = now
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "challenge_expired"},
        )
        db.commit()
        raise generic_failure

    if challenge.attempt_count >= challenge.max_attempts:
        challenge.invalidated_at = now
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "max_attempts_exceeded"},
        )
        db.commit()
        raise generic_failure

    challenge.attempt_count += 1
    otp_valid = verify_otp_hash(
        data.otp,
        stored_hash=challenge.otp_hash,
        salt=challenge.otp_salt,
        purpose="login_2fa",
        user_id=user.id,
    )

    if not otp_valid:
        reason = "invalid_otp"
        if challenge.attempt_count >= challenge.max_attempts:
            challenge.invalidated_at = now
            reason = "max_attempts_exceeded"
        user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={
                "reason": reason,
                "attempt": challenge.attempt_count,
            },
        )
        if user.failed_login_attempts >= settings.login_max_failed_attempts:
            user.locked_until = now + timedelta(
                minutes=settings.login_lockout_minutes
            )
            audit.record(
                db,
                action=audit.LOGIN_LOCKED,
                outcome="failure",
                actor_username=user.username,
                entity_type="user",
                entity_id=user.id,
                request=request,
                details={
                    "reason": "otp_brute_force",
                    "locked_minutes": settings.login_lockout_minutes,
                },
            )
        db.commit()
        raise generic_failure

    challenge.consumed_at = now

    class _Actor:
        id = user.id
        username = user.username
        role = role_name

    audit.record(
        db,
        action=audit.TWO_FACTOR_VERIFIED,
        actor=_Actor,
        entity_type="user",
        entity_id=user.id,
        request=request,
    )

    return establish_user_session(
        db,
        user=user,
        role_name=role_name,
        now=now,
        request=request,
        response=response,
    )


def resend_login_2fa_challenge(
    db: Session,
    *,
    data: Resend2FARequest,
    now: datetime,
    request,
    smtp_service: SmtpEmailService | None = None,
) -> Resend2FAResponse:
    """Invalidate the previous OTP and issue a fresh one with cooldown & cap checks."""
    generic_bad_request = HTTPException(
        status_code=400,
        detail="Unable to resend verification code. Please sign in again.",
    )

    challenge = db.execute(
        select(AuthOtpChallenge)
        .where(AuthOtpChallenge.challenge_id == data.challenge_id)
        .with_for_update()
    ).scalar_one_or_none()

    if (
        challenge is None
        or challenge.purpose != "login_2fa"
        or challenge.consumed_at is not None
        or challenge.invalidated_at is not None
        or _aware(challenge.expires_at) <= now
    ):
        raise generic_bad_request

    user = db.execute(
        select(User).where(User.id == challenge.user_id).with_for_update()
    ).scalar_one_or_none()

    if user is None:
        raise generic_bad_request

    clear_expired_lock(user, now)
    if not user.is_active or is_locked(user, now):
        raise generic_bad_request

    elapsed = (now - _aware(challenge.last_sent_at)).total_seconds()
    if elapsed < settings.otp_resend_cooldown_seconds:
        retry_after = max(
            1, math.ceil(settings.otp_resend_cooldown_seconds - elapsed)
        )
        raise HTTPException(
            status_code=429,
            detail=f"Please wait {retry_after} second(s) before requesting a new verification code.",
            headers={"Retry-After": str(retry_after)},
        )

    if challenge.resend_count >= settings.otp_max_resends:
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "max_resends_exceeded"},
        )
        db.commit()
        raise HTTPException(
            status_code=429,
            detail="Maximum verification code resend limit reached. Please sign in again.",
        )

    otp_code = generate_numeric_otp(settings.otp_length)
    otp_salt = generate_otp_salt()
    expiry_seconds = settings.otp_expiry_minutes * 60

    challenge.otp_salt = otp_salt
    challenge.otp_hash = hash_otp(
        otp_code,
        salt=otp_salt,
        purpose="login_2fa",
        user_id=user.id,
    )
    challenge.attempt_count = 0
    challenge.resend_count += 1
    challenge.last_sent_at = now
    challenge.expires_at = now + timedelta(seconds=expiry_seconds)
    db.flush()

    mailer = smtp_service or email_service
    try:
        mailer.send_login_otp(
            to_email=challenge.target_email,
            recipient_name=user.full_name,
            otp_code=otp_code,
            expiry_minutes=settings.otp_expiry_minutes,
            ip_address=audit.client_ip(request),
        )
    except EmailError:
        db.rollback()
        audit.record(
            db,
            action=audit.TWO_FACTOR_CHALLENGE_FAILED,
            outcome="failure",
            actor_username=user.username,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "smtp_resend_failed"},
        )
        db.commit()
        raise HTTPException(
            status_code=503,
            detail="Unable to deliver verification code via email. Please try again shortly.",
        ) from None

    audit.record(
        db,
        action=audit.TWO_FACTOR_RESENT,
        actor_username=user.username,
        entity_type="user",
        entity_id=user.id,
        request=request,
        details={"resend_count": challenge.resend_count},
    )
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to update verification challenge.",
        ) from None

    return Resend2FAResponse(
        challenge_id=challenge.challenge_id,
        method="email",
        masked_destination=mask_email(challenge.target_email),
        expires_in_seconds=expiry_seconds,
        resend_cooldown_seconds=settings.otp_resend_cooldown_seconds,
        resends_remaining=max(0, settings.otp_max_resends - challenge.resend_count),
        message="A new verification code has been sent to your email address.",
    )


def get_user_2fa_status(
    db: Session,
    *,
    user_id: int,
) -> TwoFactorStatusResponse:
    sec = get_security_settings(db, user_id=user_id)
    return build_2fa_status(sec)


def _require_current_password(
    db: Session,
    user: User,
    current_password: str,
    *,
    actor: UserPublic,
    action_context: str,
    request,
) -> None:
    if not verify_password(current_password, user.password_hash):
        audit.record(
            db,
            action=audit.PERMISSION_DENIED,
            outcome="failure",
            actor=actor,
            entity_type="user",
            entity_id=user.id,
            request=request,
            details={"reason": "bad_current_password", "context": action_context},
        )
        db.commit()
        # 403 distinguishes wrong confirmation password from expired session (401)
        raise HTTPException(
            status_code=403,
            detail="Current password is incorrect.",
        )


def request_email_verification(
    db: Session,
    *,
    current_user: UserPublic,
    data: EmailVerificationRequest,
    now: datetime,
    request,
    smtp_service: SmtpEmailService | None = None,
) -> EmailVerificationChallengeResponse:
    """Send an OTP to verify a user's email address before or during 2FA usage."""
    user = db.get(User, current_user.id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=404, detail="User not found.")

    _require_current_password(
        db,
        user,
        data.current_password.get_secret_value(),
        actor=current_user,
        action_context="email_verification_request",
        request=request,
    )

    existing_owner = db.execute(
        select(UserSecuritySettings).where(
            UserSecuritySettings.email == data.email,
            UserSecuritySettings.user_id != current_user.id,
        )
    ).scalar_one_or_none()
    if existing_owner is not None:
        raise HTTPException(
            status_code=409,
            detail="That email address is already verified on another account.",
        )

    latest_pending = db.execute(
        select(AuthOtpChallenge)
        .where(
            AuthOtpChallenge.user_id == current_user.id,
            AuthOtpChallenge.purpose == "verify_email",
            AuthOtpChallenge.consumed_at.is_(None),
            AuthOtpChallenge.invalidated_at.is_(None),
            AuthOtpChallenge.expires_at > now,
        )
        .order_by(AuthOtpChallenge.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()

    if latest_pending is not None:
        elapsed = (now - _aware(latest_pending.last_sent_at)).total_seconds()
        if elapsed < settings.otp_resend_cooldown_seconds:
            retry_after = max(
                1, math.ceil(settings.otp_resend_cooldown_seconds - elapsed)
            )
            raise HTTPException(
                status_code=429,
                detail=f"Please wait {retry_after} second(s) before requesting another verification email.",
                headers={"Retry-After": str(retry_after)},
            )

    sec = get_or_create_security_settings(db, user_id=current_user.id)
    cleanup_expired_challenges(db, now=now)
    _invalidate_active_challenges(
        db,
        user_id=current_user.id,
        purpose="verify_email",
        now=now,
    )

    sec.pending_email = data.email
    otp_code = generate_numeric_otp(settings.otp_length)
    otp_salt = generate_otp_salt()
    challenge_id = generate_challenge_id()
    expiry_seconds = settings.otp_expiry_minutes * 60

    challenge = AuthOtpChallenge(
        challenge_id=challenge_id,
        user_id=current_user.id,
        purpose="verify_email",
        target_email=data.email,
        otp_salt=otp_salt,
        otp_hash=hash_otp(
            otp_code,
            salt=otp_salt,
            purpose="verify_email",
            user_id=current_user.id,
        ),
        attempt_count=0,
        max_attempts=settings.otp_max_attempts,
        resend_count=0,
        last_sent_at=now,
        expires_at=now + timedelta(seconds=expiry_seconds),
        ip_address=audit.client_ip(request),
    )
    db.add(challenge)
    db.flush()

    mailer = smtp_service or email_service
    try:
        mailer.send_email_verification(
            to_email=data.email,
            recipient_name=user.full_name,
            otp_code=otp_code,
            expiry_minutes=settings.otp_expiry_minutes,
        )
    except EmailError:
        db.rollback()
        audit.record(
            db,
            action=audit.EMAIL_VERIFICATION_FAILED,
            outcome="failure",
            actor=current_user,
            entity_type="user",
            entity_id=current_user.id,
            request=request,
            details={"reason": "smtp_delivery_failed"},
        )
        db.commit()
        raise HTTPException(
            status_code=503,
            detail="Unable to send verification email. Check SMTP configuration or try again later.",
        ) from None

    audit.record(
        db,
        action=audit.EMAIL_VERIFICATION_SENT,
        actor=current_user,
        entity_type="user",
        entity_id=current_user.id,
        request=request,
    )
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to start email verification.",
        ) from None

    return EmailVerificationChallengeResponse(
        challenge_id=challenge_id,
        masked_destination=mask_email(data.email),
        expires_in_seconds=expiry_seconds,
        resend_cooldown_seconds=settings.otp_resend_cooldown_seconds,
        message="Verification code sent to your email address.",
    )


def verify_email_otp(
    db: Session,
    *,
    current_user: UserPublic,
    data: VerifyEmailRequest,
    now: datetime,
    request,
    smtp_service: SmtpEmailService | None = None,
) -> TwoFactorStatusResponse:
    """Confirm email ownership using the OTP challenge for the current user."""
    failure = HTTPException(
        status_code=400,
        detail="Invalid or expired email verification code.",
    )

    challenge = db.execute(
        select(AuthOtpChallenge)
        .where(
            AuthOtpChallenge.challenge_id == data.challenge_id,
            AuthOtpChallenge.user_id == current_user.id,
            AuthOtpChallenge.purpose == "verify_email",
        )
        .with_for_update()
    ).scalar_one_or_none()

    if challenge is None:
        audit.record(
            db,
            action=audit.EMAIL_VERIFICATION_FAILED,
            outcome="failure",
            actor=current_user,
            entity_type="user",
            entity_id=current_user.id,
            request=request,
            details={"reason": "unknown_challenge"},
        )
        db.commit()
        raise failure

    if (
        challenge.consumed_at is not None
        or challenge.invalidated_at is not None
        or _aware(challenge.expires_at) <= now
        or challenge.attempt_count >= challenge.max_attempts
    ):
        if challenge.consumed_at is None and challenge.invalidated_at is None:
            challenge.invalidated_at = now
        audit.record(
            db,
            action=audit.EMAIL_VERIFICATION_FAILED,
            outcome="failure",
            actor=current_user,
            entity_type="user",
            entity_id=current_user.id,
            request=request,
            details={"reason": "challenge_expired_or_invalid"},
        )
        db.commit()
        raise failure

    challenge.attempt_count += 1
    otp_valid = verify_otp_hash(
        data.otp,
        stored_hash=challenge.otp_hash,
        salt=challenge.otp_salt,
        purpose="verify_email",
        user_id=current_user.id,
    )
    if not otp_valid:
        if challenge.attempt_count >= challenge.max_attempts:
            challenge.invalidated_at = now
        audit.record(
            db,
            action=audit.EMAIL_VERIFICATION_FAILED,
            outcome="failure",
            actor=current_user,
            entity_type="user",
            entity_id=current_user.id,
            request=request,
            details={"reason": "invalid_otp", "attempt": challenge.attempt_count},
        )
        db.commit()
        raise failure

    existing_owner = db.execute(
        select(UserSecuritySettings).where(
            UserSecuritySettings.email == challenge.target_email,
            UserSecuritySettings.user_id != current_user.id,
        )
    ).scalar_one_or_none()
    if existing_owner is not None:
        challenge.invalidated_at = now
        db.commit()
        raise HTTPException(
            status_code=409,
            detail="That email address is already verified on another account.",
        )

    sec = get_or_create_security_settings(db, user_id=current_user.id)
    previous_email = sec.email
    sec.email = challenge.target_email
    sec.email_verified_at = now
    sec.pending_email = None
    challenge.consumed_at = now

    audit.record(
        db,
        action=audit.EMAIL_VERIFIED,
        actor=current_user,
        entity_type="user",
        entity_id=current_user.id,
        request=request,
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="That email address is already verified on another account.",
        ) from None
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to save verified email address.",
        ) from None

    mailer = smtp_service or email_service
    if previous_email and previous_email != sec.email:
        try:
            mailer.send_security_alert(
                to_email=previous_email,
                recipient_name=current_user.full_name,
                event_title="Account Email Address Changed",
                event_summary=(
                    f"The verified security email for your account (@{current_user.username}) "
                    "was changed to a new address."
                ),
                occurred_at=now,
                ip_address=audit.client_ip(request),
            )
        except EmailError:
            logger.warning(
                "security_alert_failed event=email_changed user_id=%s",
                current_user.id,
            )

    return build_2fa_status(sec)


def enable_2fa(
    db: Session,
    *,
    current_user: UserPublic,
    data: Enable2FARequest,
    now: datetime,
    request,
    smtp_service: SmtpEmailService | None = None,
) -> TwoFactorStatusResponse:
    user = db.get(User, current_user.id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=404, detail="User not found.")

    _require_current_password(
        db,
        user,
        data.current_password.get_secret_value(),
        actor=current_user,
        action_context="enable_2fa",
        request=request,
    )

    sec = get_security_settings(db, user_id=current_user.id)
    if sec is None or not sec.email or sec.email_verified_at is None:
        raise HTTPException(
            status_code=400,
            detail="Verify your email address before enabling two-factor authentication.",
        )

    sec.is_2fa_enabled = True
    sec.two_factor_method = data.method
    sec.two_factor_enabled_at = now

    audit.record(
        db,
        action=audit.TWO_FACTOR_ENABLED,
        actor=current_user,
        entity_type="user",
        entity_id=current_user.id,
        request=request,
        details={"method": data.method},
    )
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to enable two-factor authentication.",
        ) from None

    mailer = smtp_service or email_service
    try:
        mailer.send_security_alert(
            to_email=sec.email,
            recipient_name=user.full_name,
            event_title="Two-Factor Authentication Enabled",
            event_summary=(
                "Email-based two-factor authentication (2FA) has been enabled on your staff account."
            ),
            occurred_at=now,
            ip_address=audit.client_ip(request),
        )
    except EmailError:
        logger.warning(
            "security_alert_failed event=2fa_enabled user_id=%s",
            current_user.id,
        )

    return build_2fa_status(sec)


def disable_2fa(
    db: Session,
    *,
    current_user: UserPublic,
    data: Disable2FARequest,
    now: datetime,
    request,
    smtp_service: SmtpEmailService | None = None,
) -> TwoFactorStatusResponse:
    user = db.get(User, current_user.id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=404, detail="User not found.")

    _require_current_password(
        db,
        user,
        data.current_password.get_secret_value(),
        actor=current_user,
        action_context="disable_2fa",
        request=request,
    )

    sec = get_or_create_security_settings(db, user_id=current_user.id)
    sec.is_2fa_enabled = False
    sec.two_factor_enabled_at = None
    _invalidate_active_challenges(
        db,
        user_id=current_user.id,
        purpose="login_2fa",
        now=now,
    )

    audit.record(
        db,
        action=audit.TWO_FACTOR_DISABLED,
        actor=current_user,
        entity_type="user",
        entity_id=current_user.id,
        request=request,
    )
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to disable two-factor authentication.",
        ) from None

    if sec.email and sec.email_verified_at is not None:
        mailer = smtp_service or email_service
        try:
            mailer.send_security_alert(
                to_email=sec.email,
                recipient_name=user.full_name,
                event_title="Two-Factor Authentication Disabled",
                event_summary=(
                    "Two-factor authentication (2FA) has been disabled on your staff account."
                ),
                occurred_at=now,
                ip_address=audit.client_ip(request),
            )
        except EmailError:
            logger.warning(
                "security_alert_failed event=2fa_disabled user_id=%s",
                current_user.id,
            )

    return build_2fa_status(sec)
