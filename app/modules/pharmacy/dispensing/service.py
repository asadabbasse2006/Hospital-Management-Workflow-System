from app.core.ids import yearly_code
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.db.models import Medicine, User
from app.modules.audit import service as audit

from app.modules.pharmacy.dispensing import repository
from app.modules.pharmacy.dispensing.schemas import (
    DispensingCreate,
    DispensingRead,
)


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

        # Cache locked batches by medicine.
        batches_by_medicine = {}

        # Track quantities already allocated from each batch.
        planned_batch_remaining = {}

        for line in lines:
            medicine_id = line["medicine_id"]
            remaining_to_allocate = line["quantity"]

            # Fetch and lock batches only once per medicine.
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

            # Deduct stock.
            batch.available_quantity -= quantity

            # Update prescription item quantity.
            prescription_item.dispensed_quantity += quantity

            # Record dispensing detail.
            repository.create_dispensing_item(
                db,
                dispensing_id=dispensing.id,
                prescription_item_id=prescription_item.id,
                stock_batch_id=batch.id,
                quantity=quantity,
                unit_of_measure=prescription_item.unit_of_measure,
            )

            # Record auditable stock movement.
            repository.create_stock_movement(
                db,
                stock_batch_id=batch.id,
                quantity=quantity,
                performed_by_user_id=current_user.id,
                reference_number=dispensing_number,
                notes=f"Dispensed against {prescription.prescription_number}",
            )

        # Determine the new prescription status.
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

        # Reload the saved dispensing with its items.
        saved_dispensing = repository.get_dispensing(
            db,
            dispensing_id,
        )

        return DispensingRead.model_validate(saved_dispensing)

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

    return [
        DispensingRead.model_validate(dispensing)
        for dispensing in dispensings
    ]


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

    return DispensingRead.model_validate(dispensing)

