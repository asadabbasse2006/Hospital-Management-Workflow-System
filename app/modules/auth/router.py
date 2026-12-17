from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.rate_limit import limiter
from app.db.models import Role, User
from app.db.session import get_db
from app.modules.audit import service as audit
from app.modules.auth import service as auth_service
from app.modules.auth.dependencies import (
    COOKIE_SECURE,
    SESSION_COOKIE_NAME,
    get_current_user,
    require_csrf,
)
from app.modules.auth.schemas import (
    CSRFResponse,
    Disable2FARequest,
    EmailVerificationChallengeResponse,
    EmailVerificationRequest,
    Enable2FARequest,
    LoginRequest,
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
    DUMMY_PASSWORD_HASH,
    verify_password,
)


router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login", response_model=LoginResponse | TwoFactorChallengeResponse)
@limiter.limit(settings.login_rate_limit_per_ip)
def login(
    request: Request,
    response: Response,
    data: LoginRequest,
    db: Session = Depends(get_db),
):
    """Verify credentials and either establish a session or issue a 2FA challenge."""

    # Lock only the user row, so concurrent attempts count correctly.
    statement = (
        select(User, Role.name)
        .join(Role, Role.id == User.role_id)
        .where(User.username == data.username)
        .with_for_update(of=User)
    )

    row = db.execute(statement).one_or_none()
    password = data.password.get_secret_value()
    now = datetime.now(timezone.utc)
    generic_failure = HTTPException(
        status_code=401,
        detail="Invalid username or password.",
    )

    if row is None:
        verify_password(password, DUMMY_PASSWORD_HASH)
        auth_service.record_unknown_user_attempt(
            db, username=data.username, request=request
        )
        db.commit()
        raise generic_failure

    user, role_name = row
    auth_service.clear_expired_lock(user, now)

    if auth_service.is_locked(user, now):
        # Same response and similar timing as a wrong password, so the
        # endpoint does not reveal which accounts exist or are locked.
        verify_password(password, DUMMY_PASSWORD_HASH)
        auth_service.record_blocked_attempt(
            db, user=user, reason="account_locked", request=request
        )
        db.commit()
        raise generic_failure

    password_valid = verify_password(password, user.password_hash)

    if not user.is_active:
        auth_service.record_blocked_attempt(
            db, user=user, reason="account_inactive", request=request
        )
        db.commit()
        raise generic_failure

    if not password_valid:
        auth_service.record_failed_password(
            db, user=user, now=now, request=request
        )
        db.commit()
        raise generic_failure

    security_settings = auth_service.get_security_settings(db, user_id=user.id)
    if security_settings is not None and security_settings.is_2fa_enabled:
        return auth_service.create_login_2fa_challenge(
            db,
            user=user,
            security_settings=security_settings,
            now=now,
            request=request,
            response=response,
        )

    return auth_service.establish_user_session(
        db,
        user=user,
        role_name=role_name,
        now=now,
        request=request,
        response=response,
    )


@router.post("/verify-2fa", response_model=LoginResponse)
@limiter.limit(settings.login_rate_limit_per_ip)
def verify_2fa(
    request: Request,
    response: Response,
    data: Verify2FARequest,
    db: Session = Depends(get_db),
):
    """Verify a login 2FA OTP challenge and establish an authenticated session."""
    return auth_service.verify_login_2fa_challenge(
        db,
        data=data,
        now=datetime.now(timezone.utc),
        request=request,
        response=response,
    )


@router.post("/resend-2fa", response_model=Resend2FAResponse)
@limiter.limit(settings.login_rate_limit_per_ip)
def resend_2fa(
    request: Request,
    data: Resend2FARequest,
    db: Session = Depends(get_db),
):
    """Resend a new 2FA OTP code for an active login challenge."""
    return auth_service.resend_login_2fa_challenge(
        db,
        data=data,
        now=datetime.now(timezone.utc),
        request=request,
    )


@router.get("/2fa/status", response_model=TwoFactorStatusResponse)
def get_2fa_status(
    current_user: UserPublic = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return the authenticated user's email verification and 2FA settings."""
    return auth_service.get_user_2fa_status(db, user_id=current_user.id)


@router.post(
    "/email/verification-request",
    response_model=EmailVerificationChallengeResponse,
)
@limiter.limit(settings.login_rate_limit_per_ip)
def request_email_verification(
    request: Request,
    data: EmailVerificationRequest,
    _csrf: None = Depends(require_csrf),
    current_user: UserPublic = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Start email verification by sending a one-time code to the target address."""
    return auth_service.request_email_verification(
        db,
        current_user=current_user,
        data=data,
        now=datetime.now(timezone.utc),
        request=request,
    )


@router.post("/email/verify", response_model=TwoFactorStatusResponse)
@limiter.limit(settings.login_rate_limit_per_ip)
def verify_email(
    request: Request,
    data: VerifyEmailRequest,
    _csrf: None = Depends(require_csrf),
    current_user: UserPublic = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Verify the authenticated user's email address with the OTP code."""
    return auth_service.verify_email_otp(
        db,
        current_user=current_user,
        data=data,
        now=datetime.now(timezone.utc),
        request=request,
    )


@router.post("/2fa/enable", response_model=TwoFactorStatusResponse)
@limiter.limit(settings.login_rate_limit_per_ip)
def enable_2fa(
    request: Request,
    data: Enable2FARequest,
    _csrf: None = Depends(require_csrf),
    current_user: UserPublic = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Enable two-factor authentication after verifying the current password."""
    return auth_service.enable_2fa(
        db,
        current_user=current_user,
        data=data,
        now=datetime.now(timezone.utc),
        request=request,
    )


@router.post("/2fa/disable", response_model=TwoFactorStatusResponse)
@limiter.limit(settings.login_rate_limit_per_ip)
def disable_2fa(
    request: Request,
    data: Disable2FARequest,
    _csrf: None = Depends(require_csrf),
    current_user: UserPublic = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Disable two-factor authentication after verifying the current password."""
    return auth_service.disable_2fa(
        db,
        current_user=current_user,
        data=data,
        now=datetime.now(timezone.utc),
        request=request,
    )


@router.get("/me", response_model=UserPublic)
def get_me(
    current_user: UserPublic = Depends(get_current_user),
):
    """Return the authenticated user's public profile."""
    return current_user


@router.get("/csrf", response_model=CSRFResponse)
def get_csrf_token(
    request: Request,
    _current_user: UserPublic = Depends(get_current_user),
):
    """Return the CSRF token associated with the current session."""
    return CSRFResponse(
        csrf_token=request.state.auth_session.csrf_token
    )


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
    _current_user: UserPublic = Depends(get_current_user),
):
    """Revoke the current session and clear its cookie."""

    session_record = request.state.auth_session
    session_record.revoked_at = datetime.now(timezone.utc)
    audit.record(
        db,
        action=audit.LOGOUT,
        actor=_current_user,
        entity_type="user",
        entity_id=_current_user.id,
        request=request,
    )

    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to end the session.",
        ) from None

    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        secure=COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )

    return {"status": "logged_out"}
