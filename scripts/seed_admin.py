"""Secure interactive bootstrap script for the initial HWMS Admin account.

Replaces the legacy broken seeding script:
- Uses the current `User` model and Argon2id `app.modules.auth.security.hash_password`.
- Never calls `Base.metadata.create_all()` (Alembic owns schema migrations).
- Never uses a hardcoded default password and never prints credentials or tokens.
- Seeds all 7 standard roles idempotently so Admin User Management works immediately.

Usage:
  Create initial admin (prompts securely for password):
    python -m scripts.seed_admin

  Reset an existing admin's password and clear any lockout:
    python -m scripts.seed_admin --reset-password
"""

import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import settings
from app.db.models import Role, User
from app.db.session import SessionLocal, engine
from scripts.create_user import (
    create_user_account,
    ensure_schema_ready,
    ensure_standard_roles,
    prompt_valid_password,
    reset_user_password,
)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="Bootstrap or reset an HWMS Administrator account safely."
    )
    parser.add_argument(
        "--username",
        default="admin",
        help="Administrator username (default: admin).",
    )
    parser.add_argument(
        "--full-name",
        dest="full_name",
        default="System Administrator",
        help="Administrator full name (default: System Administrator).",
    )
    parser.add_argument(
        "--reset-password",
        action="store_true",
        help="Reset password, clear lockouts, and revoke active sessions if the admin already exists.",
    )
    args = parser.parse_args(argv)

    db_name = make_url(settings.database_url).database or "<unknown>"
    print(f"Target database: {db_name} (APP_ENV={settings.app_env})")

    ensure_schema_ready(engine)

    username = args.username.strip().lower()

    with SessionLocal() as db:
        ensure_standard_roles(db)
        db.commit()

        existing = db.execute(
            select(User, Role.name)
            .join(Role, Role.id == User.role_id)
            .where(User.username == username)
        ).one_or_none()

    if existing is not None and not args.reset_password:
        user, role_name = existing
        print(
            f"User '{user.username}' already exists in '{db_name}' "
            f"(id={user.id}, role='{role_name}', is_active={user.is_active}, "
            f"failed_login_attempts={user.failed_login_attempts}, "
            f"locked={user.locked_until is not None})."
        )
        print(
            "No changes made. Run 'python -m scripts.seed_admin --reset-password' "
            "to set a new password and clear lockouts."
        )
        return

    if existing is not None and args.reset_password:
        new_password = prompt_valid_password(
            f"New password for '{username}' (minimum 12 characters): "
        )
        with SessionLocal() as db:
            try:
                updated = reset_user_password(
                    db,
                    username=username,
                    new_password=new_password,
                    activate=True,
                )
            except SQLAlchemyError:
                db.rollback()
                raise SystemExit("Failed to reset administrator password.") from None

        print(
            f"Administrator '{updated.username}' password updated in '{db_name}' "
            f"(is_active={updated.is_active}, lockouts cleared, active sessions revoked)."
        )
        return

    password = prompt_valid_password(
        f"Create password for '{username}' (minimum 12 characters): "
    )
    with SessionLocal() as db:
        try:
            created = create_user_account(
                db,
                username=username,
                full_name=args.full_name,
                role_name="Admin",
                password=password,
            )
        except SQLAlchemyError:
            db.rollback()
            raise SystemExit("Failed to create administrator account.") from None

    print(
        f"Created active Administrator '{created.username}' (id={created.id}) "
        f"and verified all 7 standard roles in '{db_name}'."
    )


if __name__ == "__main__":
    main()
