"""Human-readable business IDs backed by atomic database counters."""

from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.db.models import IdSequence

HOSPITAL_TZ = ZoneInfo("Asia/Karachi")


def next_sequence(db: Session, name: str) -> int:
    """Atomically increment and return a named counter (gap-tolerant)."""
    db.execute(
        pg_insert(IdSequence)
        .values(name=name, value=0)
        .on_conflict_do_nothing(index_elements=[IdSequence.name])
    )
    return db.execute(
        update(IdSequence)
        .where(IdSequence.name == name)
        .values(value=IdSequence.value + 1)
        .returning(IdSequence.value)
    ).scalar_one()


def yearly_code(db: Session, *, prefix: str, sequence: str) -> str:
    """e.g. LO-2026-00042; the counter restarts each (hospital-local) year."""
    year = datetime.now(HOSPITAL_TZ).year
    number = next_sequence(db, f"{sequence}_{year}")
    return f"{prefix}-{year}-{number:05d}"
