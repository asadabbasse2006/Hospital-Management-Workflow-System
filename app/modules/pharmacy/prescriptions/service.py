
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import Prescription, User
from app.modules.audit import service as audit

from app.modules.pharmacy.prescriptions import repository
from app.modules.pharmacy.prescriptions.schemas import (
    PrescriptionCreate,
    PrescriptionItemCreate,
    PrescriptionItemRead,
    PrescriptionNotesUpdate,
    PrescriptionRead,
)


KARACHI_TIMEZONE = ZoneInfo("Asia/Karachi")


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

        result = PrescriptionRead.model_validate(prescription)
        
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

    return PrescriptionRead.model_validate(prescription)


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

    return [
        PrescriptionRead.model_validate(prescription)
        for prescription in prescriptions
    ]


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

        result = PrescriptionRead.model_validate(prescription)
        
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
            route=data.route,
            frequency=data.frequency,
            duration_days=data.duration_days,
            quantity=data.quantity,
            instructions=data.instructions,
        )

        prescription.updated_at = datetime.now(KARACHI_TIMEZONE)

        result = PrescriptionItemRead.model_validate(item)
        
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

        result = PrescriptionRead.model_validate(prescription)
        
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
