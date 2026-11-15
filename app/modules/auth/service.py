"""Login-protection logic: lockout, success/failure bookkeeping.

Kept out of the router so the rules are testable on their own and can be
reused by the future mobile login endpoint.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import User
from app.modules.audit import service as audit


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
