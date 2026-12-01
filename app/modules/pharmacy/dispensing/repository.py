
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db.models import (
    Dispensing,
    DispensingItem,
    Medicine,
    Prescription,
    PrescriptionItem,
    StockBatch,
    StockMovement,
)



def get_prescription(
    db: Session,
    prescription_id: int,
    *,
    for_update: bool = False,
) -> Prescription | None:
    statement = (
        select(Prescription)
        .where(Prescription.id == prescription_id)
        .options(selectinload(Prescription.items))
    )

    if for_update:
        statement = statement.with_for_update()

    return db.scalar(statement)


def get_prescription_item(
    db: Session,
    prescription_id: int,
    item_id: int,
) -> PrescriptionItem | None:
    statement = select(PrescriptionItem).where(
        PrescriptionItem.id == item_id,
        PrescriptionItem.prescription_id == prescription_id,
    )

    return db.scalar(statement)


def get_medicine_stock_batches(
    db: Session,
    medicine_id: int,
    *,
    for_update: bool = False,
) -> list[StockBatch]:
    statement = (
        select(StockBatch)
        .where(
            StockBatch.medicine_id == medicine_id,
            StockBatch.expiry_date > date.today(),
            StockBatch.available_quantity > 0,
        )
        .order_by(
            StockBatch.expiry_date.asc(),
            StockBatch.id.asc(),
        )
    )

    if for_update:
        statement = statement.with_for_update()

    return list(db.scalars(statement).all())


def create_dispensing(
    db: Session,
    *,
    dispensing_number: str,
    prescription_id: int,
    dispensed_by_user_id: int,
    notes: str | None,
) -> Dispensing:
    dispensing = Dispensing(
        dispensing_number=dispensing_number,
        prescription_id=prescription_id,
        dispensed_by_user_id=dispensed_by_user_id,
        notes=notes,
    )

    db.add(dispensing)
    db.flush()

    return dispensing


def create_dispensing_item(
    db: Session,
    *,
    dispensing_id: int,
    prescription_item_id: int,
    stock_batch_id: int,
    quantity,
    unit_of_measure: str,
) -> DispensingItem:
    item = DispensingItem(
        dispensing_id=dispensing_id,
        prescription_item_id=prescription_item_id,
        stock_batch_id=stock_batch_id,
        quantity=quantity,
        unit_of_measure=unit_of_measure,
    )

    db.add(item)
    db.flush()
    return item


def create_stock_movement(
    db: Session,
    *,
    stock_batch_id: int,
    quantity,
    performed_by_user_id: int,
    reference_number: str,
    notes: str | None,
) -> None:
    from app.db.models import StockMovement

    movement = StockMovement(
        stock_batch_id=stock_batch_id,
        movement_type="Dispense",
        quantity_change=-quantity,
        performed_by_user_id=performed_by_user_id,
        reference_number=reference_number,
        notes=notes,
    )

    db.add(movement)
    db.flush()


def list_dispensings(
    db: Session,
    *,
    prescription_id: int | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[Dispensing]:
    statement = (
        select(Dispensing)
        .options(selectinload(Dispensing.items))
        .order_by(Dispensing.dispensed_at.desc())
        .limit(limit)
        .offset(offset)
    )

    if prescription_id is not None:
        statement = statement.where(
            Dispensing.prescription_id == prescription_id
        )

    return list(db.scalars(statement).all())


def get_dispensing(
    db: Session,
    dispensing_id: int,
) -> Dispensing | None:
    statement = (
        select(Dispensing)
        .where(Dispensing.id == dispensing_id)
        .options(selectinload(Dispensing.items))
    )

    return db.scalar(statement)


def get_medicine(
    db: Session,
    medicine_id: int,
    *,
    for_update: bool = False,
) -> Medicine | None:
    statement = select(Medicine).where(
        Medicine.id == medicine_id
    )

    if for_update:
        statement = statement.with_for_update()

    return db.scalar(statement)



def get_prescription_item_for_update(
    db: Session,
    prescription_id: int,
    item_id: int,
) -> PrescriptionItem | None:
    statement = (
        select(PrescriptionItem)
        .where(
            PrescriptionItem.id == item_id,
            PrescriptionItem.prescription_id == prescription_id,
        )
        .with_for_update()
    )

    return db.scalar(statement)


def get_dispensing_by_number(
    db: Session,
    dispensing_number: str,
) -> Dispensing | None:
    statement = (
        select(Dispensing)
        .where(
            Dispensing.dispensing_number == dispensing_number
        )
        .options(selectinload(Dispensing.items))
    )

    return db.scalar(statement)
