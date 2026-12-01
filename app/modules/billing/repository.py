
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.db.models import (
    IdSequence,
    Invoice,
    Patient,
    Visit,
)


def _next_sequence(db: Session, sequence_name: str) -> int:
    """Atomically increment a named business-ID sequence."""
    insert_statement = (
        pg_insert(IdSequence)
        .values(name=sequence_name, value=0)
        .on_conflict_do_nothing(index_elements=[IdSequence.name])
    )
    db.execute(insert_statement)

    value = db.execute(
        update(IdSequence)
        .where(IdSequence.name == sequence_name)
        .values(value=IdSequence.value + 1)
        .returning(IdSequence.value)
    ).scalar_one()

    return value


def next_invoice_number(db: Session) -> str:
    """Generate a unique invoice number for the current Karachi year."""
    year = datetime.now(ZoneInfo("Asia/Karachi")).year
    number = _next_sequence(db, f"invoice_{year}")

    return f"INV-{year}-{number:05d}"


def get_visit_by_business_id(
    db: Session,
    visit_business_id: str,
) -> Visit | None:
    """Find a visit using its business ID."""
    statement = select(Visit).where(
        Visit.visit_id == visit_business_id.strip().upper()
    )
    return db.scalar(statement)


def get_visit_with_lock(
    db: Session,
    visit_business_id: str,
) -> Visit | None:
    """Find and lock a visit while creating its invoice."""
    statement = (
        select(Visit)
        .where(Visit.visit_id == visit_business_id.strip().upper())
        .with_for_update()
    )
    return db.scalar(statement)


def get_invoice_by_number(
    db: Session,
    invoice_number: str,
    *,
    for_update: bool = False,
) -> Invoice | None:
    """Find an invoice by its business number, optionally locking it."""
    statement = select(Invoice).where(
        Invoice.invoice_number == invoice_number.strip().upper()
    )

    if for_update:
        statement = statement.with_for_update()

    return db.scalar(statement)


def get_invoice_by_visit_id(
    db: Session,
    visit_id: int,
) -> Invoice | None:
    """Find the invoice associated with a visit."""
    statement = select(Invoice).where(Invoice.visit_id == visit_id)
    return db.scalar(statement)


def get_patient_by_id(
    db: Session,
    patient_id: int,
) -> Patient | None:
    """Find a patient using the internal database ID."""
    return db.get(Patient, patient_id)
