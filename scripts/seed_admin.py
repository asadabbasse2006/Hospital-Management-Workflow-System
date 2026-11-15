import os
import sys
from pathlib import Path

# ------------------------------------------------------------------
# Make sure the project root is on PYTHONPATH so `app.*` imports work
# ------------------------------------------------------------------
sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.db.session import engine          # engine for DB connection
from app.db.base import Base               # <-- correct import for Base
from sqlalchemy.orm import Session
from app.db.models import User, Role, UserSession
from app.core.security import get_password_hash, hash_session_token
from datetime import datetime, timezone, timedelta
import secrets


def get_or_create_role(db: Session, name: str) -> Role:
    """Return an existing Role or create a new one."""
    role = db.query(Role).filter_by(name=name).first()
    if not role:
        role = Role(name=name)
        db.add(role)
        db.commit()
        db.refresh(role)
    return role


def create_admin_user(db: Session):
    """Create the admin user if it does not already exist."""
    admin_email = os.getenv("SEED_ADMIN_EMAIL", "admin@hospital.local")
    admin_username = os.getenv("SEED_ADMIN_USERNAME", "admin")
    admin_password = os.getenv("SEED_ADMIN_PASSWORD", "AdminPass123!")

    existing = (
        db.query(User)
        .filter((User.username == admin_username) | (User.email == admin_email))
        .first()
    )
    if existing:
        print(f"✅ Admin user already exists (id={existing.id})")
        return existing

    admin_role = get_or_create_role(db, "Admin")

    user = User(
        username=admin_username,
        email=admin_email,
        full_name="System Administrator",
        password_hash=get_password_hash(admin_password),
        role_id=admin_role.id,
        is_active=True,
        is_superuser=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    print(f"🟢 Created admin user (id={user.id})")
    return user


def create_initial_session(db: Session, user: User):
    """Create a fresh session for the admin (useful for quick manual testing)."""
    existing = (
        db.query(UserSession)
        .filter_by(user_id=user.id, revoked_at=None)
        .order_by(UserSession.expires_at.desc())
        .first()
    )
    if existing:
        print("🔹 Existing active session found – nothing to do.")
        return

    raw_token = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=settings.SESSION_TTL_HOURS)

    session = UserSession(
        user_id=user.id,
        token_hash=hash_session_token(raw_token),
        csrf_token=csrf_token,
        expires_at=expires_at,
    )
    db.add(session)
    db.commit()
    db.refresh(session)

    # Show the values you’ll need for manual API calls / Swagger
    print("\n=== ADMIN LOGIN CREDENTIALS ===")
    print(f"Username: {user.username}")
    print(f"Password: {os.getenv('SEED_ADMIN_PASSWORD', 'AdminPass123!')}")
    print(f"CSRF token: {csrf_token}")
    print(f"Session cookie value (raw token): {raw_token}")
    print("==============================\n")


def main():
    # Ensure all tables exist (useful when migrations haven’t been run yet)
    Base.metadata.create_all(bind=engine)

    with Session(engine) as db:
        admin = create_admin_user(db)
        create_initial_session(db, admin)


if __name__ == "__main__":
    main()