
from datetime import date, timedelta
from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.db.models import Dispensing
from app.modules.audit.models import AuditLog

from app.db.models import (
    Consultation,
    DoctorProfile,
    Medicine,
    MedicineCategory,
    Patient,
    Prescription,
    PrescriptionItem,
    Role,
    StockBatch,
    StockMovement,
    User,
)
from app.modules.auth.security import hash_password
from app.modules.patients.schemas import CreateVisitRequest
from app.modules.patients.service import (
    create_visit_for_existing_patient,
    transition_visit,
)
from app.modules.pharmacy.dispensing import service
from app.modules.pharmacy.dispensing.schemas import (
    DispensingCreate,
    DispensingItemCreate,
)
from tests.conftest import db


@pytest.fixture
def dispensing_setup(db):
    roles = {}
    for name in ["Doctor", "Receptionist", "Pharmacy Assistant"]:
        role = Role(name=name)
        db.add(role)
        roles[name] = role
    db.flush()

    doctor = User(
        full_name="Dispensing Test Doctor",
        username="dispensing.doctor",
        password_hash=hash_password("DoctorPass!1"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )
    receptionist = User(
        full_name="Dispensing Test Receptionist",
        username="dispensing.receptionist",
        password_hash=hash_password("RecepPass!1"),
        role_id=roles["Receptionist"].id,
        is_active=True,
    )
    pharmacist = User(
        full_name="Dispensing Test Pharmacist",
        username="dispensing.pharmacist",
        password_hash=hash_password("PharmacyPass!1"),
        role_id=roles["Pharmacy Assistant"].id,
        is_active=True,
    )

    db.add_all([doctor, receptionist, pharmacist])
    db.flush()

    db.add(
        DoctorProfile(
            user_id=doctor.id,
            consultation_fee=Decimal("1000.00"),
        )
    )

    patient = Patient(
        patient_id="PAT-DISP-001",
        patient_name="Dispensing Test Patient",
        phone="+923001234567",
        address="Lahore",
    )
    db.add(patient)
    db.flush()

    visit = create_visit_for_existing_patient(
        db,
        patient.patient_id,
        CreateVisitRequest(
            doctor_id=doctor.id,
            priority="Normal",
        ),
        receptionist.id,
    )

    visit_business_id = visit.visit.visit_id

    transition_visit(
        db,
        visit_business_id,
        "With Doctor",
        "Receptionist",
        receptionist.id,
        "Patient handed over to doctor",
    )

    category = MedicineCategory(
        name="Dispensing Test Category",
        is_active=True,
    )
    db.add(category)
    db.flush()

    medicine = Medicine(
        medicine_code="MED-DISP-001",
        generic_name="Dispensing Test Medicine",
        category_id=category.id,
        strength="500 mg",
        dosage_form="Tablet",
        unit_of_measure="tablet",
        selling_price=Decimal("10.00"),
        reorder_level=5,
        requires_prescription=True,
        is_active=True,
    )
    db.add(medicine)
    db.flush()

    return {
        "doctor": doctor,
        "receptionist": receptionist,
        "pharmacist": pharmacist,
        "patient": patient,
        "visit_business_id": visit_business_id,
        "medicine": medicine,
    }


def login_helper(client, username, password):
    response = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200, response.text
    return response.json()["csrf_token"]


def create_issued_prescription(
    client,
    setup,
    quantity="10.000",
):
    csrf = login_helper(
        client,
        "dispensing.doctor",
        "DoctorPass!1",
    )

    visit_url = (
        f"/api/v1/consultations/visits/"
        f"{setup['visit_business_id']}"
    )

    consultation_response = client.post(
        visit_url,
        headers={"X-CSRF-Token": csrf},
        json={
            "chief_complaint": "Dispensing test",
            "diagnosis": "Test diagnosis",
            "treatment_plan": "Test treatment",
        },
    )
    assert consultation_response.status_code == 201, (
        consultation_response.text
    )

    consultation_id = consultation_response.json()["id"]

    complete_response = client.post(
        f"{visit_url}/complete",
        headers={"X-CSRF-Token": csrf},
    )
    assert complete_response.status_code == 200, (
        complete_response.text
    )

    prescription_response = client.post(
        "/api/v1/pharmacy/prescriptions/",
        headers={"X-CSRF-Token": csrf},
        json={
            "consultation_id": consultation_id,
            "notes": "Dispensing test prescription",
        },
    )
    assert prescription_response.status_code == 201, (
        prescription_response.text
    )

    prescription_id = prescription_response.json()["id"]

    item_response = client.post(
        f"/api/v1/pharmacy/prescriptions/"
        f"{prescription_id}/items",
        headers={"X-CSRF-Token": csrf},
        json={
            "medicine_id": setup["medicine"].id,
            "dosage": "1 tablet",
            "route": "Oral",
            "frequency": "Twice daily",
            "duration_days": 5,
            "quantity": quantity,
            "instructions": "Take after meals",
        },
    )
    assert item_response.status_code == 201, item_response.text

    prescription_item_id = item_response.json()["id"]

    issue_response = client.post(
        f"/api/v1/pharmacy/prescriptions/"
        f"{prescription_id}/issue",
        headers={"X-CSRF-Token": csrf},
    )
    assert issue_response.status_code == 200, issue_response.text

    return {
        "prescription_id": prescription_id,
        "prescription_item_id": prescription_item_id,
    }


def add_stock_batch(
    db,
    setup,
    batch_number,
    quantity,
    expiry_date,
):
    batch = StockBatch(
        medicine_id=setup["medicine"].id,
        batch_number=batch_number,
        expiry_date=expiry_date,
        received_quantity=Decimal(quantity),
        available_quantity=Decimal(quantity),
        purchase_cost=Decimal("5.00"),
        received_by_user_id=setup["pharmacist"].id,
    )
    db.add(batch)
    db.flush()
    return batch


def make_dispensing_payload(
    prescription_id,
    prescription_item_id,
    quantity,
):
    return DispensingCreate(
        prescription_id=prescription_id,
        items=[
            DispensingItemCreate(
                prescription_item_id=prescription_item_id,
                quantity=Decimal(quantity),
            )
        ],
        notes="Dispensing workflow test",
    )


def test_successful_full_dispensing(
    client,
    db,
    dispensing_setup,
):
    setup = dispensing_setup

    prescription = create_issued_prescription(client, setup)

    batch = add_stock_batch(
        db,
        setup,
        "DISP-BATCH-001",
        "10.000",
        date.today() + timedelta(days=180),
    )

    result = service.create_dispensing(
        db=db,
        payload=make_dispensing_payload(
            prescription["prescription_id"],
            prescription["prescription_item_id"],
            "10.000",
        ),
        current_user=setup["pharmacist"],
    )

    db.expire_all()

    saved_batch = db.get(StockBatch, batch.id)
    saved_item = db.get(
        PrescriptionItem,
        prescription["prescription_item_id"],
    )
    saved_prescription = db.get(
        Prescription,
        prescription["prescription_id"],
    )

    movement = db.scalar(
        select(StockMovement).where(
            StockMovement.stock_batch_id == batch.id,
            StockMovement.movement_type == "Dispense",
        )
    )

    assert result.dispensing_number.startswith("DSP-")
    assert len(result.items) == 1

    assert saved_batch.available_quantity == Decimal("0.000")
    assert saved_item.dispensed_quantity == Decimal("10.000")
    assert saved_prescription.status == "Completed"

    assert movement is not None
    assert movement.quantity_change == Decimal("-10.000")
    assert movement.performed_by_user_id == setup["pharmacist"].id
    
    audit_entry = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "pharmacy.dispensing_created",
            AuditLog.entity_type == "dispensing",
            AuditLog.entity_id == str(result.id),
        )
        .one()
    )

    assert audit_entry.actor_user_id == setup["pharmacist"].id
    assert audit_entry.actor_username == setup["pharmacist"].username
    assert audit_entry.details["dispensing_number"] == (
        result.dispensing_number
    )
    assert audit_entry.details["prescription_id"] == (
        prescription["prescription_id"]
    )
    assert audit_entry.details["status"] == "Completed"
    assert audit_entry.details["item_count"] == 1

    assert "notes" not in audit_entry.details
    assert "patient_name" not in audit_entry.details


def test_dispensing_rolls_back_if_audit_fails(
    client,
    db,
    dispensing_setup,
    monkeypatch,
):
    setup = dispensing_setup

    prescription = create_issued_prescription(client, setup)

    batch = add_stock_batch(
        db,
        setup,
        "DISP-BATCH-AUDIT-FAIL",
        "10.000",
        date.today() + timedelta(days=180),
    )

    batch_id = batch.id
    prescription_id = prescription["prescription_id"]
    prescription_item_id = prescription["prescription_item_id"]
    
    # Persist the initial stock before testing transaction rollback.
    db.commit()

    def fail_audit(*args, **kwargs):
        raise RuntimeError("Simulated audit failure")

    monkeypatch.setattr(
        service.audit,
        "record",
        fail_audit,
    )

    with pytest.raises(
        RuntimeError,
        match="Simulated audit failure",
    ):
        service.create_dispensing(
            db=db,
            payload=make_dispensing_payload(
                prescription_id,
                prescription_item_id,
                "5.000",
            ),
            current_user=setup["pharmacist"],
        )

    db.expire_all()

    saved_batch = db.get(StockBatch, batch_id)
    saved_item = db.get(PrescriptionItem, prescription_item_id)
    saved_prescription = db.get(Prescription, prescription_id)

    assert saved_batch.available_quantity == Decimal("10.000")
    assert saved_item.dispensed_quantity == Decimal("0.000")
    assert saved_prescription.status == "Issued"

    dispensing_records = db.execute(
        select(Dispensing)
    ).scalars().all()

    assert dispensing_records == []

    dispensing_movements = db.execute(
        select(StockMovement).where(
            StockMovement.movement_type == "Dispense",
            StockMovement.stock_batch_id == batch_id,
        )
    ).scalars().all()

    assert dispensing_movements == []

    audit_entries = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "pharmacy.dispensing_created",
        )
        .all()
    )

    assert audit_entries == []

def test_partial_dispensing_updates_prescription_status(
    client,
    db,
    dispensing_setup,
):
    setup = dispensing_setup

    prescription = create_issued_prescription(client, setup)

    batch = add_stock_batch(
        db,
        setup,
        "DISP-BATCH-002",
        "10.000",
        date.today() + timedelta(days=180),
    )

    result = service.create_dispensing(
        db=db,
        payload=make_dispensing_payload(
            prescription["prescription_id"],
            prescription["prescription_item_id"],
            "4.000",
        ),
        current_user=setup["pharmacist"],
    )

    db.expire_all()

    saved_batch = db.get(StockBatch, batch.id)
    saved_item = db.get(
        PrescriptionItem,
        prescription["prescription_item_id"],
    )
    saved_prescription = db.get(
        Prescription,
        prescription["prescription_id"],
    )

    assert result.items[0].quantity == Decimal("4.000")
    assert saved_batch.available_quantity == Decimal("6.000")
    assert saved_item.dispensed_quantity == Decimal("4.000")
    assert saved_prescription.status == "Partially Dispensed"
    
    audit_entry = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "pharmacy.dispensing_created",
            AuditLog.entity_type == "dispensing",
            AuditLog.entity_id == str(result.id),
        )
        .one()
    )

    assert audit_entry.actor_user_id == setup["pharmacist"].id
    assert audit_entry.details["status"] == "Partially Dispensed"


def test_fefo_allocation_uses_earliest_expiry_first(
    client,
    db,
    dispensing_setup,
):
    setup = dispensing_setup

    prescription = create_issued_prescription(client, setup)

    later_batch = add_stock_batch(
        db,
        setup,
        "DISP-BATCH-LATER",
        "10.000",
        date.today() + timedelta(days=300),
    )

    earlier_batch = add_stock_batch(
        db,
        setup,
        "DISP-BATCH-EARLIER",
        "5.000",
        date.today() + timedelta(days=90),
    )

    result = service.create_dispensing(
        db=db,
        payload=make_dispensing_payload(
            prescription["prescription_id"],
            prescription["prescription_item_id"],
            "8.000",
        ),
        current_user=setup["pharmacist"],
    )

    db.expire_all()

    saved_earlier = db.get(StockBatch, earlier_batch.id)
    saved_later = db.get(StockBatch, later_batch.id)

    assert saved_earlier.available_quantity == Decimal("0.000")
    assert saved_later.available_quantity == Decimal("7.000")

    allocations = {
        item.stock_batch_id: item.quantity
        for item in result.items
    }

    assert allocations[earlier_batch.id] == Decimal("5.000")
    assert allocations[later_batch.id] == Decimal("3.000")


def test_insufficient_stock_rolls_back_dispensing(
    client,
    db,
    dispensing_setup,
):
    setup = dispensing_setup

    prescription = create_issued_prescription(client, setup)

    batch = add_stock_batch(
        db,
        setup,
        "DISP-BATCH-INSUFFICIENT",
        "5.000",
        date.today() + timedelta(days=180),
    )

    db.commit()

    with pytest.raises(HTTPException) as exc:
        service.create_dispensing(
            db=db,
            payload=make_dispensing_payload(
                prescription["prescription_id"],
                prescription["prescription_item_id"],
                "10.000",
            ),
            current_user=setup["pharmacist"],
        )

    assert exc.value.status_code == 409

    db.expire_all()

    saved_batch = db.get(StockBatch, batch.id)
    saved_item = db.get(
        PrescriptionItem,
        prescription["prescription_item_id"],
    )
    saved_prescription = db.get(
        Prescription,
        prescription["prescription_id"],
    )

    assert saved_batch.available_quantity == Decimal("5.000")
    assert saved_item.dispensed_quantity == Decimal("0.000")
    assert saved_prescription.status == "Issued"

    dispensings = db.execute(
        select(
            __import__(
                "app.db.models",
                fromlist=["Dispensing"],
            ).Dispensing
        )
    ).scalars().all()

    assert dispensings == []


def test_expired_stock_is_not_used(
    client,
    db,
    dispensing_setup,
):
    setup = dispensing_setup

    prescription = create_issued_prescription(client, setup)

    expired_batch = add_stock_batch(
        db,
        setup,
        "DISP-BATCH-EXPIRED",
        "10.000",
        date.today() - timedelta(days=1),
    )

    db.commit()

    with pytest.raises(HTTPException) as exc:
        service.create_dispensing(
            db=db,
            payload=make_dispensing_payload(
                prescription["prescription_id"],
                prescription["prescription_item_id"],
                "5.000",
            ),
            current_user=setup["pharmacist"],
        )

    assert exc.value.status_code == 409

    db.expire_all()

    assert (
        db.get(StockBatch, expired_batch.id).available_quantity
        == Decimal("10.000")
    )
