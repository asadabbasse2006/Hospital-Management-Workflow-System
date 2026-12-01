
from decimal import Decimal

import pytest

from app.core.rate_limit import limiter
from app.db.models import (
    DoctorProfile,
    Patient,
    Role,
    User,
    Visit,
)

from app.modules.audit.models import AuditLog
from app.modules.auth.security import hash_password


@pytest.fixture(autouse=True)
def reset_billing_rate_limit():
    """Reset in-memory rate-limit state between billing tests."""
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def billing_setup(db):
    """Create the users, patient, doctor profile, and Visit needed for billing."""
    roles = {}

    for role_name in ["Admin", "Receptionist", "Doctor"]:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role

    db.flush()

    password = "Billing!Password123"

    admin = User(
        full_name="Billing Admin",
        username="billing.admin",
        password_hash=hash_password(password),
        role_id=roles["Admin"].id,
        is_active=True,
    )

    receptionist = User(
        full_name="Billing Receptionist",
        username="billing.receptionist",
        password_hash=hash_password(password),
        role_id=roles["Receptionist"].id,
        is_active=True,
    )

    doctor = User(
        full_name="Billing Doctor",
        username="billing.doctor",
        password_hash=hash_password(password),
        role_id=roles["Doctor"].id,
        is_active=True,
    )

    db.add_all([admin, receptionist, doctor])
    db.flush()

    doctor_profile = DoctorProfile(
        user_id=doctor.id,
        consultation_fee=Decimal("500.00"),
    )

    patient = Patient(
        patient_id="PAT-BILL-001",
        patient_name="Billing Test Patient",
        phone="03001234567",
    )

    db.add_all([doctor_profile, patient])
    db.flush()

    visit = Visit(
        visit_id="VIS-BILL-001",
        patient_id=patient.id,
        doctor_id=doctor.id,
        status="With Doctor",
        priority="Normal",
    )

    db.add(visit)
    db.flush()

    return {
        "admin": admin,
        "receptionist": receptionist,
        "doctor": doctor,
        "patient": patient,
        "visit": visit,
        "password": password,
    }


def login_billing_user(client, username, password):
    response = client.post(
        "/api/v1/auth/login",
        json={
            "username": username,
            "password": password,
        },
    )

    assert response.status_code == 200
    return response.json()["csrf_token"]


def test_create_invoice_includes_doctor_consultation_fee(
    client,
    db,
    billing_setup,
):
    csrf_token = login_billing_user(
        client,
        billing_setup["receptionist"].username,
        billing_setup["password"],
    )

    response = client.post(
        "/api/v1/billing/invoices",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "visit_business_id": billing_setup["visit"].visit_id,
        },
    )

    assert response.status_code == 201

    data = response.json()

    assert data["invoice_number"].startswith("INV-")
    assert data["visit_id"] == billing_setup["visit"].id
    assert data["patient_id"] == billing_setup["patient"].id
    assert Decimal(data["subtotal"]) == Decimal("500.00")
    assert Decimal(data["discount_amount"]) == Decimal("0.00")
    assert Decimal(data["total_amount"]) == Decimal("500.00")
    assert Decimal(data["amount_paid"]) == Decimal("0.00")
    assert Decimal(data["outstanding_balance"]) == Decimal("500.00")
    assert data["status"] == "Unpaid"

    assert len(data["items"]) == 1
    assert data["items"][0]["description"] == "Doctor consultation fee"
    assert Decimal(data["items"][0]["unit_price"]) == Decimal("500.00")
    assert Decimal(data["items"][0]["line_total"]) == Decimal("500.00")
    
    audit_entry = (
        db.query(AuditLog)
        .filter_by(
            action="billing.invoice_created",
            entity_type="invoice",
            entity_id=str(data["id"]),
        )
        .one()
    )

    assert audit_entry.actor_user_id == billing_setup["receptionist"].id
    assert audit_entry.actor_username == billing_setup["receptionist"].username
    assert audit_entry.actor_role == "Receptionist"

    assert audit_entry.details["invoice_number"] == data["invoice_number"]
    assert audit_entry.details["visit_id"] == billing_setup["visit"].visit_id
    assert audit_entry.details["status"] == "Unpaid"

    # Audit metadata must not contain financial or patient-sensitive details.
    assert "amount" not in audit_entry.details
    assert "total_amount" not in audit_entry.details
    assert "patient_name" not in audit_entry.details


def test_create_invoice_with_additional_items_and_discount(
    client,
    billing_setup,
):
    csrf_token = login_billing_user(
        client,
        billing_setup["receptionist"].username,
        billing_setup["password"],
    )

    response = client.post(
        "/api/v1/billing/invoices",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "visit_business_id": billing_setup["visit"].visit_id,
            "items": [
                {
                    "description": "Blood Test",
                    "quantity": "2.00",
                    "unit_price": "150.00",
                }
            ],
            "discount_amount": "50.00",
            "notes": "Billing workflow test",
        },
    )

    assert response.status_code == 201

    data = response.json()

    # Consultation: 500 + Blood Test: 300 = 800
    assert Decimal(data["subtotal"]) == Decimal("800.00")
    assert Decimal(data["discount_amount"]) == Decimal("50.00")
    assert Decimal(data["total_amount"]) == Decimal("750.00")
    assert len(data["items"]) == 2


def test_invoice_supports_partial_and_full_payments(
    client,
    db,
    billing_setup,
):
    csrf_token = login_billing_user(
        client,
        billing_setup["receptionist"].username,
        billing_setup["password"],
    )

    invoice_response = client.post(
        "/api/v1/billing/invoices",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "visit_business_id": billing_setup["visit"].visit_id,
        },
    )

    assert invoice_response.status_code == 201
    invoice_number = invoice_response.json()["invoice_number"]

    first_payment = client.post(
        f"/api/v1/billing/invoices/{invoice_number}/payments",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "amount": "200.00",
            "payment_method": "Cash",
        },
    )

    assert first_payment.status_code == 201

    first_data = first_payment.json()

    assert Decimal(first_data["amount_paid"]) == Decimal("200.00")
    assert Decimal(first_data["outstanding_balance"]) == Decimal("300.00")
    assert first_data["status"] == "Partially Paid"
    assert len(first_data["payments"]) == 1

    second_payment = client.post(
        f"/api/v1/billing/invoices/{invoice_number}/payments",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "amount": "300.00",
            "payment_method": "Card",
            "reference_number": "CARD-BILL-001",
        },
    )

    assert second_payment.status_code == 201

    second_data = second_payment.json()

    assert Decimal(second_data["amount_paid"]) == Decimal("500.00")
    assert Decimal(second_data["outstanding_balance"]) == Decimal("0.00")
    assert second_data["status"] == "Paid"
    assert len(second_data["payments"]) == 2
    
    payment_audit_entries = (
        db.query(AuditLog)
        .filter_by(
            action="billing.payment_received",
            entity_type="invoice",
        )
        .all()
    )

    payment_audit_entries = [
        entry
        for entry in payment_audit_entries
        if entry.details.get("invoice_number") == invoice_number
    ]

    assert len(payment_audit_entries) == 2

    payment_audit_entries.sort(
        key=lambda entry: entry.details["payment_id"]
    )

    first_audit, second_audit = payment_audit_entries

    for entry in payment_audit_entries:
        assert entry.actor_user_id == billing_setup["receptionist"].id
        assert entry.actor_username == billing_setup["receptionist"].username
        assert entry.entity_id is not None
        assert entry.details["invoice_number"] == invoice_number
        assert "amount" not in entry.details
        assert "reference_number" not in entry.details
        assert "notes" not in entry.details

    assert first_audit.details["from_status"] == "Unpaid"
    assert first_audit.details["to_status"] == "Partially Paid"
    assert first_audit.details["payment_method"] == "Cash"

    assert second_audit.details["from_status"] == "Partially Paid"
    assert second_audit.details["to_status"] == "Paid"
    assert second_audit.details["payment_method"] == "Card"


def test_payment_cannot_exceed_outstanding_balance(
    client,
    billing_setup,
):
    csrf_token = login_billing_user(
        client,
        billing_setup["receptionist"].username,
        billing_setup["password"],
    )

    invoice_response = client.post(
        "/api/v1/billing/invoices",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "visit_business_id": billing_setup["visit"].visit_id,
        },
    )

    assert invoice_response.status_code == 201
    invoice_number = invoice_response.json()["invoice_number"]

    payment_response = client.post(
        f"/api/v1/billing/invoices/{invoice_number}/payments",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "amount": "600.00",
            "payment_method": "Cash",
        },
    )

    assert payment_response.status_code == 422

    # Verify that the rejected payment was not recorded.
    invoice_detail = client.get(
        f"/api/v1/billing/invoices/{invoice_number}",
    )

    assert invoice_detail.status_code == 200

    data = invoice_detail.json()

    assert Decimal(data["amount_paid"]) == Decimal("0.00")
    assert Decimal(data["outstanding_balance"]) == Decimal("500.00")
    assert data["status"] == "Unpaid"
    assert data["payments"] == []
