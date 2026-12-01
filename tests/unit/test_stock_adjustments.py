
from datetime import date, timedelta
from decimal import Decimal

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select

from app.db.models import (
    Medicine,
    MedicineCategory,
    Role,
    StockBatch,
    StockMovement,
    User,
)

from app.modules.audit.models import AuditLog

from app.modules.auth.security import hash_password
from app.modules.pharmacy.stock import service
from app.modules.pharmacy.stock.schemas import StockAdjustmentCreate

@pytest.fixture
def stock_adjustment_setup(db):
    role = Role(name="Pharmacy Assistant")
    db.add(role)
    db.flush()

    user = User(
        full_name="Adjustment Test User",
        username="adjustment.test.user",
        password_hash=hash_password("Stock!Password123"),
        role_id=role.id,
        is_active=True,
    )
    db.add(user)
    db.flush()

    category = MedicineCategory(
        name="Adjustment Test Category",
        is_active=True,
    )
    db.add(category)
    db.flush()

    medicine = Medicine(
        medicine_code="MED-ADJUST-001",
        generic_name="Adjustment Test Medicine",
        category_id=category.id,
        dosage_form="Tablet",
        unit_of_measure="Tablet",
        selling_price=Decimal("20.00"),
        reorder_level=10,
        is_active=True,
    )
    db.add(medicine)
    db.flush()

    batch = StockBatch(
        medicine_id=medicine.id,
        batch_number="ADJUST-BATCH-001",
        expiry_date=date.today() + timedelta(days=365),
        received_quantity=Decimal("20.000"),
        available_quantity=Decimal("10.000"),
        purchase_cost=Decimal("12.50"),
        received_by_user_id=user.id,
    )
    db.add(batch)
    db.flush()

    return {
        "user": user,
        "medicine": medicine,
        "batch": batch,
    }


def make_adjustment(quantity, notes="Stock adjustment test"):
    return StockAdjustmentCreate(
        quantity_change=Decimal(quantity),
        reference_number="ADJ-TEST-001",
        notes=notes,
    )


def test_positive_stock_adjustment(
    db,
    stock_adjustment_setup,
):
    setup = stock_adjustment_setup

    result = service.adjust_stock(
        db=db,
        batch_id=setup["batch"].id,
        data=make_adjustment("5.000"),
        current_user_id=setup["user"].id,
    )

    db.refresh(setup["batch"])

    assert result.available_quantity == Decimal("15.000")
    assert setup["batch"].available_quantity == Decimal("15.000")

    movement = db.scalar(
        select(StockMovement).where(
            StockMovement.stock_batch_id == setup["batch"].id,
        )
    )

    assert movement is not None
    assert movement.movement_type == "Adjustment"
    assert movement.quantity_change == Decimal("5.000")
    assert movement.performed_by_user_id == setup["user"].id
    assert movement.reference_number == "ADJ-TEST-001"
    
    audit_entry = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "pharmacy.stock_adjusted",
            AuditLog.entity_type == "stock_batch",
            AuditLog.entity_id == str(setup["batch"].id),
        )
    )

    assert audit_entry is not None
    assert audit_entry.actor_user_id == setup["user"].id
    assert audit_entry.actor_username == setup["user"].username
    assert audit_entry.actor_role == "Pharmacy Assistant"

    assert audit_entry.details["batch_number"] == setup["batch"].batch_number
    assert audit_entry.details["medicine_id"] == setup["medicine"].id
    assert audit_entry.details["quantity_change"] == "5.000"
    assert audit_entry.details["resulting_quantity"] == "15.000"
    assert audit_entry.details["movement_type"] == "Adjustment"


def test_negative_stock_adjustment(
    db,
    stock_adjustment_setup,
):
    setup = stock_adjustment_setup

    service.adjust_stock(
        db=db,
        batch_id=setup["batch"].id,
        data=make_adjustment("-3.000"),
        current_user_id=setup["user"].id,
    )

    db.refresh(setup["batch"])

    assert setup["batch"].available_quantity == Decimal("7.000")

    movement = db.scalar(
        select(StockMovement).where(
            StockMovement.stock_batch_id == setup["batch"].id,
        )
    )

    assert movement is not None
    assert movement.movement_type == "Adjustment"
    assert movement.quantity_change == Decimal("-3.000")


def test_stock_adjustment_rejects_zero_quantity():
    with pytest.raises(ValidationError):
        make_adjustment("0.000")


def test_stock_adjustment_rejects_insufficient_stock(
    db,
    stock_adjustment_setup,
):
    setup = stock_adjustment_setup

    with pytest.raises(HTTPException) as exc:
        service.adjust_stock(
            db=db,
            batch_id=setup["batch"].id,
            data=make_adjustment("-15.000"),
            current_user_id=setup["user"].id,
        )

    assert exc.value.status_code == 400

    batch = db.scalar(
    select(StockBatch).where(
        StockBatch.id == setup["batch"].id,
        )
    )

    assert batch is not None
    assert batch.available_quantity == Decimal("10.000")

    movements = db.scalars(
        select(StockMovement).where(
            StockMovement.stock_batch_id == setup["batch"].id,
        )
    ).all()

    assert movements == []


def test_stock_adjustment_rejects_positive_adjustment_to_expired_batch(
    db,
    stock_adjustment_setup,
):
    setup = stock_adjustment_setup
    setup["batch"].expiry_date = date.today() - timedelta(days=1)
    db.flush()

    with pytest.raises(HTTPException) as exc:
        service.adjust_stock(
            db=db,
            batch_id=setup["batch"].id,
            data=make_adjustment("2.000"),
            current_user_id=setup["user"].id,
        )

    assert exc.value.status_code == 400

    batch = db.scalar(
    select(StockBatch).where(
        StockBatch.id == setup["batch"].id,
    )
)

    assert batch is not None
    assert batch.available_quantity == Decimal("10.000")


def test_stock_adjustment_allows_removing_expired_stock(
    db,
    stock_adjustment_setup,
):
    setup = stock_adjustment_setup
    setup["batch"].expiry_date = date.today() - timedelta(days=1)
    db.flush()

    service.adjust_stock(
        db=db,
        batch_id=setup["batch"].id,
        data=make_adjustment("-2.000"),
        current_user_id=setup["user"].id,
    )

    db.refresh(setup["batch"])

    assert setup["batch"].available_quantity == Decimal("8.000")


def test_stock_adjustment_rejects_missing_batch(
    db,
    stock_adjustment_setup,
):
    setup = stock_adjustment_setup

    with pytest.raises(HTTPException) as exc:
        service.adjust_stock(
            db=db,
            batch_id=999999,
            data=make_adjustment("2.000"),
            current_user_id=setup["user"].id,
        )

    assert exc.value.status_code == 404
