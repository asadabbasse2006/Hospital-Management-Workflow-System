"""Delete expired/revoked sessions older than a retention window.

Run daily (cron / scheduled task):  python -m scripts.purge_sessions
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, or_

from app.db.models import UserSession
from app.db.session import SessionLocal

RETENTION_DAYS = 7


def main() -> int:
    cutoff = datetime.now(timezone.utc) - timedelta(days=RETENTION_DAYS)
    with SessionLocal() as db:
        result = db.execute(
            delete(UserSession).where(
                or_(
                    UserSession.expires_at < cutoff,
                    UserSession.revoked_at < cutoff,
                )
            )
        )
        db.commit()
    print(f"Purged {result.rowcount} old session(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
