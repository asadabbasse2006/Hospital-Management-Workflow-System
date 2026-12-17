from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import (
    Consultation,
    Medicine,
    Patient,
    Prescription,
    PrescriptionItem,
    StockBatch,
    User,
    Visit,
)
from app.modules.audit import service as audit
from app.modules.pharmacy.prescriptions import repository
from app.modules.pharmacy.prescriptions.schemas import (
    FormularyMedicineRead,
    PrescriptionCancelRequest,
    PrescriptionCreate,
    PrescriptionItemCreate,
    PrescriptionItemRead,
    PrescriptionNotesUpdate,
    PrescriptionRead,
)


KARACHI_TIMEZONE = ZoneInfo("Asia/Karachi")

FULFILLMENT_LABELS = {
    "Draft": "Draft",
    "Issued": "Pending",
    "Partially Dispensed": "Partially Dispensed",
    "Completed": "Dispensed",
    "Cancelled": "Cancelled",
}


def format_medicine_display_name(medicine: Medicine | None) -> str | None:
    if medicine is None:
        return None
    if medicine.brand_name:
        return f"{medicine.generic_name} ({medicine.brand_name})"
    return medicine.generic_name


def compute_usable_stock_map(
    db: Session,
    medicine_ids: set[int],
) -> dict[int, Decimal]:
    if not medicine_ids:
        return {}
    rows = db.execute(
        select(
            StockBatch.medicine_id,
            func.coalesce(func.sum(StockBatch.available_quantity), 0),
        )
        .where(
            StockBatch.medicine_id.in_(medicine_ids),
            StockBatch.expiry_date > date.today(),
            StockBatch.available_quantity > 0,
        )
        .group_by(StockBatch.medicine_id)
    ).all()
    return {med_id: Decimal(str(total)) for med_id, total in rows}


def serialize_prescription_item(
    item: PrescriptionItem,
    medicine: Medicine | None,
    *,
    available_quantity: Decimal | None = None,
) -> PrescriptionItemRead:
    remaining = Decimal(str(item.quantity)) - Decimal(str(item.dispensed_quantity))
    if remaining < 0:
        remaining = Decimal("0.000")
    return PrescriptionItemRead(
        id=item.id,
        prescription_id=item.prescription_id,
        medicine_id=item.medicine_id,
        medicine_code=medicine.medicine_code if medicine else None,
        medicine_name=format_medicine_display_name(medicine),
        generic_name=medicine.generic_name if medicine else None,
        brand_name=medicine.brand_name if medicine else None,
        strength=medicine.strength if medicine else None,
        dosage_form=medicine.dosage_form if medicine else None,
        unit_of_measure=item.unit_of_measure,
        dosage=item.dosage,
        route=item.route,
        frequency=item.frequency,
        duration_days=item.duration_days,
        quantity=item.quantity,
        dispensed_quantity=item.dispensed_quantity,
        remaining_quantity=remaining,
        available_quantity=available_quantity,
        instructions=item.instructions,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def serialize_prescriptions(
    db: Session,
    prescriptions: list[Prescription],
    *,
    include_stock: bool = False,
) -> list[PrescriptionRead]:
    if not prescriptions:
        return []

    consultation_ids = {p.consultation_id for p in prescriptions}
    consult_rows = db.execute(
        select(Consultation, Visit, Patient, User.full_name)
        .join(Visit, Visit.id == Consultation.visit_id)
        .join(Patient, Patient.id == Visit.patient_id)
        .join(User, User.id == Consultation.doctor_id)
        .where(Consultation.id.in_(consultation_ids))
    ).all()
    context_by_consult = {
        c.id: (c, v, pt, doc_name) for c, v, pt, doc_name in consult_rows
    }

    med_ids = {
        item.medicine_id
        for rx in prescriptions
        for item in (rx.items or [])
    }
    med_by_id = (
        {
            m.id: m
            for m in db.scalars(
                select(Medicine).where(Medicine.id.in_(med_ids))
            ).all()
        }
        if med_ids
        else {}
    )
    stock_by_med = compute_usable_stock_map(db, med_ids) if include_stock else {}

    serialized: list[PrescriptionRead] = []
    for rx in prescriptions:
        ctx = context_by_consult.get(rx.consultation_id)
        consult = ctx[0] if ctx else None
        visit = ctx[1] if ctx else None
        patient = ctx[2] if ctx else None
        doc_name = ctx[3] if ctx else None

        ordered_items = sorted(rx.items or [], key=lambda i: i.id)
        serialized.append(
            PrescriptionRead(
                id=rx.id,
                prescription_number=rx.prescription_number,
                consultation_id=rx.consultation_id,
                issued_by_user_id=rx.issued_by_user_id,
                status=rx.status,
                fulfillment_status=FULFILLMENT_LABELS.get(rx.status, rx.status),
                visit_id=visit.visit_id if visit else None,
                visit_status=visit.status if visit else None,
                visit_priority=visit.priority if visit else None,
                patient_business_id=patient.patient_id if patient else None,
                patient_name=patient.patient_name if patient else None,
                doctor_id=consult.doctor_id if consult else None,
                doctor_name=doc_name,
                notes=rx.notes,
                issued_at=rx.issued_at,
                cancelled_at=rx.cancelled_at,
                cancellation_reason=rx.cancellation_reason,
                created_at=rx.created_at,
                updated_at=rx.updated_at,
                items=[
                    serialize_prescription_item(
                        item,
                        med_by_id.get(item.medicine_id),
                        available_quantity=(
                            stock_by_med.get(item.medicine_id, Decimal("0.000"))
                            if include_stock
                            else None
                        ),
                    )
                    for item in ordered_items
                ],
            )
        )
    return serialized


def serialize_prescription(
    db: Session,
    prescription: Prescription,
    *,
    include_stock: bool = False,
) -> PrescriptionRead:
    return serialize_prescriptions(
        db,
        [prescription],
        include_stock=include_stock,
    )[0]


def list_formulary_medicines(
    db: Session,
    *,
    search: str | None = None,
    limit: int = 100,
) -> list[FormularyMedicineRead]:
    medicines = repository.list_active_formulary_medicines(
        db,
        search=search,
        limit=limit,
    )
    return [FormularyMedicineRead.model_validate(m) for m in medicines]


def _get_doctor_prescription(
    db: Session,
    prescription_id: int,
    doctor_user_id: int,
    *,
    for_update: bool = False,
) -> Prescription:
    """Retrieve a prescription and verify its doctor's ownership."""
    prescription = repository.get_prescription_by_id(
        db,
        prescription_id,
        for_update=for_update,
    )

    if prescription is None:
        raise HTTPException(
            status_code=404,
            detail="Prescription not found.",
        )

    consultation = repository.get_consultation_by_id(
        db,
        prescription.consultation_id,
    )

    if consultation is None or consultation.doctor_id != doctor_user_id:
        raise HTTPException(
            status_code=404,
            detail="Prescription not found.",
        )

    return prescription


def get_visit_prescription_for_doctor(
    db: Session,
    visit_business_id: str,
    doctor_user_id: int,
) -> PrescriptionRead:
    """Return the prescription associated with an assigned visit's consultation."""
    visit = db.scalar(
        select(Visit).where(Visit.visit_id == visit_business_id.strip().upper())
    )
    if visit is None or visit.doctor_id != doctor_user_id:
        raise HTTPException(status_code=404, detail="Visit not found.")

    consultation = db.scalar(
        select(Consultation).where(Consultation.visit_id == visit.id)
    )
    if consultation is None:
        raise HTTPException(status_code=404, detail="Prescription not found.")

    prescription = repository.get_prescription_by_consultation_id(
        db,
        consultation.id,
    )
    if prescription is None:
        raise HTTPException(status_code=404, detail="Prescription not found.")

    return serialize_prescription(db, prescription)


def create_prescription_draft(
    db: Session,
    data: PrescriptionCreate,
    doctor_user_id: int,
) -> PrescriptionRead:
    """Create one Draft Prescription for a completed assigned Consultation."""
    try:
        consultation = repository.get_consultation_by_id(
            db,
            data.consultation_id,
            for_update=True,
        )

        if consultation is None or consultation.doctor_id != doctor_user_id:
            raise HTTPException(
                status_code=404,
                detail="Consultation not found.",
            )

        if consultation.status != "Completed":
            raise HTTPException(
                status_code=409,
                detail="A prescription can only be created for a completed Consultation.",
            )

        existing = repository.get_prescription_by_consultation_id(
            db,
            consultation.id,
        )

        if existing is not None:
            raise HTTPException(
                status_code=409,
                detail="A prescription already exists for this Consultation.",
            )

        prescription = repository.create_prescription(
            db,
            consultation_id=consultation.id,
            notes=data.notes,
        )

        result = serialize_prescription(db, prescription)

        actor = db.get(User, doctor_user_id)
        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        audit.record(
            db,
            action=audit.PHARMACY_PRESCRIPTION_CREATED,
            actor=actor,
            entity_type="prescription",
            entity_id=str(prescription.id),
            details={
                "consultation_id": prescription.consultation_id,
                "status": prescription.status,
            },
        )
        db.commit()
        return result

    except IntegrityError as exc:
        db.rollback()

        constraint_name = getattr(
            getattr(exc.orig, "diag", None),
            "constraint_name",
            None,
        )

        if constraint_name == "uq_prescriptions_consultation_id":
            raise HTTPException(
                status_code=409,
                detail="A prescription already exists for this Consultation.",
            ) from exc

        raise

    except Exception:
        db.rollback()
        raise


def get_prescription(
    db: Session,
    prescription_id: int,
    doctor_user_id: int,
) -> PrescriptionRead:
    """Retrieve a prescription belonging to the requesting Doctor."""
    prescription = _get_doctor_prescription(
        db,
        prescription_id,
        doctor_user_id,
    )

    return serialize_prescription(db, prescription)


def list_doctor_prescriptions(
    db: Session,
    doctor_user_id: int,
    *,
    status: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[PrescriptionRead]:
    """List prescriptions belonging to the requesting Doctor."""
    prescriptions = repository.list_prescriptions(
        db,
        doctor_id=doctor_user_id,
        status=status,
        limit=limit,
        offset=offset,
    )

    return serialize_prescriptions(db, prescriptions)


def update_prescription_draft(
    db: Session,
    prescription_id: int,
    data: PrescriptionNotesUpdate,
    doctor_user_id: int,
) -> PrescriptionRead:
    """Update notes on an existing Draft Prescription."""
    try:
        prescription = _get_doctor_prescription(
            db,
            prescription_id,
            doctor_user_id,
            for_update=True,
        )

        if prescription.status != "Draft":
            raise HTTPException(
                status_code=409,
                detail="Only Draft prescriptions can be edited.",
            )

        changes = data.model_dump(exclude_unset=True)

        if "notes" in changes:
            repository.update_prescription_notes(
                db,
                prescription,
                changes["notes"],
            )

        prescription.updated_at = datetime.now(KARACHI_TIMEZONE)

        db.flush()

        result = serialize_prescription(db, prescription)

        actor = db.get(User, doctor_user_id)
        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        audit.record(
            db,
            action=audit.PHARMACY_PRESCRIPTION_UPDATED,
            actor=actor,
            entity_type="prescription",
            entity_id=str(prescription.id),
            details={
                "updated_fields": sorted(changes.keys()),
                "status": prescription.status,
            },
        )

        db.commit()
        return result

    except Exception:
        db.rollback()
        raise


def add_prescription_item(
    db: Session,
    prescription_id: int,
    data: PrescriptionItemCreate,
    doctor_user_id: int,
) -> PrescriptionItemRead:
    """Add an active medicine to a Draft Prescription."""
    try:
        prescription = _get_doctor_prescription(
            db,
            prescription_id,
            doctor_user_id,
            for_update=True,
        )

        if prescription.status != "Draft":
            raise HTTPException(
                status_code=409,
                detail="Medicine items can only be added to Draft prescriptions.",
            )

        medicine = repository.get_medicine_by_id(
            db,
            data.medicine_id,
        )

        if medicine is None or not medicine.is_active:
            raise HTTPException(
                status_code=404,
                detail="Active medicine not found.",
            )

        item = repository.create_prescription_item(
            db,
            prescription_id=prescription.id,
            medicine=medicine,
            dosage=data.dosage,
            dosage_unit=data.dosage_unit,
            route=data.route,
            frequency=data.frequency,
            duration_days=data.duration_days,
            quantity=data.quantity,
            instructions=data.instructions,
        )

        prescription.updated_at = datetime.now(KARACHI_TIMEZONE)

        result = serialize_prescription_item(item, medicine)

        actor = db.get(User, doctor_user_id)
        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        audit.record(
            db,
            action=audit.PHARMACY_PRESCRIPTION_ITEM_ADDED,
            actor=actor,
            entity_type="prescription",
            entity_id=str(prescription.id),
            details={
                "prescription_item_id": item.id,
                "medicine_id": item.medicine_id,
            },
        )

        db.commit()
        return result

    except Exception:
        db.rollback()
        raise


def remove_prescription_item(
    db: Session,
    prescription_id: int,
    item_id: int,
    doctor_user_id: int,
) -> None:
    """Remove an item from a Draft Prescription."""
    try:
        prescription = _get_doctor_prescription(
            db,
            prescription_id,
            doctor_user_id,
            for_update=True,
        )

        if prescription.status != "Draft":
            raise HTTPException(
                status_code=409,
                detail="Items can only be removed from Draft prescriptions.",
            )

        item = repository.get_prescription_item_by_id(
            db,
            prescription.id,
            item_id,
        )

        if item is None:
            raise HTTPException(
                status_code=404,
                detail="Prescription item not found.",
            )

        repository.delete_prescription_item(db, item)

        actor = db.get(User, doctor_user_id)
        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        audit.record(
            db,
            action=audit.PHARMACY_PRESCRIPTION_ITEM_REMOVED,
            actor=actor,
            entity_type="prescription",
            entity_id=str(prescription.id),
            details={
                "prescription_item_id": item_id,
            },
        )

        prescription.updated_at = datetime.now(KARACHI_TIMEZONE)

        db.commit()

    except Exception:
        db.rollback()
        raise


def issue_prescription(
    db: Session,
    prescription_id: int,
    doctor_user_id: int,
) -> PrescriptionRead:
    """Issue a non-empty Draft Prescription."""
    try:
        prescription = _get_doctor_prescription(
            db,
            prescription_id,
            doctor_user_id,
            for_update=True,
        )

        if prescription.status != "Draft":
            raise HTTPException(
                status_code=409,
                detail="Only Draft prescriptions can be issued.",
            )

        if not prescription.items:
            raise HTTPException(
                status_code=409,
                detail="A prescription must contain at least one medicine item before it can be issued.",
            )

        for item in prescription.items:
            medicine = repository.get_medicine_by_id(
                db,
                item.medicine_id,
            )

            if medicine is None or not medicine.is_active:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Medicine ID {item.medicine_id} is no longer active. "
                        "The prescription cannot be issued."
                    ),
                )

        now = datetime.now(KARACHI_TIMEZONE)

        prescription.status = "Issued"
        prescription.issued_by_user_id = doctor_user_id
        prescription.issued_at = now
        prescription.updated_at = now

        db.flush()

        result = serialize_prescription(db, prescription)

        actor = db.get(User, doctor_user_id)
        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        audit.record(
            db,
            action=audit.PHARMACY_PRESCRIPTION_ISSUED,
            actor=actor,
            entity_type="prescription",
            entity_id=str(prescription.id),
            details={
                "prescription_number": prescription.prescription_number,
                "status": prescription.status,
                "item_count": len(prescription.items),
            },
        )

        db.commit()
        return result

    except Exception:
        db.rollback()
        raise


def cancel_prescription(
    db: Session,
    prescription_id: int,
    data: PrescriptionCancelRequest,
    doctor_user_id: int,
) -> PrescriptionRead:
    """Cancel an un-dispensed Draft or Issued prescription with an audited reason."""
    try:
        prescription = _get_doctor_prescription(
            db,
            prescription_id,
            doctor_user_id,
            for_update=True,
        )

        if prescription.status not in ("Draft", "Issued"):
            raise HTTPException(
                status_code=409,
                detail="Only Draft or un-dispensed Issued prescriptions can be cancelled.",
            )

        if any(Decimal(str(i.dispensed_quantity)) > 0 for i in (prescription.items or [])):
            raise HTTPException(
                status_code=409,
                detail="Prescriptions with dispensed items cannot be cancelled.",
            )

        now = datetime.now(KARACHI_TIMEZONE)
        previous_status = prescription.status
        prescription.status = "Cancelled"
        prescription.cancelled_at = now
        prescription.cancelled_by_user_id = doctor_user_id
        prescription.cancellation_reason = data.reason
        prescription.updated_at = now

        db.flush()

        actor = db.get(User, doctor_user_id)
        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        audit.record(
            db,
            action=audit.PHARMACY_PRESCRIPTION_CANCELLED,
            actor=actor,
            entity_type="prescription",
            entity_id=str(prescription.id),
            details={
                "prescription_number": prescription.prescription_number,
                "from_status": previous_status,
                "to_status": "Cancelled",
            },
        )

        result = serialize_prescription(db, prescription)
        db.commit()
        return result

    except Exception:
        db.rollback()
        raise
