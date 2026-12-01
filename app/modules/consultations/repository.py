
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Consultation, Visit


def get_visit_by_business_id(
    db: Session,
    visit_business_id: str,
    *,
    for_update: bool = False,
) -> Visit | None:
    """Retrieve a Visit using its business ID."""
    statement = select(Visit).where(
        Visit.visit_id == visit_business_id.strip().upper()
    )

    if for_update:
        statement = statement.with_for_update()

    return db.scalar(statement)


def get_consultation_by_visit_id(
    db: Session,
    visit_id: int,
) -> Consultation | None:
    """Retrieve the Consultation associated with a Visit."""
    statement = select(Consultation).where(
        Consultation.visit_id == visit_id
    )
    return db.scalar(statement)


def create_consultation(
    db: Session,
    *,
    visit_id: int,
    doctor_id: int,
    clinical_data: dict,
) -> Consultation:
    """Add a new Consultation draft to the current transaction."""
    consultation = Consultation(
        visit_id=visit_id,
        doctor_id=doctor_id,
        **clinical_data,
        status="Draft",
    )
    db.add(consultation)
    db.flush()
    return consultation
