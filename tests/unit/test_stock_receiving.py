
from datetime import date, timedelta
from decimal import Decimal

from pydantic import ValidationError

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.modules.audit.models import AuditLog

from app.db.models import (
    Medicine,
    MedicineCategory,
    PurchaseOrder,
    PurchaseOrderItem,
    Role,
    StockBatch,
    StockMovement,
    Supplier,
    User,
)
from app.modules.auth.security import hash_password
from app.modules.pharmacy.stock import service
from app.modules.pharmacy.stock.schemas import StockReceiptCreate


@pytest.fixture
def stock_receiving_setup(db):
    role = Role(name="Pharmacy Assistant")
    db.add(role)
    db.flush()

    user = User(
        full_name="Stock Test User",
        username="stock.test.user",
        password_hash=hash_password("Stock!Password123"),
        role_id=role.id,
        is_active=True,
    )
    db.add(user)
    db.flush()

    category = MedicineCategory(
        name="Stock Test Category",
        is_active=True,
    )
    db.add(category)
    db.flush()

    medicine = Medicine(
        medicine_code="MED-STOCK-001",
        generic_name="Stock Test Medicine",
        category_id=category.id,
        dosage_form="Tablet",
        unit_of_measure="Tablet",
        selling_price=Decimal("20.00"),
        reorder_level=10,
        is_active=True,
    )
    db.add(medicine)
    db.flush()

    supplier = Supplier(
        name="Stock Test Supplier",
        is_active=True,
    )
    db.add(supplier)
    db.flush()

    purchase_order = PurchaseOrder(
        order_number="PO-STOCK-TEST-001",
        supplier_id=supplier.id,
        created_by_user_id=user.id,
        status="Ordered",
    )
    db.add(purchase_order)
    db.flush()

    item = PurchaseOrderItem(
        purchase_order_id=purchase_order.id,
        medicine_id=medicine.id,
        quantity_ordered=Decimal("10.000"),
        quantity_received=Decimal("0.000"),
        unit_cost=Decimal("12.50"),
    )
    db.add(item)
    db.flush()

    return {
        "user": user,
        "medicine": medicine,
        "supplier": supplier,
        "purchase_order": purchase_order,
        "item": item,
    }


def make_receipt(
    batch_number="BATCH-STOCK-001",
    quantity="4.000",
    purchase_cost=None,
):
    return StockReceiptCreate(
        batch_number=batch_number,
        expiry_date=date.today() + timedelta(days=365),
        received_quantity=Decimal(quantity),
        purchase_cost=(
            Decimal(purchase_cost)
            if purchase_cost is not None
            else None
        ),
        notes="Stock receiving test",
    )


def test_receive_stock_creates_batch_and_movement(
    db,
    stock_receiving_setup,
):
    setup = stock_receiving_setup

    result = service.receive_purchase_order_item(
        db=db,
        purchase_order_id=setup["purchase_order"].id,
        item_id=setup["item"].id,
        data=make_receipt(),
        current_user_id=setup["user"].id,
    )

    batch = db.scalar(
        select(StockBatch).where(
            StockBatch.medicine_id == setup["medicine"].id,
            StockBatch.batch_number == "BATCH-STOCK-001",
        )
    )

    movement = db.scalar(
        select(StockMovement).where(
            StockMovement.stock_batch_id == batch.id,
        )
    )

    assert batch is not None
    assert batch.received_quantity == Decimal("4.000")
    assert batch.available_quantity == Decimal("4.000")
    assert batch.purchase_cost == Decimal("12.50")

    assert movement is not None
    assert movement.movement_type == "Receipt"
    assert movement.quantity_change == Decimal("4.000")
    assert movement.performed_by_user_id == setup["user"].id

    assert result.status == "Partially Received"
    assert result.items[0].quantity_received == Decimal("4.000")
    
    audit_entry = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "pharmacy.stock_received",
            AuditLog.entity_type == "stock_batch",
            AuditLog.entity_id == str(batch.id),
        )
    )

    assert audit_entry is not None
    assert audit_entry.actor_user_id == setup["user"].id
    assert audit_entry.actor_username == setup["user"].username
    assert audit_entry.actor_role == "Pharmacy Assistant"

    assert audit_entry.details["batch_number"] == batch.batch_number
    assert audit_entry.details["medicine_id"] == setup["medicine"].id
    assert audit_entry.details["purchase_order_id"] == setup["purchase_order"].id
    assert audit_entry.details["order_number"] == setup["purchase_order"].order_number
    assert audit_entry.details["received_quantity"] == "4.000"
    assert audit_entry.details["purchase_order_status"] == "Partially Received"


def test_receive_stock_rejects_over_receiving(
    db,
    stock_receiving_setup,
):
    setup = stock_receiving_setup

    with pytest.raises(HTTPException) as exc:
        service.receive_purchase_order_item(
            db=db,
            purchase_order_id=setup["purchase_order"].id,
            item_id=setup["item"].id,
            data=make_receipt(quantity="11.000"),
            current_user_id=setup["user"].id,
        )

    assert exc.value.status_code == 400

    assert setup["item"].quantity_received == Decimal("0.000")

    batches = db.scalars(select(StockBatch)).all()
    movements = db.scalars(select(StockMovement)).all()

    assert batches == []
    assert movements == []


def test_receive_stock_rejects_duplicate_batch_number(
    db,
    stock_receiving_setup,
):
    setup = stock_receiving_setup

    existing_batch = StockBatch(
        medicine_id=setup["medicine"].id,
        batch_number="BATCH-STOCK-001",
        expiry_date=date.today() + timedelta(days=365),
        received_quantity=Decimal("5.000"),
        available_quantity=Decimal("5.000"),
        purchase_cost=Decimal("12.50"),
        received_by_user_id=setup["user"].id,
    )
    db.add(existing_batch)
    db.flush()

    with pytest.raises(HTTPException) as exc:
        service.receive_purchase_order_item(
            db=db,
            purchase_order_id=setup["purchase_order"].id,
            item_id=setup["item"].id,
            data=make_receipt(),
            current_user_id=setup["user"].id,
        )

    assert exc.value.status_code == 409
    assert setup["item"].quantity_received == Decimal("0.000")


def test_partial_receipt_then_full_receipt(
    db,
    stock_receiving_setup,
):
    setup = stock_receiving_setup

    first_result = service.receive_purchase_order_item(
        db=db,
        purchase_order_id=setup["purchase_order"].id,
        item_id=setup["item"].id,
        data=make_receipt(
            batch_number="BATCH-STOCK-002",
            quantity="4.000",
        ),
        current_user_id=setup["user"].id,
    )

    assert first_result.status == "Partially Received"

    second_result = service.receive_purchase_order_item(
        db=db,
        purchase_order_id=setup["purchase_order"].id,
        item_id=setup["item"].id,
        data=make_receipt(
            batch_number="BATCH-STOCK-003",
            quantity="6.000",
        ),
        current_user_id=setup["user"].id,
    )

    assert second_result.status == "Received"
    assert second_result.items[0].quantity_received == Decimal("10.000")

    batches = db.scalars(
        select(StockBatch).where(
            StockBatch.medicine_id == setup["medicine"].id,
        )
    ).all()

    movements = db.scalars(
        select(StockMovement).where(
            StockMovement.stock_batch_id.in_(
                [batch.id for batch in batches]
            )
        )
    ).all()

    assert len(batches) == 2
    assert len(movements) == 2



@pytest.mark.parametrize(
    "order_status",
    ["Draft", "Received", "Cancelled"],
)
def test_receive_stock_rejects_invalid_order_status(
    db,
    stock_receiving_setup,
    order_status,
):
    setup = stock_receiving_setup
    setup["purchase_order"].status = order_status
    db.commit()

    with pytest.raises(HTTPException) as exc_info:
        service.receive_purchase_order_item(
            db=db,
            purchase_order_id=setup["purchase_order"].id,
            item_id=setup["item"].id,
            data=make_receipt(),
            current_user_id=setup["user"].id,
        )

    assert exc_info.value.status_code == 400

def test_receive_stock_rejects_expired_batch():
    with pytest.raises(ValidationError):
        StockReceiptCreate(
            batch_number="BATCH-EXPIRED",
            expiry_date=date.today(),
            received_quantity=Decimal("4.000"),
            purchase_cost=None,
            notes=None,
        )