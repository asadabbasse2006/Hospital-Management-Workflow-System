
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import (
    Consultation,
    Visit,
    VisitStatusHistory,
    User,
)

from app.modules.audit import service as audit

from app.modules.consultations.repository import (
    create_consultation,
    get_consultation_by_visit_id,
    get_visit_by_business_id,
)
from app.modules.consultations.schemas import (
    ConsultationCreate,
    ConsultationRead,
    ConsultationUpdate,
)


KARACHI_TIMEZONE = ZoneInfo("Asia/Karachi")


def _get_assigned_doctor_visit(
    db: Session,
    visit_business_id: str,
    doctor_user_id: int,
    *,
    for_update: bool = False,
) -> Visit:
    """Retrieve a Visit and ensure it belongs to the requesting Doctor."""
    visit = get_visit_by_business_id(
        db,
        visit_business_id,
        for_update=for_update,
    )

    if visit is None or visit.doctor_id != doctor_user_id:
        raise HTTPException(
            status_code=404,
            detail="Visit not found.",
        )

    return visit


def create_consultation_draft(
    db: Session,
    visit_business_id: str,
    data: ConsultationCreate,
    doctor_user_id: int,
) -> ConsultationRead:
    """Create the single Draft Consultation for an assigned Visit."""
    try:
        visit = _get_assigned_doctor_visit(
            db,
            visit_business_id,
            doctor_user_id,
            for_update=True,
        )

        if visit.status != "With Doctor":
            raise HTTPException(
                status_code=409,
                detail="A Consultation can only be created when the Visit is With Doctor.",
            )

        existing = get_consultation_by_visit_id(db, visit.id)

        if existing is not None:
            raise HTTPException(
                status_code=409,
                detail="A Consultation already exists for this Visit.",
            )

        consultation = create_consultation(
            db,
            visit_id=visit.id,
            doctor_id=doctor_user_id,
            clinical_data=data.model_dump(),
        )

        result = ConsultationRead.model_validate(consultation)
        actor = db.get(User, doctor_user_id)

        audit.record(
            db,
            action=audit.CONSULTATION_CREATED,
            actor=actor,
            entity_type="consultation",
            entity_id=str(consultation.id),
            details={
                "visit_id": visit.visit_id,
                "status": consultation.status,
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

        if constraint_name == "uq_consultations_visit_id":
            raise HTTPException(

                status_code=409,

                detail="A Consultation already exists for this Visit.",

            ) from exc

        raise


def get_visit_consultation(
    db: Session,
    visit_business_id: str,
    doctor_user_id: int,
) -> ConsultationRead:
    """Retrieve the Consultation for an assigned Visit."""
    visit = _get_assigned_doctor_visit(
        db,
        visit_business_id,
        doctor_user_id,
    )

    consultation = get_consultation_by_visit_id(db, visit.id)

    if consultation is None:
        raise HTTPException(
            status_code=404,
            detail="Consultation not found.",
        )

    return ConsultationRead.model_validate(consultation)


def update_consultation_draft(
    db: Session,
    visit_business_id: str,
    data: ConsultationUpdate,
    doctor_user_id: int,
) -> ConsultationRead:
    """Update an existing Draft Consultation."""
    try:
        visit = _get_assigned_doctor_visit(
            db,
            visit_business_id,
            doctor_user_id,
            for_update=True,
        )

        consultation = get_consultation_by_visit_id(db, visit.id)

        if consultation is None:
            raise HTTPException(
                status_code=404,
                detail="Consultation not found.",
            )

        if consultation.doctor_id != doctor_user_id:
            raise HTTPException(
                status_code=404,
                detail="Consultation not found.",
            )

        if consultation.status != "Draft":
            raise HTTPException(
                status_code=409,
                detail="A completed Consultation cannot be edited.",
            )

        if visit.status != "With Doctor":
            raise HTTPException(
                status_code=409,
                detail="The Visit is no longer in the consultation stage.",
            )

        changes = data.model_dump(exclude_unset=True)

        for field, value in changes.items():
            setattr(consultation, field, value)

        consultation.updated_at = datetime.now(KARACHI_TIMEZONE)
        
        db.flush()

        actor = db.get(User, doctor_user_id)

        audit.record(
            db,
            action=audit.CONSULTATION_UPDATED,
            actor=actor,
            entity_type="consultation",
            entity_id=str(consultation.id),
            details={
                "visit_id": visit.visit_id,
                "updated_fields": sorted(changes.keys()),
            },
        )

        result = ConsultationRead.model_validate(consultation)
        db.commit()
        return result

    except Exception:
        db.rollback()
        raise


def complete_consultation(
    db: Session,
    visit_business_id: str,
    doctor_user_id: int,
) -> ConsultationRead:
    """Complete a Consultation and its Visit atomically."""
    try:
        visit = _get_assigned_doctor_visit(
            db,
            visit_business_id,
            doctor_user_id,
            for_update=True,
        )

        consultation = get_consultation_by_visit_id(db, visit.id)

        if consultation is None:
            raise HTTPException(
                status_code=404,
                detail="Consultation not found.",
            )

        if consultation.doctor_id != doctor_user_id:
            raise HTTPException(
                status_code=404,
                detail="Consultation not found.",
            )

        if consultation.status != "Draft":
            raise HTTPException(
                status_code=409,
                detail="Consultation has already been completed.",
            )

        if visit.status != "With Doctor":
            raise HTTPException(
                status_code=409,
                detail="The Visit is no longer in the consultation stage.",
            )

        now = datetime.now(KARACHI_TIMEZONE)

        consultation.status = "Completed"
        consultation.completed_at = now
        consultation.updated_at = now

        old_visit_status = visit.status
        visit.status = "Completed"
        visit.closed_at = now

        db.add(
            VisitStatusHistory(
                visit_pk=visit.id,
                changed_by_user_id=doctor_user_id,
                from_status=old_visit_status,
                to_status="Completed",
                reason="Clinical consultation completed",
            )
        )

        db.flush()

        actor = db.get(User, doctor_user_id)

        audit.record(
            db,
            action=audit.CONSULTATION_COMPLETED,
            actor=actor,
            entity_type="consultation",
            entity_id=str(consultation.id),
            details={
                "visit_id": visit.visit_id,
                "status": "Completed",
            },
        )

        audit.record(
            db,
            action=audit.VISIT_STATUS_CHANGED,
            actor=actor,
            entity_type="visit",
            entity_id=visit.visit_id,
            details={
                "from_status": old_visit_status,
                "to_status": "Completed",
            },
        )

        result = ConsultationRead.model_validate(consultation)
        db.commit()
        return result

    except Exception:
        db.rollback()
        raise
