"""Secure CLI utility to seed standard roles, create staff users, or reset passwords.

Examples:
  Interactive user creation (also seeds standard roles if missing):
    python -m scripts.create_user

  Direct Admin bootstrap (prompts securely for password via hidden input):
    python -m scripts.create_user --username admin --full-name "System Administrator" --role Admin

  Safe password reset (clears lockout, revokes active sessions, records audit log):
    python -m scripts.create_user --reset-password --username admin

Never accepts plaintext passwords on the command line and never logs secrets.
"""

import argparse
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from getpass import getpass
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import inspect, select, update
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import DoctorProfile, Role, User, UserSession
from app.db.session import SessionLocal, engine
from app.modules.audit import service as audit
from app.modules.auth.dependencies import ALL_ROLES
from app.modules.auth.security import hash_password

USERNAME_PATTERN = re.compile(r"[a-z0-9._-]{3,100}")


def ensure_schema_ready(target_engine=engine) -> None:
    """Verify core Alembic tables exist before writing (never runs create_all)."""
    existing = set(inspect(target_engine).get_table_names())
    required = {"roles", "users", "user_sessions", "audit_logs"}
    missing = sorted(required - existing)
    if missing:
        raise SystemExit(
            f"Database schema is missing required tables ({', '.join(missing)}). "
            "Run 'alembic upgrade head' against the target database first."
        )


def ensure_standard_roles(db: Session) -> dict[str, Role]:
    """Idempotently seed all 7 standard HWMS roles required by RBAC and User Management."""
    existing_roles = {
        role.name: role for role in db.scalars(select(Role)).all()
    }
    for role_name in ALL_ROLES:
        if role_name not in existing_roles:
            role = Role(name=role_name)
            db.add(role)
            db.flush()
            existing_roles[role_name] = role
    return existing_roles


def prompt_valid_password(prompt_label: str = "Password (minimum 12 characters): ") -> str:
    password = getpass(prompt_label)
    confirmation = getpass("Confirm password: ")

    if not 12 <= len(password) <= 128:
        raise SystemExit("Password must be 12-128 characters.")

    if password != confirmation:
        raise SystemExit("Passwords do not match.")

    return password


def create_user_account(
    db: Session,
    *,
    username: str,
    full_name: str,
    role_name: str,
    password: str,
    consultation_fee: Decimal | None = None,
) -> User:
    normalized_username = username.strip().lower()
    if not USERNAME_PATTERN.fullmatch(normalized_username):
        raise SystemExit("Use 3-100 lowercase letters, numbers, '.', '_' or '-'.")

    cleaned_name = " ".join(full_name.split())
    if len(cleaned_name) < 2:
        raise SystemExit("Full name must be at least 2 characters.")

    if role_name not in ALL_ROLES:
        raise SystemExit(f"Invalid role. Allowed roles: {', '.join(ALL_ROLES)}.")

    if not 12 <= len(password) <= 128:
        raise SystemExit("Password must be 12-128 characters.")

    if role_name == "Doctor":
        if consultation_fee is None or not consultation_fee.is_finite() or consultation_fee < 0:
            raise SystemExit("Doctor accounts require a non-negative consultation fee.")

    roles_by_name = ensure_standard_roles(db)
    role = roles_by_name[role_name]

    if db.scalar(select(User.id).where(User.username == normalized_username)):
        raise SystemExit(
            f"Username '{normalized_username}' already exists. "
            "Use '--reset-password' if you need to reset its password."
        )

    user = User(
        username=normalized_username,
        full_name=cleaned_name,
        password_hash=hash_password(password),
        role_id=role.id,
        department_id=None,
        is_active=True,
    )
    db.add(user)
    db.flush()

    if role_name == "Doctor":
        db.add(
            DoctorProfile(
                user_id=user.id,
                consultation_fee=consultation_fee,
            )
        )
        db.flush()

    audit.record(
        db,
        action=audit.USER_CREATED,
        actor_username="system.cli",
        entity_type="user",
        entity_id=user.id,
        details={"username": normalized_username, "role": role_name, "source": "cli"},
    )
    db.commit()
    db.refresh(user)
    return user


def reset_user_password(
    db: Session,
    *,
    username: str,
    new_password: str,
    activate: bool = False,
) -> User:
    normalized_username = username.strip().lower()
    if not 12 <= len(new_password) <= 128:
        raise SystemExit("Password must be 12-128 characters.")

    user = db.scalar(select(User).where(User.username == normalized_username))
    if user is None:
        raise SystemExit(
            f"User '{normalized_username}' does not exist in the target database."
        )

    now = datetime.now(timezone.utc)
    user.password_hash = hash_password(new_password)
    user.failed_login_attempts = 0
    user.locked_until = None
    if activate and not user.is_active:
        user.is_active = True

    # Revoke any active sessions so compromised or stale sessions cannot persist.
    db.execute(
        update(UserSession)
        .where(
            UserSession.user_id == user.id,
            UserSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )

    audit.record(
        db,
        action=audit.USER_UPDATED,
        actor_username="system.cli",
        entity_type="user",
        entity_id=user.id,
        details={
            "fields": ["password_hash"],
            "lockout_cleared": True,
            "sessions_revoked": True,
            "is_active": user.is_active,
            "source": "cli",
        },
    )
    db.commit()
    db.refresh(user)
    return user


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Seed standard roles, create a staff user, or reset a user's password safely."
    )
    parser.add_argument("--username", help="Account username (3-100 chars, lowercase).")
    parser.add_argument("--full-name", dest="full_name", help="Staff member's full name.")
    parser.add_argument(
        "--role",
        dest="role_name",
        help=f"Role name ({', '.join(ALL_ROLES)}).",
    )
    parser.add_argument(
        "--fee",
        dest="consultation_fee",
        help="Consultation fee (required only when --role Doctor).",
    )
    parser.add_argument(
        "--reset-password",
        action="store_true",
        help="Reset the password of an existing user, clear lockouts, and revoke active sessions.",
    )
    parser.add_argument(
        "--activate",
        action="store_true",
        help="With --reset-password, also re-activate the account if it was inactive.",
    )
    parser.add_argument(
        "--seed-roles-only",
        action="store_true",
        help="Ensure all 7 standard roles exist without creating or modifying users.",
    )
    return parser


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)

    db_name = make_url(settings.database_url).database or "<unknown>"
    print(f"Target database: {db_name} (APP_ENV={settings.app_env})")

    ensure_schema_ready(engine)

    if args.seed_roles_only:
        with SessionLocal() as db:
            try:
                roles = ensure_standard_roles(db)
                db.commit()
            except SQLAlchemyError:
                db.rollback()
                raise SystemExit("Failed to seed standard roles.") from None
        print(f"Verified {len(roles)} standard roles in '{db_name}'.")
        return

    if args.reset_password:
        username = (args.username or input("Username to reset: ")).strip().lower()
        if not USERNAME_PATTERN.fullmatch(username):
            raise SystemExit("Use 3-100 lowercase letters, numbers, '.', '_' or '-'.")
        new_password = prompt_valid_password("New password (minimum 12 characters): ")

        with SessionLocal() as db:
            try:
                user = reset_user_password(
                    db,
                    username=username,
                    new_password=new_password,
                    activate=args.activate,
                )
            except SQLAlchemyError:
                db.rollback()
                raise SystemExit(
                    "Password reset failed. Check the database and try again."
                ) from None

        print(
            f"Password reset completed for '{user.username}' "
            f"(is_active={user.is_active}, lockouts cleared, active sessions revoked)."
        )
        return

    username = (args.username or input("Username: ")).strip().lower()
    if not USERNAME_PATTERN.fullmatch(username):
        raise SystemExit("Use 3-100 lowercase letters, numbers, '.', '_' or '-'.")

    full_name = (args.full_name or input("Full name: ")).strip()
    if not full_name:
        raise SystemExit("Full name is required.")

    role_name = (
        args.role_name
        or input(f"Role ({', '.join(ALL_ROLES)}): ")
    ).strip()
    if role_name not in ALLOWED_ROLES:
        raise SystemExit(f"Invalid role. Choose one of: {', '.join(ALL_ROLES)}.")

    password = prompt_valid_password("Password (minimum 12 characters): ")

    consultation_fee = None
    if role_name == "Doctor":
        raw_fee = (
            args.consultation_fee
            if args.consultation_fee is not None
            else input("Consultation fee: ").strip()
        )
        try:
            consultation_fee = Decimal(raw_fee)
        except InvalidOperation:
            raise SystemExit("Enter a valid consultation fee.") from None

        if not consultation_fee.is_finite() or consultation_fee < 0:
            raise SystemExit("Consultation fee must be non-negative.")

    with SessionLocal() as db:
        try:
            create_user_account(
                db,
                username=username,
                full_name=full_name,
                role_name=role_name,
                password=password,
                consultation_fee=consultation_fee,
            )
        except SQLAlchemyError:
            db.rollback()
            raise SystemExit(
                "User creation failed. Check the database and try again."
            ) from None

    print(f"Created user '{username}' with role '{role_name}' in database '{db_name}'.")


ALLOWED_ROLES = set(ALL_ROLES)


if __name__ == "__main__":
    main()
