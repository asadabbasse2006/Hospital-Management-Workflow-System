from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.laboratory_models import LabOrder, LabOrderItem
from app.db.models import (
    Consultation,
    Medicine,
    Prescription,
    PrescriptionItem,
    User,
    Visit,
    VisitStatusHistory,
)
from app.modules.audit import service as audit
from app.modules.auth.schemas import UserPublic
from app.modules.consultations.repository import (
    create_consultation,
    get_consultation_by_visit_id,
    get_visit_by_business_id,
)
from app.modules.consultations.schemas import (
    ConsultationCreate,
    ConsultationFinalizeRequest,
    ConsultationFinalizeResponse,
    ConsultationOrdersDraftRequest,
    ConsultationOrdersDraftResponse,
    ConsultationRead,
    ConsultationUpdate,
)
from app.modules.laboratory import views as lab_views
from app.modules.laboratory import workflow as lab_workflow
from app.modules.laboratory.schemas import LabOrderRead
from app.modules.pharmacy.prescriptions import repository as rx_repository
from app.modules.pharmacy.prescriptions.schemas import PrescriptionItemCreate
from app.modules.pharmacy.prescriptions.service import serialize_prescription
from app.modules.visits.service import (
    ensure_no_outstanding_visit_work,
    get_outstanding_visit_work,
)


KARACHI_TIMEZONE = ZoneInfo("Asia/Karachi")
CLINICAL_FIELD_NAMES = (
    "chief_complaint",
    "history_of_present_illness",
    "examination_notes",
    "diagnosis",
    "treatment_plan",
    "follow_up_notes",
)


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


def _load_validated_medicines(
    db: Session,
    medications: list[PrescriptionItemCreate],
) -> dict[int, Medicine]:
    if not medications:
        return {}
    med_ids = {item.medicine_id for item in medications}
    found = {
        m.id: m
        for m in db.scalars(
            select(Medicine).where(
                Medicine.id.in_(med_ids),
                Medicine.is_active.is_(True),
            )
        ).all()
    }
    if len(found) != len(med_ids):
        raise HTTPException(
            status_code=404,
            detail="One or more selected medicines could not be found or are inactive.",
        )
    return found


def _sync_draft_prescription_in_tx(
    db: Session,
    *,
    consultation: Consultation,
    medications: list[PrescriptionItemCreate],
    prescription_notes: str | None,
    actor: User,
    now: datetime,
) -> Prescription | None:
    """Idempotently sync draft medication items onto the consultation's Draft prescription."""
    existing_rx = rx_repository.get_prescription_by_consultation_id(
        db,
        consultation.id,
    )

    if existing_rx is not None and existing_rx.status != "Draft":
        if medications:
            raise HTTPException(
                status_code=409,
                detail="A submitted prescription already exists for this consultation and cannot be overwritten.",
            )
        return existing_rx

    if not medications and not prescription_notes:
        if existing_rx is not None and existing_rx.status == "Draft":
            db.execute(
                delete(PrescriptionItem).where(
                    PrescriptionItem.prescription_id == existing_rx.id
                )
            )
            db.delete(existing_rx)
            db.flush()
        return None

    med_by_id = _load_validated_medicines(db, medications)

    if existing_rx is None:
        existing_rx = rx_repository.create_prescription(
            db,
            consultation_id=consultation.id,
            notes=prescription_notes,
        )
        audit.record(
            db,
            action=audit.PHARMACY_PRESCRIPTION_CREATED,
            actor=actor,
            entity_type="prescription",
            entity_id=str(existing_rx.id),
            details={
                "consultation_id": consultation.id,
                "status": "Draft",
            },
        )
    else:
        existing_rx.notes = prescription_notes
        existing_rx.updated_at = now
        db.execute(
            delete(PrescriptionItem).where(
                PrescriptionItem.prescription_id == existing_rx.id
            )
        )
        db.flush()

    for med_input in medications:
        rx_repository.create_prescription_item(
            db,
            prescription_id=existing_rx.id,
            medicine=med_by_id[med_input.medicine_id],
            dosage=med_input.dosage,
            dosage_unit=med_input.dosage_unit,
            route=med_input.route,
            frequency=med_input.frequency,
            duration_days=med_input.duration_days,
            quantity=med_input.quantity,
            instructions=med_input.instructions,
        )

    db.flush()
    db.expire(existing_rx, ["items"])
    return rx_repository.get_prescription_by_id(db, existing_rx.id)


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


def save_consultation_orders_draft(
    db: Session,
    visit_business_id: str,
    data: ConsultationOrdersDraftRequest,
    current_user: UserPublic,
) -> ConsultationOrdersDraftResponse:
    """Atomically save clinical assessment draft fields and draft medication lines."""
    try:
        visit = _get_assigned_doctor_visit(
            db,
            visit_business_id,
            current_user.id,
            for_update=True,
        )

        if visit.status != "With Doctor":
            raise HTTPException(
                status_code=409,
                detail="The Visit is no longer in the consultation stage.",
            )

        now = datetime.now(KARACHI_TIMEZONE)
        actor = db.get(User, current_user.id)
        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        consultation = get_consultation_by_visit_id(db, visit.id)
        clinical_payload = {
            field: getattr(data, field) for field in CLINICAL_FIELD_NAMES
        }

        if consultation is None:
            consultation = create_consultation(
                db,
                visit_id=visit.id,
                doctor_id=current_user.id,
                clinical_data=clinical_payload,
            )
            audit.record(
                db,
                action=audit.CONSULTATION_CREATED,
                actor=actor,
                entity_type="consultation",
                entity_id=str(consultation.id),
                details={"visit_id": visit.visit_id, "status": "Draft"},
            )
        else:
            if consultation.doctor_id != current_user.id:
                raise HTTPException(status_code=404, detail="Consultation not found.")
            if consultation.status != "Draft":
                raise HTTPException(
                    status_code=409,
                    detail="A completed Consultation cannot be edited.",
                )
            for field, value in clinical_payload.items():
                setattr(consultation, field, value)
            consultation.updated_at = now
            db.flush()
            audit.record(
                db,
                action=audit.CONSULTATION_UPDATED,
                actor=actor,
                entity_type="consultation",
                entity_id=str(consultation.id),
                details={
                    "visit_id": visit.visit_id,
                    "updated_fields": sorted(CLINICAL_FIELD_NAMES),
                },
            )

        rx = _sync_draft_prescription_in_tx(
            db,
            consultation=consultation,
            medications=data.medications,
            prescription_notes=data.prescription_notes,
            actor=actor,
            now=now,
        )

        response = ConsultationOrdersDraftResponse(
            consultation=ConsultationRead.model_validate(consultation),
            prescription=serialize_prescription(db, rx) if rx is not None else None,
        )
        db.commit()
        return response

    except Exception:
        db.rollback()
        raise


def finalize_consultation_with_orders(
    db: Session,
    visit_business_id: str,
    data: ConsultationFinalizeRequest,
    current_user: UserPublic,
    *,
    request=None,
) -> ConsultationFinalizeResponse:
    """Finalize clinical notes, issue optional medications, submit optional lab tests, and route visit."""
    try:
        visit = _get_assigned_doctor_visit(
            db,
            visit_business_id,
            current_user.id,
            for_update=True,
        )

        if visit.status != "With Doctor":
            raise HTTPException(
                status_code=409,
                detail="The Visit is no longer in the consultation stage.",
            )

        now = datetime.now(KARACHI_TIMEZONE)
        actor = db.get(User, current_user.id)
        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        consultation = get_consultation_by_visit_id(db, visit.id)
        clinical_payload = {
            field: getattr(data, field) for field in CLINICAL_FIELD_NAMES
        }

        if consultation is None:
            consultation = create_consultation(
                db,
                visit_id=visit.id,
                doctor_id=current_user.id,
                clinical_data=clinical_payload,
            )
            audit.record(
                db,
                action=audit.CONSULTATION_CREATED,
                actor=actor,
                entity_type="consultation",
                entity_id=str(consultation.id),
                details={"visit_id": visit.visit_id, "status": "Draft"},
            )
        else:
            if consultation.doctor_id != current_user.id:
                raise HTTPException(status_code=404, detail="Consultation not found.")
            if consultation.status != "Draft":
                raise HTTPException(
                    status_code=409,
                    detail="Consultation has already been completed.",
                )
            for field, value in clinical_payload.items():
                setattr(consultation, field, value)
            consultation.updated_at = now
            db.flush()

        # 1. Optional Medication Prescriptions (never creates an empty pharmacy task)
        issued_rx: Prescription | None = None
        if data.medications:
            draft_rx = _sync_draft_prescription_in_tx(
                db,
                consultation=consultation,
                medications=data.medications,
                prescription_notes=data.prescription_notes,
                actor=actor,
                now=now,
            )
            if draft_rx is not None:
                draft_rx.status = "Issued"
                draft_rx.issued_by_user_id = current_user.id
                draft_rx.issued_at = now
                draft_rx.updated_at = now
                db.flush()
                audit.record(
                    db,
                    action=audit.PHARMACY_PRESCRIPTION_ISSUED,
                    actor=actor,
                    entity_type="prescription",
                    entity_id=str(draft_rx.id),
                    details={
                        "prescription_number": draft_rx.prescription_number,
                        "status": "Issued",
                        "item_count": len(draft_rx.items or []),
                    },
                )
                issued_rx = draft_rx
        else:
            # Remove any empty/unsubmitted Draft prescription so zero phantom drafts remain.
            existing_rx = rx_repository.get_prescription_by_consultation_id(
                db,
                consultation.id,
            )
            if existing_rx is not None:
                if existing_rx.status == "Draft":
                    db.execute(
                        delete(PrescriptionItem).where(
                            PrescriptionItem.prescription_id == existing_rx.id
                        )
                    )
                    db.delete(existing_rx)
                    db.flush()
                else:
                    issued_rx = existing_rx

        # 2. Optional Laboratory Investigations (never creates an empty lab task)
        created_lab_order = None
        if data.lab_tests:
            already_active_test_ids = set(
                db.scalars(
                    select(LabOrderItem.test_id)
                    .join(LabOrder, LabOrder.id == LabOrderItem.order_id)
                    .where(
                        LabOrder.visit_pk == visit.id,
                        LabOrderItem.status != "Cancelled",
                    )
                ).all()
            )
            overlapping = [
                item.test_id
                for item in data.lab_tests
                if item.test_id in already_active_test_ids
            ]
            if overlapping:
                raise HTTPException(
                    status_code=409,
                    detail="One or more selected laboratory tests are already ordered for this visit.",
                )

            created_lab_order = lab_workflow.create_order_in_tx(
                db,
                visit=visit,
                user=current_user,
                item_inputs=data.lab_tests,
                clinical_notes=data.lab_clinical_notes,
                request=request,
            )

        # 3. Complete consultation and route visit according to actual outstanding work
        consultation.status = "Completed"
        consultation.completed_at = now
        consultation.updated_at = now
        db.flush()

        counts = get_outstanding_visit_work(db, visit.id)
        if counts["pending_lab_items"] > 0:
            target_status = "Lab Tests"
            transition_reason = "Consultation finalized with laboratory investigations"
        elif counts["pending_prescriptions"] > 0:
            target_status = "Pharmacy"
            transition_reason = "Consultation finalized with medication prescription"
        else:
            target_status = data.next_stage_when_no_orders
            transition_reason = (
                "Consultation finalized for visit slip printing"
                if target_status == "Printing"
                else "Clinical consultation completed"
            )

        old_visit_status = visit.status
        visit.status = target_status
        if target_status == "Completed":
            visit.closed_at = now

        db.add(
            VisitStatusHistory(
                visit_pk=visit.id,
                changed_by_user_id=current_user.id,
                from_status=old_visit_status,
                to_status=target_status,
                reason=transition_reason,
            )
        )
        db.flush()

        audit.record(
            db,
            action=audit.CONSULTATION_COMPLETED,
            actor=actor,
            entity_type="consultation",
            entity_id=str(consultation.id),
            request=request,
            details={
                "visit_id": visit.visit_id,
                "status": "Completed",
                "target_visit_status": target_status,
                "prescribed_items": len(issued_rx.items) if issued_rx else 0,
                "ordered_lab_tests": len(data.lab_tests),
            },
        )
        audit.record(
            db,
            action=audit.VISIT_STATUS_CHANGED,
            actor=actor,
            entity_type="visit",
            entity_id=visit.visit_id,
            request=request,
            details={
                "from_status": old_visit_status,
                "to_status": target_status,
            },
        )

        response = ConsultationFinalizeResponse(
            consultation=ConsultationRead.model_validate(consultation),
            visit_status=target_status,
            prescription=(
                serialize_prescription(db, issued_rx)
                if issued_rx is not None
                else None
            ),
            lab_order=(
                LabOrderRead.model_validate(
                    lab_views.order_view(db, current_user, created_lab_order)
                )
                if created_lab_order is not None
                else None
            ),
        )
        db.commit()
        return response

    except Exception:
        db.rollback()
        raise


def complete_consultation(
    db: Session,
    visit_business_id: str,
    doctor_user_id: int,
) -> ConsultationRead:
    """Complete a Consultation and its Visit atomically (requires no outstanding orders)."""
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

        ensure_no_outstanding_visit_work(db, visit.id)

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
