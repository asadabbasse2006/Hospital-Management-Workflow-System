from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.db.laboratory_models import LabOrder, LabOrderItem, LabTest
from app.db.models import (
    Consultation,
    Medicine,
    Prescription,
    User,
)
from app.modules.pharmacy.prescriptions.service import (
    FULFILLMENT_LABELS,
    format_medicine_display_name,
)
from app.modules.visits import repository
from app.modules.visits.schemas import (
    VisitHistoryRead,
    VisitRead,
    VisitSlipDoctorNotes,
    VisitSlipLabItem,
    VisitSlipMedicationItem,
    VisitSlipRead,
)


ROLE_STATUSES = {
    "Lab Assistant": ["Lab Tests"],
    "Pathologist": ["Lab Tests"],
    "Pharmacy Assistant": ["Pharmacy"],
    "Printing Assistant": ["Printing"],
}

SLIP_ALLOWED_ROLES = {
    "Admin",
    "Doctor",
    "Pharmacy Assistant",
    "Printing Assistant",
}


def get_outstanding_visit_work(db: Session, visit_pk: int) -> dict[str, int]:
    """Count unfinalized laboratory items and undispensed issued prescriptions for a visit."""
    pending_lab_items = (
        db.scalar(
            select(func.count(LabOrderItem.id))
            .join(LabOrder, LabOrder.id == LabOrderItem.order_id)
            .where(
                LabOrder.visit_pk == visit_pk,
                LabOrderItem.status.notin_(("Finalized", "Cancelled")),
            )
        )
        or 0
    )

    pending_prescriptions = (
        db.scalar(
            select(func.count(Prescription.id))
            .join(Consultation, Consultation.id == Prescription.consultation_id)
            .where(
                Consultation.visit_id == visit_pk,
                Prescription.status.in_(("Issued", "Partially Dispensed")),
            )
        )
        or 0
    )

    return {
        "pending_lab_items": int(pending_lab_items),
        "pending_prescriptions": int(pending_prescriptions),
    }


def describe_outstanding_work(counts: dict[str, int]) -> str | None:
    parts: list[str] = []
    if counts["pending_lab_items"] > 0:
        parts.append(
            f"{counts['pending_lab_items']} laboratory investigation(s) awaiting completion"
        )
    if counts["pending_prescriptions"] > 0:
        parts.append(
            f"{counts['pending_prescriptions']} medication prescription(s) awaiting full dispensing"
        )
    if not parts:
        return None
    return "; ".join(parts)


def ensure_no_outstanding_visit_work(db: Session, visit_pk: int) -> None:
    """Prevent marking a visit Completed while required lab or pharmacy work remains outstanding."""
    counts = get_outstanding_visit_work(db, visit_pk)
    summary = describe_outstanding_work(counts)
    if summary:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot mark visit Completed while required work remains outstanding: {summary}.",
        )


def _allowed_visit_statuses(role_name: str) -> list[str] | None:
    if role_name in {"Admin", "Receptionist", "Doctor"}:
        return None

    statuses = ROLE_STATUSES.get(role_name)

    if not statuses:
        raise HTTPException(
            status_code=403,
            detail="You do not have permission to view Visits.",
        )

    return statuses


def _check_visit_access(
    visit,
    *,
    role_name: str,
    user_id: int,
) -> None:
    if role_name in {"Admin", "Receptionist"}:
        return

    if role_name == "Doctor":
        if visit.doctor_id != user_id:
            raise HTTPException(
                status_code=404,
                detail="Visit not found.",
            )
        return

    allowed_statuses = ROLE_STATUSES.get(role_name, [])

    if visit.status not in allowed_statuses:
        raise HTTPException(
            status_code=404,
            detail="Visit not found.",
        )


def _to_visit_read(row) -> VisitRead:
    visit, patient, doctor_name = row

    return VisitRead(
        id=visit.id,
        visit_id=visit.visit_id,
        patient_id=patient.id,
        patient_business_id=patient.patient_id,
        patient_name=patient.patient_name,
        doctor_id=visit.doctor_id,
        doctor_name=doctor_name,
        status=visit.status,
        priority=visit.priority,
        created_at=visit.created_at,
        updated_at=visit.updated_at,
        closed_at=visit.closed_at,
    )


def list_visits(
    db: Session,
    *,
    role_name: str,
    user_id: int,
    status: str | None = None,
    priority: str | None = None,
    doctor_id: int | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    offset: int = 0,
    limit: int = 50,
) -> list[VisitRead]:

    if (
        start_date is not None
        and end_date is not None
        and start_date > end_date
    ):
        raise HTTPException(
            status_code=422,
            detail="start_date must be earlier than or equal to end_date.",
        )

    allowed_statuses = _allowed_visit_statuses(role_name)

    if status is not None:
        if allowed_statuses is not None and status not in allowed_statuses:
            raise HTTPException(
                status_code=403,
                detail="You cannot view Visits in this workflow stage.",
            )
        statuses = [status]
    else:
        statuses = allowed_statuses

    if role_name == "Doctor":
        if doctor_id is not None and doctor_id != user_id:
            raise HTTPException(
                status_code=403,
                detail="You can only view your own assigned Visits.",
            )
        doctor_id = user_id

    rows = repository.list_visits(
        db,
        statuses=statuses,
        doctor_id=doctor_id,
        priority=priority,
        start_date=start_date,
        end_date=end_date,
        offset=offset,
        limit=limit,
    )

    return [_to_visit_read(row) for row in rows]


def get_visit(
    db: Session,
    visit_business_id: str,
    *,
    role_name: str,
    user_id: int,
) -> VisitRead:

    row = repository.get_visit_by_business_id(
        db,
        visit_business_id,
    )

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Visit not found.",
        )

    visit, _, _ = row

    _check_visit_access(
        visit,
        role_name=role_name,
        user_id=user_id,
    )

    return _to_visit_read(row)


def get_visit_history(
    db: Session,
    visit_business_id: str,
    *,
    role_name: str,
    user_id: int,
) -> list[VisitHistoryRead]:

    row = repository.get_visit_by_business_id(
        db,
        visit_business_id,
    )

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Visit not found.",
        )

    visit, _, _ = row

    _check_visit_access(
        visit,
        role_name=role_name,
        user_id=user_id,
    )

    rows = repository.get_visit_history(db, visit.id)

    return [
        VisitHistoryRead(
            id=history.id,
            from_status=history.from_status,
            to_status=history.to_status,
            reason=history.reason,
            changed_by_user_id=history.changed_by_user_id,
            changed_by_name=changed_by_name,
            changed_at=history.changed_at,
        )
        for history, changed_by_name in rows
    ]


def get_visit_slip(
    db: Session,
    visit_business_id: str,
    *,
    role_name: str,
    user_id: int,
) -> VisitSlipRead:
    """Assemble the complete printable slip strictly for a single visit."""
    if role_name not in SLIP_ALLOWED_ROLES:
        raise HTTPException(
            status_code=403,
            detail="You do not have permission to view clinical visit slips.",
        )

    row = repository.get_visit_by_business_id(
        db,
        visit_business_id,
    )
    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Visit not found.",
        )

    visit, _, doctor_name = row
    _check_visit_access(
        visit,
        role_name=role_name,
        user_id=user_id,
    )

    visit_read = _to_visit_read(row)
    history_rows = repository.get_visit_history(db, visit.id)
    history = [
        VisitHistoryRead(
            id=h.id,
            from_status=h.from_status,
            to_status=h.to_status,
            reason=h.reason,
            changed_by_user_id=h.changed_by_user_id,
            changed_by_name=changed_by_name,
            changed_at=h.changed_at,
        )
        for h, changed_by_name in history_rows
    ]

    # Consultation & prescription strictly bound to visit.id
    consultation = db.scalar(
        select(Consultation).where(Consultation.visit_id == visit.id)
    )

    prescription: Prescription | None = None
    if consultation is not None:
        prescription = db.scalar(
            select(Prescription)
            .options(selectinload(Prescription.items))
            .where(
                Prescription.consultation_id == consultation.id,
                Prescription.status != "Draft",
            )
        )

    doctor_notes: VisitSlipDoctorNotes | None = None
    if consultation is not None:
        rx_notes = (
            prescription.notes
            if prescription and prescription.status != "Cancelled"
            else None
        )
        if any(
            [
                consultation.chief_complaint,
                consultation.diagnosis,
                consultation.treatment_plan,
                consultation.follow_up_notes,
                rx_notes,
            ]
        ):
            doctor_notes = VisitSlipDoctorNotes(
                chief_complaint=consultation.chief_complaint,
                diagnosis=consultation.diagnosis,
                treatment_plan=consultation.treatment_plan,
                follow_up_notes=consultation.follow_up_notes,
                prescription_notes=rx_notes,
                consultation_status=consultation.status,
                completed_at=consultation.completed_at,
            )

    med_items: list[VisitSlipMedicationItem] = []
    if (
        prescription is not None
        and prescription.status != "Cancelled"
        and prescription.items
    ):
        med_ids = {item.medicine_id for item in prescription.items}
        med_by_id = {
            m.id: m
            for m in db.scalars(
                select(Medicine).where(Medicine.id.in_(med_ids))
            ).all()
        }
        issuer = (
            db.get(User, prescription.issued_by_user_id)
            if prescription.issued_by_user_id
            else None
        )
        prescriber_name = issuer.full_name if issuer else doctor_name
        fulfillment_label = FULFILLMENT_LABELS.get(
            prescription.status, prescription.status
        )
        for item in sorted(prescription.items, key=lambda i: i.id):
            med = med_by_id.get(item.medicine_id)
            med_items.append(
                VisitSlipMedicationItem(
                    item_id=item.id,
                    prescription_id=prescription.id,
                    prescription_number=prescription.prescription_number,
                    medication_name=(
                        format_medicine_display_name(med)
                        or f"Medicine #{item.medicine_id}"
                    ),
                    strength=med.strength if med else None,
                    dosage=item.dosage,
                    unit_of_measure=item.unit_of_measure,
                    route=item.route,
                    frequency=item.frequency,
                    duration_days=item.duration_days,
                    quantity=item.quantity,
                    dispensed_quantity=item.dispensed_quantity,
                    instructions=item.instructions,
                    status=prescription.status,
                    fulfillment_status=fulfillment_label,
                    prescribing_doctor=prescriber_name,
                    issued_at=prescription.issued_at,
                )
            )

    # Laboratory investigations strictly bound to visit.id (excluding cancelled lines? Wait: show status on all ordered items or exclude cancelled? Section 7B says "Display all tests explicitly ordered for the selected visit. Columns: Test name, Priority, Instructions, Order date/time, Status." Showing all ordered items for this visit with their real Status is completely transparent!)
    lab_rows = db.execute(
        select(LabOrderItem, LabOrder, LabTest, User.full_name)
        .join(LabOrder, LabOrder.id == LabOrderItem.order_id)
        .join(LabTest, LabTest.id == LabOrderItem.test_id)
        .join(User, User.id == LabOrder.ordered_by_user_id)
        .where(LabOrder.visit_pk == visit.id)
        .order_by(LabOrderItem.ordered_at.asc(), LabOrderItem.id.asc())
    ).all()

    lab_items = [
        VisitSlipLabItem(
            item_id=item.id,
            order_id=order.id,
            order_code=order.order_code,
            test_code=test.code,
            test_name=test.name,
            priority=item.priority or "Routine",
            instructions=item.instructions or order.clinical_notes,
            ordered_at=item.ordered_at,
            status=item.status,
            ordering_doctor=ordering_doc_name,
        )
        for item, order, test, ordering_doc_name in lab_rows
    ]

    counts = get_outstanding_visit_work(db, visit.id)
    summary = describe_outstanding_work(counts)

    return VisitSlipRead(
        visit=visit_read,
        history=history,
        doctor_notes=doctor_notes,
        prescriptions=med_items,
        lab_investigations=lab_items,
        has_outstanding_work=bool(summary),
        outstanding_summary=summary,
    )
