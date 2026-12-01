
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.db.models import (
    Medicine,
    MedicineCategory,
    Role,
    StockBatch,
    StockMovement,
    User,
)
from app.modules.auth.security import hash_password


PASSWORD = "TestPassword!123"

ADJUSTMENT_URL = (
    "/api/v1/pharmacy/stock/batches/"
)


@pytest.fixture
def adjustment_api_setup(db):
    pharmacy_role = db.query(Role).filter(
        Role.name == "Pharmacy Assistant"
    ).first()

    if pharmacy_role is None:
        pharmacy_role = Role(name="Pharmacy Assistant")
        db.add(pharmacy_role)
        db.flush()

    admin_role = db.query(Role).filter(
        Role.name == "Admin"
    ).first()

    if admin_role is None:
        admin_role = Role(name="Admin")
        db.add(admin_role)
        db.flush()

    receptionist_role = db.query(Role).filter(
        Role.name == "Receptionist"
    ).first()

    if receptionist_role is None:
        receptionist_role = Role(name="Receptionist")
        db.add(receptionist_role)
        db.flush()

    doctor_role = db.query(Role).filter(
        Role.name == "Doctor"
    ).first()

    if doctor_role is None:
        doctor_role = Role(name="Doctor")
        db.add(doctor_role)
        db.flush()

    pharmacy_user = User(
        full_name="Adjustment Pharmacy User",
        username="adjustment.pharmacy.api",
        password_hash=hash_password(PASSWORD),
        role_id=pharmacy_role.id,
        is_active=True,
    )

    admin_user = User(
        full_name="Adjustment Admin User",
        username="adjustment.admin.api",
        password_hash=hash_password(PASSWORD),
        role_id=admin_role.id,
        is_active=True,
    )

    receptionist = User(
        full_name="Adjustment Receptionist",
        username="adjustment.reception.api",
        password_hash=hash_password(PASSWORD),
        role_id=receptionist_role.id,
        is_active=True,
    )

    doctor = User(
        full_name="Adjustment Doctor",
        username="adjustment.doctor.api",
        password_hash=hash_password(PASSWORD),
        role_id=doctor_role.id,
        is_active=True,
    )

    db.add_all([
        pharmacy_user,
        admin_user,
        receptionist,
        doctor,
    ])
    db.flush()

    category = MedicineCategory(
        name="Adjustment API Category",
        description="Category for stock adjustment API tests",
        is_active=True,
    )
    db.add(category)
    db.flush()

    medicine = Medicine(
        medicine_code="MED-ADJUST-API-001",
        generic_name="Adjustment API Medicine",
        brand_name="Adjustment Test Brand",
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

    batch = StockBatch(
        medicine_id=medicine.id,
        batch_number="ADJUST-API-BATCH-001",
        expiry_date=date.today() + timedelta(days=365),
        received_quantity=Decimal("20.000"),
        available_quantity=Decimal("10.000"),
        purchase_cost=Decimal("12.50"),
        received_by_user_id=pharmacy_user.id,
    )
    db.add(batch)
    db.flush()

    return {
        "pharmacy_user": pharmacy_user,
        "admin_user": admin_user,
        "receptionist": receptionist,
        "doctor": doctor,
        "medicine": medicine,
        "batch": batch,
    }


def login(client, username):
    return client.post(
        "/api/v1/auth/login",
        json={
            "username": username,
            "password": PASSWORD,
        },
    )


def adjustment_url(setup):
    return (
        f"{ADJUSTMENT_URL}"
        f"{setup['batch'].id}/adjustments"
    )


def adjustment_payload(
    quantity_change="5.000",
    reference_number="ADJ-API-001",
):
    return {
        "quantity_change": quantity_change,
        "reference_number": reference_number,
        "notes": "API stock adjustment test",
    }


def login_and_get_csrf(client, username):
    response = login(client, username)

    assert response.status_code == 200

    return response.json()["csrf_token"]


def test_unauthenticated_user_cannot_adjust_stock(
    client,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    response = client.post(
        adjustment_url(setup),
        json=adjustment_payload(),
    )

    assert response.status_code == 401


def test_receptionist_cannot_adjust_stock(
    client,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    csrf_token = login_and_get_csrf(
        client,
        setup["receptionist"].username,
    )

    response = client.post(
        adjustment_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=adjustment_payload(),
    )

    assert response.status_code == 403


def test_doctor_cannot_adjust_stock(
    client,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    csrf_token = login_and_get_csrf(
        client,
        setup["doctor"].username,
    )

    response = client.post(
        adjustment_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=adjustment_payload(),
    )

    assert response.status_code == 403


def test_stock_adjustment_requires_csrf_token(
    client,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    login_and_get_csrf(
        client,
        setup["pharmacy_user"].username,
    )

    response = client.post(
        adjustment_url(setup),
        json=adjustment_payload(),
    )

    assert response.status_code == 403


def test_stock_adjustment_rejects_invalid_csrf_token(
    client,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    login_and_get_csrf(
        client,
        setup["pharmacy_user"].username,
    )

    response = client.post(
        adjustment_url(setup),
        headers={"X-CSRF-Token": "invalid-token"},
        json=adjustment_payload(),
    )

    assert response.status_code == 403


def test_pharmacy_assistant_can_adjust_stock(
    client,
    db,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    csrf_token = login_and_get_csrf(
        client,
        setup["pharmacy_user"].username,
    )

    response = client.post(
        adjustment_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=adjustment_payload("5.000"),
    )

    assert response.status_code == 200

    response_data = response.json()

    assert Decimal(response_data["available_quantity"]) == Decimal("15.000")

    batch = db.query(StockBatch).filter(
        StockBatch.id == setup["batch"].id,
    ).first()

    assert batch is not None
    assert batch.available_quantity == Decimal("15.000")

    movement = db.query(StockMovement).filter(
        StockMovement.stock_batch_id == batch.id,
    ).first()

    assert movement is not None
    assert movement.movement_type == "Adjustment"
    assert movement.quantity_change == Decimal("5.000")
    assert movement.performed_by_user_id == setup["pharmacy_user"].id
    assert movement.reference_number == "ADJ-API-001"


def test_admin_can_adjust_stock(
    client,
    db,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    csrf_token = login_and_get_csrf(
        client,
        setup["admin_user"].username,
    )

    response = client.post(
        adjustment_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=adjustment_payload(
            quantity_change="3.000",
            reference_number="ADJ-ADMIN-001",
        ),
    )

    assert response.status_code == 200

    assert (
        Decimal(response.json()["available_quantity"])
        == Decimal("13.000")
    )

    movement = db.query(StockMovement).filter(
        StockMovement.stock_batch_id == setup["batch"].id,
    ).first()

    assert movement is not None
    assert movement.quantity_change == Decimal("3.000")
    assert movement.performed_by_user_id == setup["admin_user"].id


def test_stock_adjustment_supports_negative_quantity(
    client,
    db,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    csrf_token = login_and_get_csrf(
        client,
        setup["pharmacy_user"].username,
    )

    response = client.post(
        adjustment_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=adjustment_payload("-3.000"),
    )

    assert response.status_code == 200

    assert (
        Decimal(response.json()["available_quantity"])
        == Decimal("7.000")
    )

    movement = db.query(StockMovement).filter(
        StockMovement.stock_batch_id == setup["batch"].id,
    ).first()

    assert movement is not None
    assert movement.quantity_change == Decimal("-3.000")


def test_stock_adjustment_rejects_zero_quantity(
    client,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    csrf_token = login_and_get_csrf(
        client,
        setup["pharmacy_user"].username,
    )

    response = client.post(
        adjustment_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=adjustment_payload("0.000"),
    )

    assert response.status_code == 422


def test_stock_adjustment_rejects_insufficient_stock(
    client,
    db,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    csrf_token = login_and_get_csrf(
        client,
        setup["pharmacy_user"].username,
    )

    response = client.post(
        adjustment_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=adjustment_payload("-15.000"),
    )

    assert response.status_code == 400

    batch = db.query(StockBatch).filter(
        StockBatch.id == setup["batch"].id,
    ).first()

    assert batch is not None
    assert batch.available_quantity == Decimal("10.000")

    movements = db.query(StockMovement).filter(
        StockMovement.stock_batch_id == setup["batch"].id,
    ).all()

    assert movements == []


def test_stock_adjustment_rejects_positive_adjustment_to_expired_batch(
    client,
    db,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    setup["batch"].expiry_date = date.today() - timedelta(days=1)
    db.flush()

    csrf_token = login_and_get_csrf(
        client,
        setup["pharmacy_user"].username,
    )

    response = client.post(
        adjustment_url(setup),
        headers={"X-CSRF-Token": csrf_token},
        json=adjustment_payload("2.000"),
    )

    assert response.status_code == 400

    batch = db.query(StockBatch).filter(
        StockBatch.id == setup["batch"].id,
    ).first()

    assert batch is not None
    assert batch.available_quantity == Decimal("10.000")


def test_stock_adjustment_rejects_missing_batch(
    client,
    adjustment_api_setup,
):
    setup = adjustment_api_setup

    csrf_token = login_and_get_csrf(
        client,
        setup["pharmacy_user"].username,
    )

    response = client.post(
        f"{ADJUSTMENT_URL}999999/adjustments",
        headers={"X-CSRF-Token": csrf_token},
        json=adjustment_payload(),
    )

    assert response.status_code == 404
