
from decimal import Decimal

import pytest
from fastapi import HTTPException

from app.db.models import Medicine, MedicineCategory
from app.modules.pharmacy.medicines import service
from app.modules.pharmacy.medicines.schemas import (
    MedicineCategoryCreate,
    MedicineCategoryUpdate,
    MedicineCreate,
    MedicineUpdate,
)


@pytest.fixture
def medicine_category(db):
    category = MedicineCategory(
        name="Antibiotics",
        description="Antibacterial medicines",
        is_active=True,
    )
    db.add(category)
    db.flush()
    return category


@pytest.fixture
def medicine(db, medicine_category):
    medicine = Medicine(
        medicine_code="MED-TEST-001",
        generic_name="Amoxicillin",
        brand_name="Amoxil",
        category_id=medicine_category.id,
        strength="500mg",
        dosage_form="Capsule",
        manufacturer="Test Pharma",
        unit_of_measure="Capsule",
        selling_price=Decimal("25.00"),
        reorder_level=20,
        requires_prescription=True,
        is_active=True,
    )
    db.add(medicine)
    db.flush()
    return medicine


def test_create_medicine_category(db):
    category = service.create_category(
        db,
        MedicineCategoryCreate(
            name="Analgesics",
            description="Pain relief medicines",
        ),
    )

    assert category.id is not None
    assert category.name == "Analgesics"
    assert category.is_active is True


def test_duplicate_category_name_rejected(db, medicine_category):
    with pytest.raises(HTTPException) as exc:
        service.create_category(
            db,
            MedicineCategoryCreate(
                name="Antibiotics",
            ),
        )

    assert exc.value.status_code == 409


def test_list_categories_excludes_inactive_by_default(
    db,
    medicine_category,
):
    inactive = MedicineCategory(
        name="Inactive Category",
        is_active=False,
    )
    db.add(inactive)
    db.flush()

    categories = service.list_categories(db)

    assert medicine_category in categories
    assert inactive not in categories

    all_categories = service.list_categories(
        db,
        include_inactive=True,
    )

    assert inactive in all_categories


def test_update_category(db, medicine_category):
    updated = service.update_category(
        db,
        medicine_category.id,
        MedicineCategoryUpdate(
            name="Updated Antibiotics",
            description="Updated description",
        ),
    )

    assert updated.name == "Updated Antibiotics"
    assert updated.description == "Updated description"


def test_create_medicine(db, medicine_category):
    medicine = service.create_medicine(
        db,
        MedicineCreate(
            medicine_code="MED-TEST-002",
            generic_name="Paracetamol",
            brand_name="Panadol",
            category_id=medicine_category.id,
            strength="500mg",
            dosage_form="Tablet",
            manufacturer="Test Pharma",
            unit_of_measure="Tablet",
            selling_price=Decimal("15.50"),
            reorder_level=50,
        ),
    )

    assert medicine.id is not None
    assert medicine.medicine_code == "MED-TEST-002"
    assert medicine.generic_name == "Paracetamol"
    assert medicine.selling_price == Decimal("15.50")


def test_duplicate_medicine_code_rejected(
    db,
    medicine,
    medicine_category,
):
    with pytest.raises(HTTPException) as exc:
        service.create_medicine(
            db,
            MedicineCreate(
                medicine_code="MED-TEST-001",
                generic_name="Another Medicine",
                category_id=medicine_category.id,
                dosage_form="Tablet",
                unit_of_measure="Tablet",
            ),
        )

    assert exc.value.status_code == 409


def test_create_medicine_with_nonexistent_category_rejected(db):
    with pytest.raises(HTTPException) as exc:
        service.create_medicine(
            db,
            MedicineCreate(
                medicine_code="MED-TEST-003",
                generic_name="Test Medicine",
                category_id=999999,
                dosage_form="Tablet",
                unit_of_measure="Tablet",
            ),
        )

    assert exc.value.status_code == 404


def test_create_medicine_with_inactive_category_rejected(db):
    category = MedicineCategory(
        name="Inactive Medicines",
        is_active=False,
    )
    db.add(category)
    db.flush()

    with pytest.raises(HTTPException) as exc:
        service.create_medicine(
            db,
            MedicineCreate(
                medicine_code="MED-TEST-004",
                generic_name="Test Medicine",
                category_id=category.id,
                dosage_form="Tablet",
                unit_of_measure="Tablet",
            ),
        )

    assert exc.value.status_code == 400


def test_list_medicines_search_and_category_filter(
    db,
    medicine,
    medicine_category,
):
    results = service.list_medicines(
        db,
        category_id=medicine_category.id,
        search="Amoxicillin",
    )

    assert len(results) == 1
    assert results[0].id == medicine.id

    no_results = service.list_medicines(
        db,
        search="NonexistentMedicine",
    )

    assert no_results == []


def test_update_medicine_partial_fields(
    db,
    medicine,
):
    updated = service.update_medicine(
        db,
        medicine.id,
        MedicineUpdate(
            selling_price=Decimal("30.00"),
            reorder_level=40,
        ),
    )

    assert updated.selling_price == Decimal("30.00")
    assert updated.reorder_level == 40

    # Unspecified fields must remain unchanged.
    assert updated.generic_name == "Amoxicillin"
    assert updated.brand_name == "Amoxil"


def test_update_medicine_code_duplicate_rejected(
    db,
    medicine,
    medicine_category,
):
    another = Medicine(
        medicine_code="MED-TEST-005",
        generic_name="Ibuprofen",
        category_id=medicine_category.id,
        dosage_form="Tablet",
        unit_of_measure="Tablet",
        selling_price=Decimal("10.00"),
    )
    db.add(another)
    db.flush()

    with pytest.raises(HTTPException) as exc:
        service.update_medicine(
            db,
            medicine.id,
            MedicineUpdate(
                medicine_code="MED-TEST-005",
            ),
        )

    assert exc.value.status_code == 409


def test_inactive_medicine_excluded_from_default_list(
    db,
    medicine,
):
    medicine.is_active = False
    db.flush()

    active_medicines = service.list_medicines(db)

    assert medicine not in active_medicines

    all_medicines = service.list_medicines(
        db,
        include_inactive=True,
    )

    assert medicine in all_medicines


def test_get_nonexistent_medicine_rejected(db):
    with pytest.raises(HTTPException) as exc:
        service.get_medicine(db, 999999)

    assert exc.value.status_code == 404
