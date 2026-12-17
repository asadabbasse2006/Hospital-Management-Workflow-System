"""Comprehensive backend tests for Medicine Category Management, idempotent
15-category seeding, case-insensitive uniqueness, safe soft-deactivation,
medicine category search/filtering, RBAC/CSRF, and audit integrity.
"""

from decimal import Decimal

import pytest
from sqlalchemy import select, text

from app.core.rate_limit import limiter
from app.db.models import Medicine, MedicineCategory, Role, User
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.auth.security import hash_password
from app.modules.pharmacy.medicines.service import (
    INITIAL_MEDICINE_CATEGORIES,
    seed_initial_medicine_categories,
)

PASSWORD = "CatMgmt!Password2026"
PASSWORD_HASH = hash_password(PASSWORD)

EXPECTED_15_NAMES = {
    "Analgesics",
    "Antibiotics",
    "Antihistamines",
    "Antidiabetics",
    "Antihypertensives",
    "Cardiovascular",
    "Gastrointestinal",
    "Respiratory",
    "Antifungals",
    "Antivirals",
    "Dermatological",
    "Vitamins & Supplements",
    "Electrolytes",
    "Antiseptics & Disinfectants",
    "Other",
}


@pytest.fixture(autouse=True)
def reset_cat_rate_limiter():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def category_users(db):
    roles = {}
    for role_name in (
        "Admin",
        "Pharmacy Assistant",
        "Doctor",
        "Receptionist",
        "Lab Assistant",
    ):
        r = Role(name=role_name)
        db.add(r)
        roles[role_name] = r
    db.flush()

    users = {}
    for role_name, uname in (
        ("Admin", "cat.admin"),
        ("Pharmacy Assistant", "cat.pharmacy"),
        ("Doctor", "cat.doctor"),
        ("Receptionist", "cat.recep"),
        ("Lab Assistant", "cat.lab"),
    ):
        u = User(
            full_name=f"Category {role_name}",
            username=uname,
            password_hash=PASSWORD_HASH,
            role_id=roles[role_name].id,
            is_active=True,
        )
        db.add(u)
        users[role_name] = u
    db.flush()
    return users


def login_as(client, username: str) -> dict[str, str]:
    client.cookies.clear()
    limiter._storage.reset()
    res = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": PASSWORD},
    )
    assert res.status_code == 200, res.text
    return {"X-CSRF-Token": res.json()["csrf_token"]}


# ---------------------------------------------------------------------------
# 1. Migration & Idempotent 15-Category Seeding
# ---------------------------------------------------------------------------


def test_alembic_migration_seeded_15_initial_categories(test_engine):
    with test_engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT name, description, is_active, updated_at "
                "FROM medicine_categories ORDER BY name"
            )
        ).mappings().all()

    names = {row["name"] for row in rows}
    assert EXPECTED_15_NAMES.issubset(names)
    assert len(INITIAL_MEDICINE_CATEGORIES) == 15
    for row in rows:
        if row["name"] in EXPECTED_15_NAMES:
            assert row["is_active"] is True
            assert row["description"]
            assert row["updated_at"] is not None


def test_seed_initial_categories_is_idempotent_and_preserves_existing_records(db):
    # Pre-create one category with custom description and a linked medicine
    existing_cat = MedicineCategory(
        name="antibiotics",  # lower-case variant to prove case-insensitive dedup
        description="Custom pre-existing antibiotic note",
        is_active=True,
    )
    db.add(existing_cat)
    db.flush()

    existing_med = Medicine(
        medicine_code="MED-PRESERVE-01",
        generic_name="Ciprofloxacin",
        category_id=existing_cat.id,
        dosage_form="Tablet",
        unit_of_measure="Tablet",
        selling_price=Decimal("35.00"),
        reorder_level=15,
        is_active=True,
    )
    db.add(existing_med)
    db.flush()

    # First run: adds the remaining 14 without duplicating "antibiotics"
    seeded_once = seed_initial_medicine_categories(db, commit=False)
    assert len(seeded_once) == 15

    # Second run: adds 0 rows, remains 15 total
    seeded_twice = seed_initial_medicine_categories(db, commit=False)
    assert len(seeded_twice) == 15

    lower_names = {c.name.lower() for c in seeded_twice}
    assert lower_names == {n.lower() for n in EXPECTED_15_NAMES}

    # Existing category description and linked medicine remain untouched
    preserved_cat = db.get(MedicineCategory, existing_cat.id)
    assert preserved_cat is not None
    assert preserved_cat.description == "Custom pre-existing antibiotic note"
    preserved_med = db.get(Medicine, existing_med.id)
    assert preserved_med is not None
    assert preserved_med.category_id == existing_cat.id


# ---------------------------------------------------------------------------
# 2. Category CRUD, Case-Insensitive Uniqueness, and Safe Soft-Deactivation
# ---------------------------------------------------------------------------


def test_category_crud_put_delete_and_case_insensitive_validation(
    client, db, category_users
):
    headers = login_as(client, category_users["Admin"].username)

    # Create category (trims extra whitespace)
    create_res = client.post(
        "/api/v1/pharmacy/medicines/categories",
        headers=headers,
        json={
            "name": "  Analgesics  ",
            "description": "Pain relief and fever medicines.",
        },
    )
    assert create_res.status_code == 201, create_res.text
    created = create_res.json()
    cat_id = created["id"]
    assert created["name"] == "Analgesics"
    assert created["is_active"] is True
    assert created["updated_at"] is not None

    # Invalid / blank category names rejected (422)
    bad_name = client.post(
        "/api/v1/pharmacy/medicines/categories",
        headers=headers,
        json={"name": "   "},
    )
    assert bad_name.status_code == 422

    # Case-insensitive duplicate rejected (409)
    for dup_variant in ("analgesics", "ANALGESICS", "  AnAlGeSiCs "):
        dup_res = client.post(
            "/api/v1/pharmacy/medicines/categories",
            headers=headers,
            json={"name": dup_variant, "description": "Duplicate attempt"},
        )
        assert dup_res.status_code == 409

    # Create a second category and verify rename collision is also case-insensitive
    second_res = client.post(
        "/api/v1/pharmacy/medicines/categories",
        headers=headers,
        json={"name": "Respiratory", "description": "Respiratory system medicines."},
    )
    assert second_res.status_code == 201
    second_id = second_res.json()["id"]

    collide_put = client.put(
        f"/api/v1/pharmacy/medicines/categories/{second_id}",
        headers=headers,
        json={"name": "analgesics"},
    )
    assert collide_put.status_code == 409

    # Retrieve single category
    get_res = client.get(f"/api/v1/pharmacy/medicines/categories/{cat_id}")
    assert get_res.status_code == 200
    assert get_res.json()["name"] == "Analgesics"

    # Non-existent category returns 404
    assert client.get("/api/v1/pharmacy/medicines/categories/999999").status_code == 404

    # Update category via PUT
    put_res = client.put(
        f"/api/v1/pharmacy/medicines/categories/{cat_id}",
        headers=headers,
        json={
            "name": "Analgesics & Antipyretics",
            "description": "Updated pain and fever medicines.",
        },
    )
    assert put_res.status_code == 200, put_res.text
    assert put_res.json()["name"] == "Analgesics & Antipyretics"
    assert put_res.json()["description"] == "Updated pain and fever medicines."

    # Search categories by name
    search_res = client.get(
        "/api/v1/pharmacy/medicines/categories",
        params={"search": "respir"},
    )
    assert search_res.status_code == 200
    assert [c["name"] for c in search_res.json()] == ["Respiratory"]

    # Register a medicine under cat_id BEFORE deactivating the category
    med_res = client.post(
        "/api/v1/pharmacy/medicines",
        headers=headers,
        json={
            "medicine_code": "MED-CAT-100",
            "generic_name": "Ibuprofen",
            "brand_name": "Brufen",
            "category_id": cat_id,
            "strength": "400 mg",
            "dosage_form": "Tablet",
            "unit_of_measure": "Tablet",
            "selling_price": "20.00",
            "reorder_level": 25,
        },
    )
    assert med_res.status_code == 201, med_res.text
    med_id = med_res.json()["id"]
    assert med_res.json()["category_name"] == "Analgesics & Antipyretics"

    # DELETE safely soft-deactivates the category without permanently deleting it
    del_res = client.delete(
        f"/api/v1/pharmacy/medicines/categories/{cat_id}",
        headers=headers,
    )
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["is_active"] is False

    # Active-only category list excludes deactivated category; include_inactive includes it
    active_list = client.get("/api/v1/pharmacy/medicines/categories").json()
    assert all(c["id"] != cat_id for c in active_list)
    all_list = client.get(
        "/api/v1/pharmacy/medicines/categories",
        params={"include_inactive": True},
    ).json()
    assert any(c["id"] == cat_id and c["is_active"] is False for c in all_list)

    # Historical medicine linked to deactivated category still loads, searches, filters, and edits cleanly!
    meds_by_cat = client.get(
        "/api/v1/pharmacy/medicines",
        params={"category_id": cat_id},
    )
    assert meds_by_cat.status_code == 200
    assert len(meds_by_cat.json()) == 1
    assert meds_by_cat.json()[0]["category_name"] == "Analgesics & Antipyretics"

    meds_by_cat_search = client.get(
        "/api/v1/pharmacy/medicines",
        params={"search": "Antipyretics"},
    )
    assert meds_by_cat_search.status_code == 200
    assert [m["id"] for m in meds_by_cat_search.json()] == [med_id]

    # Updating price on a historical medicine while keeping its inactive category_id succeeds
    patch_med = client.patch(
        f"/api/v1/pharmacy/medicines/{med_id}",
        headers=headers,
        json={"category_id": cat_id, "selling_price": "22.50"},
    )
    assert patch_med.status_code == 200, patch_med.text
    assert patch_med.json()["selling_price"] == "22.50"

    # Creating a NEW medicine with the deactivated category is rejected (400)
    blocked_new = client.post(
        "/api/v1/pharmacy/medicines",
        headers=headers,
        json={
            "medicine_code": "MED-CAT-101",
            "generic_name": "Naproxen",
            "category_id": cat_id,
            "dosage_form": "Tablet",
            "unit_of_measure": "Tablet",
        },
    )
    assert blocked_new.status_code == 400

    # Reactivating category via PUT works cleanly
    reactivate = client.put(
        f"/api/v1/pharmacy/medicines/categories/{cat_id}",
        headers=headers,
        json={"is_active": True},
    )
    assert reactivate.status_code == 200
    assert reactivate.json()["is_active"] is True

    # Audit events recorded and hash chain verified
    cat_audits = db.scalars(
        select(AuditLog).where(AuditLog.entity_type == "medicine_category")
    ).all()
    actions = {a.action for a in cat_audits}
    assert audit.PHARMACY_CATEGORY_CREATED in actions
    assert audit.PHARMACY_CATEGORY_UPDATED in actions
    assert audit.PHARMACY_CATEGORY_DEACTIVATED in actions
    assert audit.verify_chain(db).ok is True


# ---------------------------------------------------------------------------
# 3. Authorization and CSRF Enforcement
# ---------------------------------------------------------------------------


def test_category_endpoints_enforce_authentication_authorization_and_csrf(
    client, db, category_users
):
    seed_initial_medicine_categories(db, commit=False)
    sample_cat = db.scalars(select(MedicineCategory).limit(1)).first()
    assert sample_cat is not None

    # Unauthenticated rejected (401)
    client.cookies.clear()
    assert client.get("/api/v1/pharmacy/medicines/categories").status_code == 401
    assert (
        client.get(f"/api/v1/pharmacy/medicines/categories/{sample_cat.id}").status_code
        == 401
    )

    # Unauthorized roles rejected (403)
    for denied_role in ("Doctor", "Receptionist", "Lab Assistant"):
        hdrs = login_as(client, category_users[denied_role].username)
        assert client.get("/api/v1/pharmacy/medicines/categories").status_code == 403
        assert (
            client.post(
                "/api/v1/pharmacy/medicines/categories",
                headers=hdrs,
                json={"name": "UnauthorizedCat"},
            ).status_code
            == 403
        )
        assert (
            client.put(
                f"/api/v1/pharmacy/medicines/categories/{sample_cat.id}",
                headers=hdrs,
                json={"description": "Blocked"},
            ).status_code
            == 403
        )
        assert (
            client.delete(
                f"/api/v1/pharmacy/medicines/categories/{sample_cat.id}",
                headers=hdrs,
            ).status_code
            == 403
        )

    # Authenticated Admin without CSRF header rejected on mutating verbs (403)
    login_as(client, category_users["Admin"].username)
    assert (
        client.post(
            "/api/v1/pharmacy/medicines/categories",
            json={"name": "NoCsrfCat"},
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"/api/v1/pharmacy/medicines/categories/{sample_cat.id}",
            json={"description": "NoCsrf"},
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/pharmacy/medicines/categories/{sample_cat.id}",
        ).status_code
        == 403
    )
