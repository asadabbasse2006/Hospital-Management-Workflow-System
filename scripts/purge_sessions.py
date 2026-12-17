"""Delete expired/revoked sessions and stale OTP challenges older than retention windows.

Supports both one-shot execution (cron / Task Scheduler) and Docker daemon loop mode:
  One-shot: python -m scripts.purge_sessions
  Loop:     python -m scripts.purge_sessions --loop --interval-seconds 86400

Uses a PostgreSQL transaction-scoped advisory lock so at most one purge runs at a time.
"""

import argparse
from datetime import datetime, timedelta, timezone
import logging
from pathlib import Path
import signal
import sys
import threading

from sqlalchemy import delete, or_, text
from sqlalchemy.exc import SQLAlchemyError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.logging import configure_logging
from app.db.models import UserSession
from app.db.session import SessionLocal
from app.modules.auth.service import cleanup_expired_challenges

DEFAULT_SESSION_RETENTION_DAYS = 7
DEFAULT_CHALLENGE_RETENTION_HOURS = 24
DEFAULT_INTERVAL_SECONDS = 86_400

# Dedicated PostgreSQL advisory lock id (distinct from audit._CHAIN_LOCK_KEY = 727_001).
_MAINTENANCE_LOCK_KEY = 727_002

logger = logging.getLogger("hospital.maintenance")


def purge_records(
    db,
    *,
    now: datetime,
    session_retention_days: int = DEFAULT_SESSION_RETENTION_DAYS,
    challenge_retention_hours: int = DEFAULT_CHALLENGE_RETENTION_HOURS,
) -> tuple[int, int, bool]:
    """Purge expired/revoked sessions and stale OTP challenges in one transaction.

    Returns ``(purged_sessions, purged_challenges, acquired_lock)``.
    """
    if db.get_bind().dialect.name == "postgresql":
        acquired = bool(
            db.execute(
                text("SELECT pg_try_advisory_xact_lock(:key)"),
                {"key": _MAINTENANCE_LOCK_KEY},
            ).scalar_one()
        )
        if not acquired:
            db.rollback()
            logger.info("maintenance_purge_skipped reason=lock_held")
            return 0, 0, False

    session_cutoff = now - timedelta(days=session_retention_days)
    session_result = db.execute(
        delete(UserSession)
        .where(
            or_(
                UserSession.expires_at < session_cutoff,
                UserSession.revoked_at < session_cutoff,
            )
        )
        .execution_options(synchronize_session=False)
    )
    purged_sessions = int(session_result.rowcount or 0)
    purged_challenges = cleanup_expired_challenges(
        db,
        now=now,
        retention_hours=challenge_retention_hours,
    )
    db.commit()
    return purged_sessions, purged_challenges, True


def run_once(
    *,
    session_retention_days: int = DEFAULT_SESSION_RETENTION_DAYS,
    challenge_retention_hours: int = DEFAULT_CHALLENGE_RETENTION_HOURS,
) -> int:
    now = datetime.now(timezone.utc)
    try:
        with SessionLocal() as db:
            result = purge_records(
                db,
                now=now,
                session_retention_days=session_retention_days,
                challenge_retention_hours=challenge_retention_hours,
            )
            purged_sessions, purged_challenges = result[0], result[1]
            acquired = result[2] if len(result) > 2 else True
    except SQLAlchemyError as exc:
        logger.error(
            "maintenance_purge_failed error_type=%s",
            type(exc).__name__,
        )
        return 1

    if acquired:
        logger.info(
            "maintenance_purge_completed purged_sessions=%d purged_challenges=%d",
            purged_sessions,
            purged_challenges,
        )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Purge expired/revoked sessions and stale OTP challenges."
    )
    parser.add_argument(
        "--session-retention-days",
        type=int,
        default=DEFAULT_SESSION_RETENTION_DAYS,
        help="Days to retain expired or revoked sessions (default: 7).",
    )
    parser.add_argument(
        "--challenge-retention-hours",
        type=int,
        default=DEFAULT_CHALLENGE_RETENTION_HOURS,
        help="Hours to retain expired OTP challenges (default: 24).",
    )
    parser.add_argument(
        "--loop",
        action="store_true",
        help="Run continuously on --interval-seconds for Docker maintenance service.",
    )
    parser.add_argument(
        "--interval-seconds",
        type=int,
        default=DEFAULT_INTERVAL_SECONDS,
        help="Seconds between purge runs when --loop is enabled (default: 86400).",
    )
    args = parser.parse_args(argv)

    if (
        args.session_retention_days < 1
        or args.challenge_retention_hours < 1
        or args.interval_seconds < 10
    ):
        print(
            "Retention windows must be >= 1 and interval-seconds must be >= 10.",
            file=sys.stderr,
        )
        return 2

    configure_logging()

    if not args.loop:
        return run_once(
            session_retention_days=args.session_retention_days,
            challenge_retention_hours=args.challenge_retention_hours,
        )

    stop_event = threading.Event()

    def _handle_signal(_signum, _frame):
        stop_event.set()

    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)

    logger.info(
        "maintenance_scheduler_started interval_seconds=%d session_retention_days=%d challenge_retention_hours=%d",
        args.interval_seconds,
        args.session_retention_days,
        args.challenge_retention_hours,
    )
    while not stop_event.is_set():
        run_once(
            session_retention_days=args.session_retention_days,
            challenge_retention_hours=args.challenge_retention_hours,
        )
        stop_event.wait(args.interval_seconds)

    logger.info("maintenance_scheduler_stopped")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
