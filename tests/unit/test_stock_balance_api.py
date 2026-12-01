
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.db.models import (
    Medicine,
    MedicineCategory,
    Role,
    StockBatch,
    User,
)
from app.modules.auth.security import hash_password


PASSWORD = "TestPassword!123"

BALANCE_URL = "/api/v1/pharmacy/stock/balances"


@pytest.fixture
def stock_balance_api_setup(db):
    # Create or reuse roles
    pharmacy_role = db.query(Role).filter(
        Role.name == "Pharmacy Assistant"
    ).first()

    if pharmacy_role is None:
        pharmacy_role = Role(name="Pharmacy Assistant")
        db.add(pharmacy_role)
        db.flush()

    receptionist_role = db.query(Role).filter(
        Role.name == "Receptionist"
    ).first()

    if receptionist_role is None:
        receptionist_role = Role(name="Receptionist")
        db.add(receptionist_role)
        db.flush()

    admin_role = db.query(Role).filter(
        Role.name == "Admin"
    ).first()

    if admin_role is None:
        admin_role = Role(name="Admin")
        db.add(admin_role)
        db.flush()

    # Create users
    pharmacy_user = User(
        full_name="Balance Pharmacy User",
        username="balance.pharmacy.test",
        password_hash=hash_password(PASSWORD),
        role_id=pharmacy_role.id,
        is_active=True,
    )

    receptionist = User(
        full_name="Balance Receptionist",
        username="balance.reception.test",
        password_hash=hash_password(PASSWORD),
        role_id=receptionist_role.id,
        is_active=True,
    )

    admin = User(
        full_name="Balance Admin",
        username="balance.admin.test",
        password_hash=hash_password(PASSWORD),
        role_id=admin_role.id,
        is_active=True,
    )

    db.add_all([
        pharmacy_user,
        receptionist,
        admin,
    ])
    db.flush()

    # Create medicine category
    category = MedicineCategory(
        name="Balance API Category",
        description="Category for stock balance API tests",
        is_active=True,
    )
    db.add(category)
    db.flush()

    # Create medicine
    medicine = Medicine(
        medicine_code="MED-BALANCE-API-001",
        generic_name="Balance API Medicine",
        brand_name="Balance API Brand",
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

    # Create a usable stock batch
    batch = StockBatch(
        medicine_id=medicine.id,
        batch_number="BALANCE-API-BATCH-001",
        expiry_date=date.today() + timedelta(days=180),
        received_quantity=Decimal("25.000"),
        available_quantity=Decimal("25.000"),
        purchase_cost=Decimal("12.50"),
        received_by_user_id=pharmacy_user.id,
    )
    db.add(batch)
    db.flush()

    return {
        "pharmacy_user": pharmacy_user,
        "receptionist": receptionist,
        "admin": admin,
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


def test_unauthenticated_user_cannot_view_stock_balances(
    client,
):
    response = client.get(BALANCE_URL)

    assert response.status_code == 401


def test_receptionist_cannot_view_stock_balances(
    client,
    stock_balance_api_setup,
):
    setup = stock_balance_api_setup

    login_response = login(
        client,
        setup["receptionist"].username,
    )
    assert login_response.status_code == 200

    response = client.get(BALANCE_URL)

    assert response.status_code == 403


def test_pharmacy_assistant_can_view_stock_balances(
    client,
    stock_balance_api_setup,
):
    setup = stock_balance_api_setup

    login_response = login(
        client,
        setup["pharmacy_user"].username,
    )
    assert login_response.status_code == 200

    response = client.get(BALANCE_URL)

    assert response.status_code == 200

    balances = response.json()

    assert isinstance(balances, list)

    medicine_balance = next(
        item for item in balances
        if item["medicine_id"] == setup["medicine"].id
    )

    assert Decimal(str(medicine_balance["usable_stock"])) == Decimal(
        "25.000"
    )
    assert medicine_balance["available_batch_count"] == 1
    assert medicine_balance["is_low_stock"] is False


def test_admin_can_view_stock_balances(
    client,
    stock_balance_api_setup,
):
    setup = stock_balance_api_setup

    login_response = login(
        client,
        setup["admin"].username,
    )
    assert login_response.status_code == 200

    response = client.get(BALANCE_URL)

    assert response.status_code == 200


def test_stock_balance_accepts_valid_near_expiry_days(
    client,
    stock_balance_api_setup,
):
    setup = stock_balance_api_setup

    login_response = login(
        client,
        setup["pharmacy_user"].username,
    )
    assert login_response.status_code == 200

    response = client.get(
        BALANCE_URL,
        params={"near_expiry_days": 30},
    )

    assert response.status_code == 200


@pytest.mark.parametrize(
    "near_expiry_days",
    [0, 366],
)
def test_stock_balance_rejects_invalid_near_expiry_days(
    client,
    stock_balance_api_setup,
    near_expiry_days,
):
    setup = stock_balance_api_setup

    login_response = login(
        client,
        setup["pharmacy_user"].username,
    )
    assert login_response.status_code == 200

    response = client.get(
        BALANCE_URL,
        params={
            "near_expiry_days": near_expiry_days,
        },
    )

    assert response.status_code == 422
