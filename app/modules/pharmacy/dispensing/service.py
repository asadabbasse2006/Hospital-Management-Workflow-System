from fastapi import HTTPException
from sqlalchemy import case, select
from sqlalchemy.orm import Session, selectinload

from app.core.ids import yearly_code
from app.db.models import (
    Consultation,
    Dispensing,
    Medicine,
    Patient,
    Prescription,
    PrescriptionItem,
    StockBatch,
    User,
    Visit,
)
from app.modules.audit import service as audit
from app.modules.pharmacy.dispensing import repository
from app.modules.pharmacy.dispensing.schemas import (
    DispensingCreate,
    DispensingItemRead,
    DispensingRead,
)
from app.modules.pharmacy.prescriptions.schemas import PrescriptionRead
from app.modules.pharmacy.prescriptions.service import (
    format_medicine_display_name,
    serialize_prescriptions,
)

QUEUE_STATUSES = ("Issued", "Partially Dispensed", "Completed", "Cancelled")
QUEUE_STATUS_ALIASES = {
    "Pending": "Issued",
    "Dispensed": "Completed",
}


def _serialize_dispensings(
    db: Session,
    dispensings: list[Dispensing],
) -> list[DispensingRead]:
    if not dispensings:
        return []

    user_ids = {d.dispensed_by_user_id for d in dispensings}
    users_by_id = {
        u.id: u.full_name
        for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()
    }

    rx_ids = {d.prescription_id for d in dispensings}
    rx_rows = db.execute(
        select(Prescription, Visit, Patient)
        .join(Consultation, Consultation.id == Prescription.consultation_id)
        .join(Visit, Visit.id == Consultation.visit_id)
        .join(Patient, Patient.id == Visit.patient_id)
        .where(Prescription.id.in_(rx_ids))
    ).all()
    rx_ctx = {rx.id: (rx, v, pt) for rx, v, pt in rx_rows}

    rx_item_ids = {
        item.prescription_item_id
        for d in dispensings
        for item in (d.items or [])
    }
    med_name_by_rx_item: dict[int, str | None] = {}
    if rx_item_ids:
        item_med_rows = db.execute(
            select(PrescriptionItem.id, Medicine)
            .join(Medicine, Medicine.id == PrescriptionItem.medicine_id)
            .where(PrescriptionItem.id.in_(rx_item_ids))
        ).all()
        med_name_by_rx_item = {
            item_id: format_medicine_display_name(med)
            for item_id, med in item_med_rows
        }

    batch_ids = {
        item.stock_batch_id
        for d in dispensings
        for item in (d.items or [])
    }
    batch_num_by_id = (
        {
            b.id: b.batch_number
            for b in db.scalars(
                select(StockBatch).where(StockBatch.id.in_(batch_ids))
            ).all()
        }
        if batch_ids
        else {}
    )

    out: list[DispensingRead] = []
    for d in dispensings:
        ctx = rx_ctx.get(d.prescription_id)
        rx = ctx[0] if ctx else None
        visit = ctx[1] if ctx else None
        patient = ctx[2] if ctx else None

        out.append(
            DispensingRead(
                id=d.id,
                dispensing_number=d.dispensing_number,
                prescription_id=d.prescription_id,
                prescription_number=rx.prescription_number if rx else None,
                visit_id=visit.visit_id if visit else None,
                patient_name=patient.patient_name if patient else None,
                dispensed_by_user_id=d.dispensed_by_user_id,
                dispensed_by_name=users_by_id.get(d.dispensed_by_user_id),
                notes=d.notes,
                dispensed_at=d.dispensed_at,
                created_at=d.created_at,
                items=[
                    DispensingItemRead(
                        id=item.id,
                        dispensing_id=item.dispensing_id,
                        prescription_item_id=item.prescription_item_id,
                        medicine_name=med_name_by_rx_item.get(item.prescription_item_id),
                        stock_batch_id=item.stock_batch_id,
                        batch_number=batch_num_by_id.get(item.stock_batch_id),
                        quantity=item.quantity,
                        unit_of_measure=item.unit_of_measure,
                        created_at=item.created_at,
                    )
                    for item in (d.items or [])
                ],
            )
        )
    return out


def list_prescription_queue(
    db: Session,
    *,
    status_filter: str | None = None,
    visit_business_id: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[PrescriptionRead]:
    """List submitted prescriptions for Pharmacy fulfillment with live stock."""
    normalized_filter = (
        QUEUE_STATUS_ALIASES.get(status_filter, status_filter)
        if status_filter is not None
        else None
    )
    if (
        normalized_filter is not None
        and normalized_filter != "all"
        and normalized_filter not in QUEUE_STATUSES
    ):
        raise HTTPException(
            status_code=422,
            detail=f"Status filter must be 'all' or one of: {', '.join(QUEUE_STATUSES)}, Pending, Dispensed.",
        )

    if normalized_filter is None:
        statuses = ("Issued", "Partially Dispensed")
    elif normalized_filter == "all":
        statuses = QUEUE_STATUSES
    else:
        statuses = (normalized_filter,)

    statement = (
        select(Prescription)
        .join(Consultation, Consultation.id == Prescription.consultation_id)
        .join(Visit, Visit.id == Consultation.visit_id)
        .options(selectinload(Prescription.items))
        .where(Prescription.status.in_(statuses))
    )

    if visit_business_id and visit_business_id.strip():
        statement = statement.where(
            Visit.visit_id == visit_business_id.strip().upper()
        )

    statement = (
        statement.order_by(
            case(
                (Prescription.status.in_(("Issued", "Partially Dispensed")), 0),
                else_=1,
            ),
            case(
                (Visit.priority == "Emergency", 0),
                else_=1,
            ),
            Prescription.issued_at.asc().nulls_last(),
            Prescription.id.asc(),
        )
        .limit(limit)
        .offset(offset)
    )

    prescriptions = list(db.scalars(statement).all())
    return serialize_prescriptions(db, prescriptions, include_stock=True)


def create_dispensing(
    db: Session,
    payload: DispensingCreate,
    current_user,
) -> DispensingRead:
    try:
        # Lock the prescription to prevent concurrent dispensing
        # against the same prescription.
        prescription = repository.get_prescription(
            db,
            payload.prescription_id,
            for_update=True,
        )

        if prescription is None:
            raise HTTPException(
                status_code=404,
                detail="Prescription not found.",
            )

        if prescription.status not in (
            "Issued",
            "Partially Dispensed",
        ):
            raise HTTPException(
                status_code=409,
                detail="This prescription is not available for dispensing.",
            )

        # Validate all requested prescription items first.
        lines = []

        for requested_item in payload.items:
            prescription_item = repository.get_prescription_item(
                db,
                prescription.id,
                requested_item.prescription_item_id,
            )

            if prescription_item is None:
                raise HTTPException(
                    status_code=404,
                    detail="Prescription item not found.",
                )

            remaining_quantity = (
                prescription_item.quantity
                - prescription_item.dispensed_quantity
            )

            if requested_item.quantity > remaining_quantity:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Requested quantity exceeds the remaining "
                        f"quantity for prescription item "
                        f"{prescription_item.id}."
                    ),
                )

            medicine = db.get(
                Medicine,
                prescription_item.medicine_id,
            )

            if medicine is None or not medicine.is_active:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Medicine for prescription item "
                        f"{prescription_item.id} is unavailable."
                    ),
                )

            lines.append({
                "prescription_item": prescription_item,
                "quantity": requested_item.quantity,
                "medicine_id": medicine.id,
            })

        # Sort medicine IDs so batch locks are acquired
        # in a consistent order.
        lines.sort(
            key=lambda line: (
                line["medicine_id"],
                line["prescription_item"].id,
            )
        )

        # Plan all allocations before changing stock.
        allocations = []
        batches_by_medicine = {}
        planned_batch_remaining = {}

        for line in lines:
            medicine_id = line["medicine_id"]
            remaining_to_allocate = line["quantity"]

            if medicine_id not in batches_by_medicine:
                batches = repository.get_medicine_stock_batches(
                    db,
                    medicine_id,
                    for_update=True,
                )

                batches_by_medicine[medicine_id] = batches

                for batch in batches:
                    planned_batch_remaining[batch.id] = (
                        batch.available_quantity
                    )

            batches = batches_by_medicine[medicine_id]

            # Allocate using FEFO order.
            for batch in batches:
                if remaining_to_allocate <= 0:
                    break

                available = planned_batch_remaining[batch.id]

                if available <= 0:
                    continue

                quantity_to_take = min(
                    available,
                    remaining_to_allocate,
                )

                allocations.append({
                    "prescription_item": line["prescription_item"],
                    "batch": batch,
                    "quantity": quantity_to_take,
                })

                planned_batch_remaining[batch.id] -= quantity_to_take
                remaining_to_allocate -= quantity_to_take

            if remaining_to_allocate > 0:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Insufficient usable stock for medicine "
                        f"{medicine_id}."
                    ),
                )

        # All validation and stock allocation succeeded.
        dispensing_number = yearly_code(
            db,
            prefix="DSP",
            sequence="dispensing",
        )

        dispensing = repository.create_dispensing(
            db,
            dispensing_number=dispensing_number,
            prescription_id=prescription.id,
            dispensed_by_user_id=current_user.id,
            notes=payload.notes,
        )

        for allocation in allocations:
            prescription_item = allocation["prescription_item"]
            batch = allocation["batch"]
            quantity = allocation["quantity"]

            batch.available_quantity -= quantity
            prescription_item.dispensed_quantity += quantity

            repository.create_dispensing_item(
                db,
                dispensing_id=dispensing.id,
                prescription_item_id=prescription_item.id,
                stock_batch_id=batch.id,
                quantity=quantity,
                unit_of_measure=prescription_item.unit_of_measure,
            )

            repository.create_stock_movement(
                db,
                stock_batch_id=batch.id,
                quantity=quantity,
                performed_by_user_id=current_user.id,
                reference_number=dispensing_number,
                notes=f"Dispensed against {prescription.prescription_number}",
            )

        # Never mark fully completed unless every item's required quantity is dispensed.
        all_items_completed = all(
            item.dispensed_quantity >= item.quantity
            for item in prescription.items
        )

        prescription.status = (
            "Completed"
            if all_items_completed
            else "Partially Dispensed"
        )

        db.flush()

        actor = db.get(User, current_user.id)
        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        audit.record(
            db,
            action=audit.PHARMACY_DISPENSING_CREATED,
            actor=actor,
            entity_type="dispensing",
            entity_id=str(dispensing.id),
            details={
                "dispensing_number": dispensing.dispensing_number,
                "prescription_id": prescription.id,
                "prescription_number": prescription.prescription_number,
                "status": prescription.status,
                "item_count": len(payload.items),
            },
        )

        dispensing_id = dispensing.id
        db.commit()

        saved_dispensing = repository.get_dispensing(
            db,
            dispensing_id,
        )
        return _serialize_dispensings(db, [saved_dispensing])[0]

    except Exception:
        db.rollback()
        raise


def list_dispensings(
    db: Session,
    *,
    prescription_id: int | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[DispensingRead]:
    dispensings = repository.list_dispensings(
        db,
        prescription_id=prescription_id,
        limit=limit,
        offset=offset,
    )
    return _serialize_dispensings(db, dispensings)


def get_dispensing(
    db: Session,
    dispensing_id: int,
) -> DispensingRead:
    dispensing = repository.get_dispensing(
        db,
        dispensing_id,
    )

    if dispensing is None:
        raise HTTPException(
            status_code=404,
            detail="Dispensing record not found.",
        )

    return _serialize_dispensings(db, [dispensing])[0]
