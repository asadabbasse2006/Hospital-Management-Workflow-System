
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.core.rate_limit import limiter
from tests.unit.test_dispensing_workflow import (
    dispensing_setup,
    login_helper,
    create_issued_prescription,
    add_stock_batch,
)


@pytest.fixture(autouse=True)
def reset_rate_limit_storage():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


def create_dispensing_payload(
    prescription_id,
    prescription_item_id,
    quantity="5.000",
):
    return {
        "prescription_id": prescription_id,
        "items": [
            {
                "prescription_item_id": prescription_item_id,
                "quantity": quantity,
            }
        ],
        "notes": "API dispensing test",
    }


def prepare_dispensing(
    client,
    db,
    setup,
    quantity="10.000",
    stock_quantity="20.000",
):
    # This helper returns a dictionary, not a tuple.
    prescription = create_issued_prescription(
        client,
        setup,
        quantity=quantity,
    )

    prescription_id = prescription["prescription_id"]
    item_id = prescription["prescription_item_id"]

    batch = add_stock_batch(
        db,
        setup,
        batch_number="API-BATCH-001",
        quantity=stock_quantity,
        expiry_date=date.today() + timedelta(days=90),
    )

    return prescription_id, item_id, batch


def test_pharmacist_can_create_dispensing(
    client,
    db,
    dispensing_setup,
):
    setup = dispensing_setup

    prescription_id, item_id, batch = prepare_dispensing(
        client,
        db,
        setup,
    )

    csrf = login_helper(
        client,
        "dispensing.pharmacist",
        "PharmacyPass!1",
    )

    payload = create_dispensing_payload(
        prescription_id,
        item_id,
    )

    response = client.post(
        "/api/v1/pharmacy/dispensing/",
        json=payload,
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["prescription_id"] == prescription_id
    assert data["dispensing_number"].startswith("DSP-")
    assert data["dispensed_by_user_id"] == setup["pharmacist"].id
    assert len(data["items"]) == 1
    assert Decimal(data["items"][0]["quantity"]) == Decimal("5.000")
    assert data["items"][0]["prescription_item_id"] == item_id


def test_dispensing_requires_authentication(client):
    response = client.get("/api/v1/pharmacy/dispensing/")

    assert response.status_code == 401


def test_only_pharmacy_staff_can_create_dispensing(
    client,
    db,
    dispensing_setup,
):
    setup = dispensing_setup

    prescription_id, item_id, batch = prepare_dispensing(
        client,
        db,
        setup,
    )

    # Log in as Doctor instead of Pharmacy Assistant.
    csrf = login_helper(
        client,
        "dispensing.doctor",
        "DoctorPass!1",
    )

    payload = create_dispensing_payload(
        prescription_id,
        item_id,
    )

    response = client.post(
        "/api/v1/pharmacy/dispensing/",
        json=payload,
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 403


def test_dispensing_creation_requires_csrf(
    client,
    db,
    dispensing_setup,
):
    prescription_id, item_id, batch = prepare_dispensing(
        client,
        db,
        dispensing_setup,
    )

    login_helper(
        client,
        "dispensing.pharmacist",
        "PharmacyPass!1",
    )

    payload = create_dispensing_payload(
        prescription_id,
        item_id,
    )

    response = client.post(
        "/api/v1/pharmacy/dispensing/",
        json=payload,
    )

    assert response.status_code == 403


def test_pharmacist_can_list_dispensings(
    client,
    db,
    dispensing_setup,
):
    prescription_id, item_id, batch = prepare_dispensing(
        client,
        db,
        dispensing_setup,
    )

    csrf = login_helper(
        client,
        "dispensing.pharmacist",
        "PharmacyPass!1",
    )

    payload = create_dispensing_payload(
        prescription_id,
        item_id,
    )

    create_response = client.post(
        "/api/v1/pharmacy/dispensing/",
        json=payload,
        headers={"X-CSRF-Token": csrf},
    )

    assert create_response.status_code == 201, create_response.text

    response = client.get("/api/v1/pharmacy/dispensing/")

    assert response.status_code == 200, response.text

    data = response.json()

    assert isinstance(data, list)
    assert len(data) >= 1
    assert any(
        item["prescription_id"] == prescription_id
        for item in data
    )


def test_pharmacist_can_get_dispensing_detail(
    client,
    db,
    dispensing_setup,
):
    prescription_id, item_id, batch = prepare_dispensing(
        client,
        db,
        dispensing_setup,
    )

    csrf = login_helper(
        client,
        "dispensing.pharmacist",
        "PharmacyPass!1",
    )

    payload = create_dispensing_payload(
        prescription_id,
        item_id,
    )

    create_response = client.post(
        "/api/v1/pharmacy/dispensing/",
        json=payload,
        headers={"X-CSRF-Token": csrf},
    )

    assert create_response.status_code == 201, create_response.text

    dispensing_id = create_response.json()["id"]

    response = client.get(
        f"/api/v1/pharmacy/dispensing/{dispensing_id}"
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["id"] == dispensing_id
    assert data["prescription_id"] == prescription_id
    assert len(data["items"]) == 1


def test_dispensing_detail_returns_404_for_unknown_id(
    client,
    dispensing_setup,
):
    login_helper(
        client,
        "dispensing.pharmacist",
        "PharmacyPass!1",
    )

    response = client.get(
        "/api/v1/pharmacy/dispensing/999999999"
    )

    assert response.status_code == 404



def test_dispensing_rejects_empty_items(
    client,
    dispensing_setup,
):
    csrf = login_helper(
        client,
        "dispensing.pharmacist",
        "PharmacyPass!1",
    )

    response = client.post(
        "/api/v1/pharmacy/dispensing/",
        json={
            "prescription_id": 1,
            "items": [],
            "notes": "Invalid dispensing",
        },
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 422
