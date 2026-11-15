
from datetime import date, timedelta
from decimal import Decimal

import pytest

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


PASSWORD = "TestPassword!123"

RECEIVE_URL = (
    "/api/v1/pharmacy/stock/purchase-orders/"
)


@pytest.fixture
def receiving_api_setup(db):
    role = db.query(Role).filter(
        Role.name == "Pharmacy Assistant"
    ).first()

    if role is None:
        role = Role(name="Pharmacy Assistant")
        db.add(role)
        db.flush()

    receptionist_role = db.query(Role).filter(
        Role.name == "Receptionist"
    ).first()

    if receptionist_role is None:
        receptionist_role = Role(name="Receptionist")
        db.add(receptionist_role)
        db.flush()

    pharmacy_user = User(
        full_name="Pharmacy API User",
        username="pharmacy.api.test",
        password_hash=hash_password(PASSWORD),
        role_id=role.id,
        is_active=True,
    )

    receptionist = User(
        full_name="Reception API User",
        username="reception.api.test",
        password_hash=hash_password(PASSWORD),
        role_id=receptionist_role.id,
        is_active=True,
    )

    db.add_all([pharmacy_user, receptionist])
    db.flush()

    category = MedicineCategory(
        name="API Test Category",
        description="Category for receiving API tests",
    )
    db.add(category)
    db.flush()

    medicine = Medicine(
        medicine_code="MED-API-STOCK-001",
        generic_name="API Test Medicine",
        brand_name="API Test Brand",
        category_id=category.id,
        strength="500mg",
        dosage_form="Tablet",
        manufacturer="Test Manufacturer",
        unit_of_measure="Tablet",
        selling_price=Decimal("20.00"),
        reorder_level=10,
        requires_prescription=True,
        is_active=True,
    )
    db.add(medicine)
    db.flush()

    supplier = Supplier(
        name="API Test Supplier",
        is_active=True,
    )
    db.add(supplier)
    db.flush()

    purchase_order = PurchaseOrder(
        order_number="PO-API-STOCK-001",
        supplier_id=supplier.id,
        created_by_user_id=pharmacy_user.id,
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
        "pharmacy_user": pharmacy_user,
        "receptionist": receptionist,
        "medicine": medicine,
        "purchase_order": purchase_order,
        "item": item,
    }


def login(client, username):
    return client.post(
        "/api/v1/auth/login",
        json={
            "username": username,
            "password": PASSWORD,
        },
    )


def receipt_payload():
    return {
        "batch_number": "BATCH-API-001",
        "expiry_date": (
            date.today() + timedelta(days=365)
        ).isoformat(),
        "received_quantity": "4.000",
        "purchase_cost": "12.50",
        "notes": "API receiving test",
    }


def receiving_url(setup):
    return (
        f"{RECEIVE_URL}"
        f"{setup['purchase_order'].id}/items/"
        f"{setup['item'].id}/receive"
    )


def test_unauthenticated_user_cannot_receive_stock(
    client,
    receiving_api_setup,
):
    response = client.post(
        receiving_url(receiving_api_setup),
        json=receipt_payload(),
    )

    assert response.status_code == 401


def test_receptionist_cannot_receive_stock(
    client,
    receiving_api_setup,
):
    setup = receiving_api_setup

    login_response = login(
        client,
        setup["receptionist"].username,
    )
    assert login_response.status_code == 200

    csrf_token = login_response.json()["csrf_token"]

    response = client.post(
        receiving_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=receipt_payload(),
    )

    assert response.status_code == 403


def test_stock_receiving_requires_csrf_token(
    client,
    receiving_api_setup,
):
    setup = receiving_api_setup

    login_response = login(
        client,
        setup["pharmacy_user"].username,
    )
    assert login_response.status_code == 200

    response = client.post(
        receiving_url(setup),
        json=receipt_payload(),
    )

    assert response.status_code == 403


def test_pharmacy_assistant_can_receive_stock(
    client,
    db,
    receiving_api_setup,
):
    setup = receiving_api_setup

    login_response = login(
        client,
        setup["pharmacy_user"].username,
    )
    assert login_response.status_code == 200

    csrf_token = login_response.json()["csrf_token"]

    response = client.post(
        receiving_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=receipt_payload(),
    )

    assert response.status_code == 200
    assert response.json()["status"] == "Partially Received"

    batch = db.query(StockBatch).filter(
        StockBatch.medicine_id == setup["medicine"].id,
        StockBatch.batch_number == "BATCH-API-001",
    ).first()

    assert batch is not None
    assert batch.available_quantity == Decimal("4.000")

    movement = db.query(StockMovement).filter(
        StockMovement.stock_batch_id == batch.id,
    ).first()

    assert movement is not None
    assert movement.movement_type == "Receipt"
    assert movement.quantity_change == Decimal("4.000")


def test_stock_receiving_rejects_invalid_csrf_token(
    client,
    receiving_api_setup,
):
    setup = receiving_api_setup

    login_response = login(
        client,
        setup["pharmacy_user"].username,
    )
    assert login_response.status_code == 200

    response = client.post(
        receiving_url(setup),
        headers={"X-CSRF-Token": "invalid-token"},
        json=receipt_payload(),
    )

    assert response.status_code == 403

def test_admin_can_receive_stock(
    client,
    db,
    receiving_api_setup,
):
    setup = receiving_api_setup

    admin_role = db.query(Role).filter(
        Role.name == "Admin"
    ).first()

    if admin_role is None:
        admin_role = Role(name="Admin")
        db.add(admin_role)
        db.flush()

    admin = User(
        full_name="Stock Admin",
        username="stock.admin.test",
        password_hash=hash_password(PASSWORD),
        role_id=admin_role.id,
        is_active=True,
    )
    db.add(admin)
    db.flush()

    login_response = login(client, admin.username)
    assert login_response.status_code == 200

    response = client.post(
        receiving_url(setup),
        headers={
            "X-CSRF-Token": login_response.json()["csrf_token"]
        },
        json={
            **receipt_payload(),
            "batch_number": "BATCH-ADMIN-001",
        },
    )

    assert response.status_code == 200
    assert response.json()["status"] == "Partially Received"