
from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app.db.models import (
    Medicine,
    MedicineCategory,
    PurchaseOrder,
    PurchaseOrderItem,
    Role,
    Supplier,
    User,
)
from app.modules.audit.models import AuditLog
from app.modules.auth.security import hash_password
from app.modules.pharmacy.stock import service
from app.modules.pharmacy.stock.schemas import (
    PurchaseOrderCreate,
    PurchaseOrderItemCreate,
)


@pytest.fixture
def purchase_order_audit_setup(db):
    role = Role(name="Pharmacy Assistant")
    db.add(role)
    db.flush()

    user = User(
        full_name="Purchase Order Test User",
        username="purchase.order.test",
        password_hash=hash_password("Stock!Password123"),
        role_id=role.id,
        is_active=True,
    )
    db.add(user)
    db.flush()

    category = MedicineCategory(
        name="Purchase Order Test Category",
        is_active=True,
    )
    db.add(category)
    db.flush()

    medicine = Medicine(
        medicine_code="MED-PO-TEST-001",
        generic_name="Purchase Order Test Medicine",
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
        name="Purchase Order Test Supplier",
        is_active=True,
    )
    db.add(supplier)
    db.flush()

    return {
        "user": user,
        "medicine": medicine,
        "supplier": supplier,
    }


def make_purchase_order_data(setup):
    return PurchaseOrderCreate(
        supplier_id=setup["supplier"].id,
        notes="Purchase order audit test",
        items=[
            PurchaseOrderItemCreate(
                medicine_id=setup["medicine"].id,
                quantity_ordered=Decimal("20.000"),
                unit_cost=Decimal("12.50"),
            )
        ],
    )


def test_create_purchase_order_records_audit(
    db,
    purchase_order_audit_setup,
):
    setup = purchase_order_audit_setup

    result = service.create_purchase_order(
        db=db,
        data=make_purchase_order_data(setup),
        current_user_id=setup["user"].id,
    )

    assert result.status == "Draft"
    assert result.supplier_id == setup["supplier"].id
    assert result.created_by_user_id == setup["user"].id
    assert len(result.items) == 1

    assert result.items[0].medicine_id == setup["medicine"].id
    assert result.items[0].quantity_ordered == Decimal("20.000")
    assert result.items[0].quantity_received == Decimal("0.000")

    audit_entry = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "pharmacy.purchase_order_created",
            AuditLog.entity_type == "purchase_order",
            AuditLog.entity_id == str(result.id),
        )
    )

    assert audit_entry is not None
    assert audit_entry.actor_user_id == setup["user"].id
    assert audit_entry.actor_username == setup["user"].username
    assert audit_entry.actor_role == "Pharmacy Assistant"

    assert audit_entry.details["order_number"] == result.order_number
    assert audit_entry.details["supplier_id"] == setup["supplier"].id
    assert audit_entry.details["status"] == "Draft"
    assert audit_entry.details["item_count"] == 1


def test_mark_purchase_order_ordered_records_audit(
    db,
    purchase_order_audit_setup,
):
    setup = purchase_order_audit_setup

    created_order = service.create_purchase_order(
        db=db,
        data=make_purchase_order_data(setup),
        current_user_id=setup["user"].id,
    )

    result = service.mark_purchase_order_ordered(
        db=db,
        purchase_order_id=created_order.id,
        current_user_id=setup["user"].id,
    )

    assert result.status == "Ordered"

    audit_entry = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "pharmacy.purchase_order_ordered",
            AuditLog.entity_type == "purchase_order",
            AuditLog.entity_id == str(result.id),
        )
    )

    assert audit_entry is not None
    assert audit_entry.actor_user_id == setup["user"].id
    assert audit_entry.actor_username == setup["user"].username
    assert audit_entry.actor_role == "Pharmacy Assistant"

    assert audit_entry.details["order_number"] == result.order_number
    assert audit_entry.details["from_status"] == "Draft"
    assert audit_entry.details["to_status"] == "Ordered"


def test_already_ordered_purchase_order_cannot_be_ordered_again(
    db,
    purchase_order_audit_setup,
):
    setup = purchase_order_audit_setup

    created_order = service.create_purchase_order(
        db=db,
        data=make_purchase_order_data(setup),
        current_user_id=setup["user"].id,
    )

    service.mark_purchase_order_ordered(
        db=db,
        purchase_order_id=created_order.id,
        current_user_id=setup["user"].id,
    )

    audit_count_before = db.scalar(
        select(func.count(AuditLog.id)).where(
            AuditLog.action == "pharmacy.purchase_order_ordered",
            AuditLog.entity_id == str(created_order.id),
        )
    )

    with pytest.raises(HTTPException) as exc_info:
        service.mark_purchase_order_ordered(
            db=db,
            purchase_order_id=created_order.id,
            current_user_id=setup["user"].id,
        )

    assert exc_info.value.status_code == 409

    audit_count_after = db.scalar(
        select(func.count(AuditLog.id)).where(
            AuditLog.action == "pharmacy.purchase_order_ordered",
            AuditLog.entity_id == str(created_order.id),
        )
    )

    assert audit_count_before == 1
    assert audit_count_after == 1


def test_purchase_order_creation_rolls_back_if_audit_fails(
    db,
    purchase_order_audit_setup,
    monkeypatch,
):
    setup = purchase_order_audit_setup

    orders_before = db.scalar(
        select(func.count(PurchaseOrder.id))
    )

    items_before = db.scalar(
        select(func.count(PurchaseOrderItem.id))
    )

    def fail_audit(*args, **kwargs):
        raise RuntimeError("Simulated audit failure")

    monkeypatch.setattr(service.audit, "record", fail_audit)

    with pytest.raises(RuntimeError, match="Simulated audit failure"):
        service.create_purchase_order(
            db=db,
            data=make_purchase_order_data(setup),
            current_user_id=setup["user"].id,
        )

    orders_after = db.scalar(
        select(func.count(PurchaseOrder.id))
    )

    items_after = db.scalar(
        select(func.count(PurchaseOrderItem.id))
    )

    assert orders_after == orders_before
    assert items_after == items_before
