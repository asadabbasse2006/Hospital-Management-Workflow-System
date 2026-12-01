from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.ids import yearly_code
from app.db.models import (
    Consultation,
    Medicine,
    Prescription,
    PrescriptionItem,
)


def get_consultation_by_id(
    db: Session,
    consultation_id: int,
) -> Consultation | None:
    """Find a consultation by its internal database ID."""
    return db.get(Consultation, consultation_id)


def get_medicine_by_id(
    db: Session,
    medicine_id: int,
) -> Medicine | None:
    """Find a medicine by its internal database ID."""
    return db.get(Medicine, medicine_id)


def get_prescription_by_id(
    db: Session,
    prescription_id: int,
    *,
    for_update: bool = False,
) -> Prescription | None:
    """Find a prescription and eagerly load its items."""
    statement = (
        select(Prescription)
        .where(Prescription.id == prescription_id)
        .options(selectinload(Prescription.items))
    )

    if for_update:
        statement = statement.with_for_update()

    return db.scalar(statement)


def get_prescription_by_consultation_id(
    db: Session,
    consultation_id: int,
) -> Prescription | None:
    """Find the prescription associated with a consultation."""
    statement = (
        select(Prescription)
        .where(Prescription.consultation_id == consultation_id)
        .options(selectinload(Prescription.items))
    )

    return db.scalar(statement)


def list_prescriptions(
    db: Session,
    *,
    doctor_id: int | None = None,
    status: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[Prescription]:
    """List prescriptions with optional doctor and status filters."""
    statement = (
        select(Prescription)
        .options(selectinload(Prescription.items))
        .order_by(Prescription.created_at.desc(), Prescription.id.desc())
        .limit(limit)
        .offset(offset)
    )

    if doctor_id is not None:
        statement = (
            statement
            .join(
                Consultation,
                Prescription.consultation_id == Consultation.id,
            )
            .where(Consultation.doctor_id == doctor_id)
        )

    if status is not None:
        statement = statement.where(Prescription.status == status)

    return list(db.scalars(statement).all())


def create_prescription(
    db: Session,
    *,
    consultation_id: int,
    notes: str | None = None,
) -> Prescription:
    """Create a draft prescription with a unique business number."""
    prescription = Prescription(
        prescription_number=yearly_code(
            db,
            prefix="RX",
            sequence="prescription",
        ),
        consultation_id=consultation_id,
        status="Draft",
        notes=notes,
    )

    db.add(prescription)
    db.flush()

    return prescription


def update_prescription_notes(
    db: Session,
    prescription: Prescription,
    notes: str | None,
) -> Prescription:
    """Update notes on a draft prescription."""
    prescription.notes = notes
    db.add(prescription)
    db.flush()

    return prescription


def create_prescription_item(
    db: Session,
    *,
    prescription_id: int,
    medicine: Medicine,
    dosage: str,
    route: str | None,
    frequency: str,
    duration_days: int | None,
    quantity,
    instructions: str | None,
) -> PrescriptionItem:
    """Add a medicine item and snapshot its unit of measure."""
    item = PrescriptionItem(
        prescription_id=prescription_id,
        medicine_id=medicine.id,
        unit_of_measure=medicine.unit_of_measure,
        dosage=dosage,
        route=route,
        frequency=frequency,
        duration_days=duration_days,
        quantity=quantity,
        dispensed_quantity=0,
        instructions=instructions,
    )

    db.add(item)
    db.flush()

    return item


def get_consultation_by_id(
    db: Session,
    consultation_id: int,
    *,
    for_update: bool = False,
) -> Consultation | None:
    """Find a consultation, optionally locking its row."""
    statement = select(Consultation).where(
        Consultation.id == consultation_id
    )

    if for_update:
        statement = statement.with_for_update()

    return db.scalar(statement)


def delete_prescription_item(
    db: Session,
    item: PrescriptionItem,
) -> None:
    """Delete an item from a draft prescription."""
    db.delete(item)
    db.flush()


def get_prescription_item_by_id(
    db: Session,
    prescription_id: int,
    item_id: int,
) -> PrescriptionItem | None:
    statement = select(PrescriptionItem).where(
        PrescriptionItem.id == item_id,
        PrescriptionItem.prescription_id == prescription_id,
    )

    return db.scalar(statement)
