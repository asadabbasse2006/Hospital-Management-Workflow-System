from datetime import datetime, timedelta, timezone
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.rate_limit import limiter
from app.db.models import Role, User, UserSession
from app.db.session import get_db
from app.modules.audit import service as audit
from app.modules.auth import service as auth_service
from app.modules.auth.dependencies import (
    COOKIE_SECURE,
    SESSION_COOKIE_NAME,
    SESSION_TTL_HOURS,
    SESSION_TTL_SECONDS,
    get_current_user,
    require_csrf,
)
from app.modules.auth.schemas import (
    CSRFResponse,
    LoginRequest,
    LoginResponse,
    UserPublic,
)
from app.modules.auth.security import (
    DUMMY_PASSWORD_HASH,
    hash_session_token,
    verify_password,
)


router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login", response_model=LoginResponse)
@limiter.limit(settings.login_rate_limit_per_ip)
def login(
    request: Request,
    response: Response,
    data: LoginRequest,
    db: Session = Depends(get_db),
):
    """Verify credentials and establish a server-side session."""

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
    auth_service.record_successful_login(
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