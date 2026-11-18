
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.db.models import (
    Medicine,
    MedicineCategory,
    StockBatch,
    Role,
    User,
)
from app.modules.pharmacy.stock import service
from app.modules.auth.security import hash_password


@pytest.fixture
def stock_balance_setup(db):
    role = Role(name="Pharmacy Assistant")
    db.add(role)
    db.flush()

    user = User(
        username="balance_test_user",
        full_name="Balance Test User",
        password_hash=hash_password("TestPassword123!"),
        role_id=role.id,
        is_active=True,
    )
    db.add(user)
    db.flush()

    category = MedicineCategory(
        name="Balance Test Category",
        is_active=True,
    )
    db.add(category)
    db.flush()

    medicine = Medicine(
        medicine_code="MED-BALANCE-001",
        generic_name="Balance Test Medicine",
        brand_name="Balance Brand",
        strength="500mg",
        category_id=category.id,
        dosage_form="Tablet",
        unit_of_measure="Tablet",
        selling_price=Decimal("20.00"),
        reorder_level=10,
        is_active=True,
    )
    db.add(medicine)
    db.flush()

    return {
        "user": user,
        "medicine": medicine,
    }


def add_stock_batch(
    db,
    medicine_id,
    user_id,
    batch_number,
    expiry_date,
    quantity,
):
    batch = StockBatch(
        medicine_id=medicine_id,
        batch_number=batch_number,
        expiry_date=expiry_date,
        received_quantity=Decimal(quantity),
        available_quantity=Decimal(quantity),
        purchase_cost=Decimal("12.50"),
        received_by_user_id=user_id,
    )
    db.add(batch)
    db.flush()
    return batch


def test_stock_balance_returns_zero_for_medicine_without_batches(
    db,
    stock_balance_setup,
):
    medicine = stock_balance_setup["medicine"]

    result = service.get_stock_balances(db)

    balance = next(
        item for item in result
        if item.medicine_id == medicine.id
    )

    assert balance.usable_stock == Decimal("0")
    assert balance.expired_stock == Decimal("0")
    assert balance.near_expiry_stock == Decimal("0")
    assert balance.available_batch_count == 0
    assert balance.is_low_stock is True


def test_stock_balance_calculates_usable_stock(
    db,
    stock_balance_setup,
):
    medicine = stock_balance_setup["medicine"]

    add_stock_batch(
        db=db,
        medicine_id=medicine.id,
        user_id=stock_balance_setup["user"].id,
        batch_number="BALANCE-USABLE-001",
        expiry_date=date.today() + timedelta(days=180),
        quantity=Decimal("25.000"),
    )

    result = service.get_stock_balances(db)

    balance = next(
        item for item in result
        if item.medicine_id == medicine.id
    )

    assert balance.usable_stock == Decimal("25.000")
    assert balance.expired_stock == Decimal("0")
    assert balance.available_batch_count == 1
    assert balance.is_low_stock is False


def test_stock_balance_identifies_expired_stock(
    db,
    stock_balance_setup,
):
    medicine = stock_balance_setup["medicine"]

    add_stock_batch(
        db=db,
        medicine_id=medicine.id,
        user_id=stock_balance_setup["user"].id,
        batch_number="BALANCE-EXPIRED-001",
        expiry_date=date.today() - timedelta(days=10),
        quantity=Decimal("5.000"),
    )

    result = service.get_stock_balances(db)

    balance = next(
        item for item in result
        if item.medicine_id == medicine.id
    )

    assert balance.expired_stock == Decimal("5.000")
    assert balance.usable_stock == Decimal("0")
    assert balance.available_batch_count == 0


def test_stock_balance_identifies_near_expiry_stock(
    db,
    stock_balance_setup,
):
    medicine = stock_balance_setup["medicine"]

    add_stock_batch(
        db=db,
        medicine_id=medicine.id,
        user_id=stock_balance_setup["user"].id,
        batch_number="BALANCE-NEAR-EXPIRY-001",
        expiry_date=date.today() + timedelta(days=15),
        quantity=Decimal("8.000"),
    )

    result = service.get_stock_balances(
        db,
        near_expiry_days=30,
    )

    balance = next(
        item for item in result
        if item.medicine_id == medicine.id
    )

    assert balance.usable_stock == Decimal("8.000")
    assert balance.near_expiry_stock == Decimal("8.000")


def test_stock_balance_aggregates_multiple_batches(
    db,
    stock_balance_setup,
):
    medicine = stock_balance_setup["medicine"]
    user_id = stock_balance_setup["user"].id

    add_stock_batch(
        db=db,
        medicine_id=medicine.id,
        user_id=user_id,
        batch_number="BALANCE-MULTI-001",
        expiry_date=date.today() + timedelta(days=180),
        quantity=Decimal("12.000"),
    )

    add_stock_batch(
        db=db,
        medicine_id=medicine.id,
        user_id=user_id,
        batch_number="BALANCE-MULTI-002",
        expiry_date=date.today() + timedelta(days=15),
        quantity=Decimal("8.000"),
    )

    add_stock_batch(
        db=db,
        medicine_id=medicine.id,
        user_id=user_id,
        batch_number="BALANCE-MULTI-003",
        expiry_date=date.today() - timedelta(days=5),
        quantity=Decimal("4.000"),
    )

    result = service.get_stock_balances(db)

    balance = next(
        item for item in result
        if item.medicine_id == medicine.id
    )

    assert balance.usable_stock == Decimal("20.000")
    assert balance.near_expiry_stock == Decimal("8.000")
    assert balance.expired_stock == Decimal("4.000")
    assert balance.available_batch_count == 2
    assert balance.is_low_stock is False


def test_stock_balance_marks_low_stock(
    db,
    stock_balance_setup,
):
    medicine = stock_balance_setup["medicine"]

    add_stock_batch(
        db=db,
        medicine_id=medicine.id,
        user_id=stock_balance_setup["user"].id,
        batch_number="BALANCE-LOW-001",
        expiry_date=date.today() + timedelta(days=180),
        quantity=Decimal("5.000"),
    )

    result = service.get_stock_balances(db)

    balance = next(
        item for item in result
        if item.medicine_id == medicine.id
    )

    assert balance.usable_stock == Decimal("5.000")
    assert balance.reorder_level == 10
    assert balance.is_low_stock is True


def test_stock_balance_excludes_inactive_medicines(
    db,
    stock_balance_setup,
):
    medicine = stock_balance_setup["medicine"]
    medicine.is_active = False
    db.flush()

    result = service.get_stock_balances(db)

    assert all(
        item.medicine_id != medicine.id
        for item in result
    )
