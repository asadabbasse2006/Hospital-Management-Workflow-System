from datetime import datetime, timedelta, timezone
import hmac

from fastapi import Cookie, Depends, Header, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import Role, User, UserSession
from app.db.session import get_db
from app.modules.audit import service as audit
from app.modules.auth.schemas import UserPublic
from app.modules.auth.security import hash_session_token


SESSION_TTL_HOURS = settings.session_absolute_ttl_hours
SESSION_TTL_SECONDS = SESSION_TTL_HOURS * 60 * 60
SESSION_IDLE_TIMEOUT = timedelta(minutes=settings.session_idle_timeout_minutes)

# last_seen_at is refreshed at most this often, to avoid a write per request.
LAST_SEEN_REFRESH_INTERVAL = timedelta(seconds=60)

# The __Host- prefix is used only when running behind HTTPS in production.
SESSION_COOKIE_NAME = (
    "__Host-hospital_session"
    if settings.app_env == "production"
    else "hospital_session"
)

COOKIE_SECURE = settings.app_env == "production"

ALL_ROLES = (
    "Admin",
    "Receptionist",
    "Doctor",
    "Lab Assistant",
    "Pathologist",
    "Pharmacy Assistant",
    "Printing Assistant",
)


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
    session_token: str | None = Cookie(
        default=None,
        alias=SESSION_COOKIE_NAME,
    ),
) -> UserPublic:
    """Validate the session cookie and return the authenticated user."""

    if not session_token:
        raise HTTPException(
            status_code=401,
            detail="Authentication required.",
        )

    now = datetime.now(timezone.utc)
    token_digest = hash_session_token(session_token)

    statement = (
        select(UserSession, User, Role.name)
        .join(User, User.id == UserSession.user_id)
        .join(Role, Role.id == User.role_id)
        .where(
            UserSession.token_hash == token_digest,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
            User.is_active.is_(True),
        )
    )

    row = db.execute(statement).one_or_none()

    if row is None:
        raise HTTPException(
            status_code=401,
            detail="Session is invalid or expired.",
        )

    session_record, user, role_name = row

    current_user = UserPublic(
        id=user.id,
        username=user.username,
        full_name=user.full_name,
        role=role_name,
        department_id=user.department_id,
    )

    last_seen = session_record.last_seen_at
    if last_seen.tzinfo is None:
        last_seen = last_seen.replace(tzinfo=timezone.utc)

    # Inactivity timeout (SRS SEC-5): end the session if unused too long.
    if now - last_seen > SESSION_IDLE_TIMEOUT:
        session_record.revoked_at = now
        audit.record(
            db,
            action=audit.SESSION_IDLE_EXPIRED,
            outcome="failure",
            actor=current_user,
            request=request,
        )
        db.commit()
        raise HTTPException(
            status_code=401,
            detail="Session expired due to inactivity.",
        )

    if now - last_seen > LAST_SEEN_REFRESH_INTERVAL:
        session_record.last_seen_at = now
        db.commit()
        db.refresh(session_record)

    # Used by the CSRF and logout dependencies for this request.
    request.state.auth_session = session_record

    return current_user


def require_roles(*allowed_roles: str):
    """Build a dependency that rejects users without an allowed role."""

    def role_checker(
        request: Request,
        current_user: UserPublic = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> UserPublic:
        if current_user.role not in allowed_roles:
            # Denied attempts are security-relevant: keep a durable record
            # even though the request itself is rejected.
            audit.record(
                db,
                action=audit.PERMISSION_DENIED,
                outcome="denied",
                actor=current_user,
                request=request,
                details={
                    "method": request.method,
                    "path": request.url.path,
                    "required_roles": list(allowed_roles),
                },
            )
            db.commit()
            raise HTTPException(
                status_code=403,
                detail="You do not have permission to perform this action.",
            )

        return current_user

    return role_checker


def require_csrf(
    request: Request,
    x_csrf_token: str | None = Header(
        default=None,
        alias="X-CSRF-Token",
    ),
    _current_user: UserPublic = Depends(get_current_user),
) -> None:
    """Require the CSRF token associated with the authenticated session."""

    session_record = getattr(request.state, "auth_session", None)

    if (
        session_record is None
        or not x_csrf_token
        or not hmac.compare_digest(
            session_record.csrf_token,
            x_csrf_token,
        )
    ):
        raise HTTPException(
            status_code=403,
            detail="Missing or invalid CSRF token.",
        )