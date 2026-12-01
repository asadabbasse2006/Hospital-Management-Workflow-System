
from decimal import Decimal

import pytest

from app.core.rate_limit import limiter

from app.modules.audit.models import AuditLog

from app.modules.pharmacy.prescriptions import service as prescription_service

from app.db.models import (
    Consultation,
    DoctorProfile,
    Medicine,
    MedicineCategory,
    Patient,
    Prescription,
    PrescriptionItem,
    Role,
    User,
)
from app.modules.auth.security import hash_password
from app.modules.patients.schemas import CreateVisitRequest
from app.modules.patients.service import (
    create_visit_for_existing_patient,
    transition_visit,
)


@pytest.fixture(autouse=True)
def reset_rate_limit_storage():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def prescription_setup(db):
    roles = {}
    for role_name in ["Doctor", "Receptionist", "Admin"]:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role
    db.flush()

    doctor_one = User(
        full_name="Dr. Prescription Alpha",
        username="prescription.dr.alpha",
        password_hash=hash_password("DoctorPass!1"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )
    doctor_two = User(
        full_name="Dr. Prescription Beta",
        username="prescription.dr.beta",
        password_hash=hash_password("DoctorPass!2"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )
    receptionist = User(
        full_name="Prescription Receptionist",
        username="prescription.receptionist",
        password_hash=hash_password("RecepPass!1"),
        role_id=roles["Receptionist"].id,
        is_active=True,
    )
    admin = User(
        full_name="Prescription Admin",
        username="prescription.admin",
        password_hash=hash_password("AdminPass!1"),
        role_id=roles["Admin"].id,
        is_active=True,
    )

    db.add_all([doctor_one, doctor_two, receptionist, admin])
    db.flush()

    db.add_all([
        DoctorProfile(user_id=doctor_one.id, consultation_fee=1000),
        DoctorProfile(user_id=doctor_two.id, consultation_fee=1500),
    ])

    patient = Patient(
        patient_id="PAT-RX-001",
        patient_name="Prescription Patient",
        phone="+923001234567",
        address="Lahore",
    )
    db.add(patient)
    db.flush()

    visit_result = create_visit_for_existing_patient(
        db,
        patient.patient_id,
        CreateVisitRequest(
            doctor_id=doctor_one.id,
            priority="Normal",
        ),
        receptionist.id,
    )

    visit_business_id = visit_result.visit.visit_id

    transition_visit(
        db,
        visit_business_id,
        "With Doctor",
        "Receptionist",
        receptionist.id,
        "Patient handed over to doctor",
    )

    category = MedicineCategory(
        name="Prescription Test Category",
        description="Category used for prescription tests",
        is_active=True,
    )
    db.add(category)
    db.flush()

    medicine = Medicine(
        medicine_code="RX-TEST-001",
        generic_name="Paracetamol",
        brand_name="Test Panadol",
        category_id=category.id,
        strength="500 mg",
        dosage_form="Tablet",
        manufacturer="Test Manufacturer",
        unit_of_measure="tablet",
        selling_price=Decimal("10.00"),
        reorder_level=10,
        requires_prescription=True,
        is_active=True,
    )
    inactive_medicine = Medicine(
        medicine_code="RX-TEST-002",
        generic_name="Inactive Medicine",
        category_id=category.id,
        strength="250 mg",
        dosage_form="Tablet",
        manufacturer="Test Manufacturer",
        unit_of_measure="tablet",
        selling_price=Decimal("5.00"),
        reorder_level=5,
        requires_prescription=True,
        is_active=False,
    )
    db.add_all([medicine, inactive_medicine])
    db.flush()

    return {
        "doctor_one": doctor_one,
        "doctor_two": doctor_two,
        "receptionist": receptionist,
        "admin": admin,
        "patient": patient,
        "visit_business_id": visit_business_id,
        "medicine": medicine,
        "inactive_medicine": inactive_medicine,
    }


def login_helper(client, username, password):
    response = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200, response.text
    return response.json()["csrf_token"]


def create_completed_consultation(
    client,
    csrf,
    visit_business_id,
):
    url = f"/api/v1/consultations/visits/{visit_business_id}"

    create_response = client.post(
        url,
        headers={"X-CSRF-Token": csrf},
        json={
            "chief_complaint": "Prescription test complaint",
            "diagnosis": "Test diagnosis",
            "treatment_plan": "Test treatment plan",
        },
    )
    assert create_response.status_code == 201, create_response.text

    consultation_id = create_response.json()["id"]

    complete_response = client.post(
        f"{url}/complete",
        headers={"X-CSRF-Token": csrf},
    )
    assert complete_response.status_code == 200, complete_response.text
    assert complete_response.json()["status"] == "Completed"

    return consultation_id


def create_prescription(
    client,
    csrf,
    consultation_id,
):
    return client.post(
        "/api/v1/pharmacy/prescriptions/",
        headers={"X-CSRF-Token": csrf},
        json={
            "consultation_id": consultation_id,
            "notes": "Prescription test notes",
        },
    )


def add_medicine_item(
    client,
    csrf,
    prescription_id,
    medicine_id,
):
    return client.post(
        f"/api/v1/pharmacy/prescriptions/{prescription_id}/items",
        headers={"X-CSRF-Token": csrf},
        json={
            "medicine_id": medicine_id,
            "dosage": "1 tablet",
            "route": "Oral",
            "frequency": "Twice daily",
            "duration_days": 5,
            "quantity": "10.000",
            "instructions": "Take after meals",
        },
    )
    
def get_prescription_audit(db, action, prescription_id):
    return (
        db.query(AuditLog)
        .filter(
            AuditLog.action == action,
            AuditLog.entity_type == "prescription",
            AuditLog.entity_id == str(prescription_id),
        )
        .one()
    )


def test_prescription_routes_registered_in_openapi():
    from app.main import app

    paths = app.openapi()["paths"]

    base_path = "/api/v1/pharmacy/prescriptions/"
    detail_path = (
        "/api/v1/pharmacy/prescriptions/{prescription_id}"
    )
    items_path = (
        "/api/v1/pharmacy/prescriptions/{prescription_id}/items"
    )
    item_detail_path = (
        "/api/v1/pharmacy/prescriptions/"
        "{prescription_id}/items/{item_id}"
    )
    issue_path = (
        "/api/v1/pharmacy/prescriptions/{prescription_id}/issue"
    )

    assert base_path in paths
    assert {"get", "post"}.issubset(paths[base_path].keys())
    assert {"get", "patch"}.issubset(paths[detail_path].keys())
    assert "post" in paths[items_path]
    assert "delete" in paths[item_detail_path]
    assert "post" in paths[issue_path]


def test_doctor_can_create_prescription_for_completed_consultation(
    client,
    db,
    prescription_setup,
):
    setup = prescription_setup
    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    response = create_prescription(
        client,
        csrf,
        consultation_id,
    )

    assert response.status_code == 201, response.text
    data = response.json()

    assert data["consultation_id"] == consultation_id
    assert data["status"] == "Draft"
    assert data["notes"] == "Prescription test notes"
    assert data["issued_by_user_id"] is None
    assert data["issued_at"] is None
    assert data["items"] == []
    assert data["prescription_number"].startswith("RX-")

    prescription = db.query(Prescription).filter_by(
        id=data["id"]
    ).one()

    assert prescription.status == "Draft"
    
    audit_entry = get_prescription_audit(
        db,
        "pharmacy.prescription_created",
        prescription.id,
    )

    assert audit_entry.actor_user_id == setup["doctor_one"].id
    assert audit_entry.actor_username == setup["doctor_one"].username
    assert audit_entry.entity_id == str(prescription.id)
    assert audit_entry.details["consultation_id"] == consultation_id
    assert audit_entry.details["status"] == "Draft"

    assert "notes" not in audit_entry.details
    
    
def test_prescription_creation_rolls_back_if_audit_fails(
    client,
    db,
    prescription_setup,
    monkeypatch,
):
    setup = prescription_setup

    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    def fail_audit(*args, **kwargs):
        raise RuntimeError("Simulated audit failure")

    monkeypatch.setattr(
        prescription_service.audit,
        "record",
        fail_audit,
    )

    with pytest.raises(
        RuntimeError,
        match="Simulated audit failure",
    ):
        create_prescription(
            client,
            csrf,
            consultation_id,
        )

    db.expire_all()

    saved_prescription = (
        db.query(Prescription)
        .filter_by(consultation_id=consultation_id)
        .first()
    )

    assert saved_prescription is None

    audit_entries = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "pharmacy.prescription_created",
            AuditLog.details["consultation_id"].as_integer()
            == consultation_id,
        )
        .all()
    )

    assert audit_entries == []


def test_prescription_rejected_for_incomplete_consultation(
    client,
    prescription_setup,
):
    setup = prescription_setup
    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    create_response = client.post(
        f"/api/v1/consultations/visits/{setup['visit_business_id']}",
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Incomplete consultation"},
    )
    assert create_response.status_code == 201, create_response.text

    consultation_id = create_response.json()["id"]

    response = create_prescription(
        client,
        csrf,
        consultation_id,
    )

    assert response.status_code == 409


def test_duplicate_prescription_for_consultation_rejected(
    client,
    prescription_setup,
):
    setup = prescription_setup
    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    first_response = create_prescription(
        client,
        csrf,
        consultation_id,
    )
    assert first_response.status_code == 201, first_response.text

    second_response = create_prescription(
        client,
        csrf,
        consultation_id,
    )

    assert second_response.status_code == 409


def test_doctor_cannot_create_prescription_for_another_doctor(
    client,
    prescription_setup,
):
    setup = prescription_setup

    csrf_one = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf_one,
        setup["visit_business_id"],
    )

    csrf_two = login_helper(
        client,
        "prescription.dr.beta",
        "DoctorPass!2",
    )

    response = create_prescription(
        client,
        csrf_two,
        consultation_id,
    )

    assert response.status_code == 404


def test_doctor_can_add_and_remove_prescription_item(
    client,
    db,
    prescription_setup,
):
    setup = prescription_setup
    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    prescription_response = create_prescription(
        client,
        csrf,
        consultation_id,
    )
    assert prescription_response.status_code == 201

    prescription_id = prescription_response.json()["id"]

    item_response = add_medicine_item(
        client,
        csrf,
        prescription_id,
        setup["medicine"].id,
    )

    assert item_response.status_code == 201, item_response.text
    item = item_response.json()

    assert item["medicine_id"] == setup["medicine"].id
    assert item["unit_of_measure"] == "tablet"
    assert item["dosage"] == "1 tablet"
    assert item["frequency"] == "Twice daily"
    assert item["quantity"] == "10.000"
    assert Decimal(item["dispensed_quantity"]) == Decimal("0.000")

    delete_response = client.delete(
        f"/api/v1/pharmacy/prescriptions/"
        f"{prescription_id}/items/{item['id']}",
        headers={"X-CSRF-Token": csrf},
    )
    print("DELETE response:", delete_response.status_code, delete_response.text)
    assert delete_response.status_code == 204

    db.expire_all()

    assert db.query(PrescriptionItem).filter_by(
        id=item["id"]
    ).first() is None


def test_inactive_medicine_cannot_be_added(
    client,
    prescription_setup,
):
    setup = prescription_setup
    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    prescription_response = create_prescription(
        client,
        csrf,
        consultation_id,
    )
    assert prescription_response.status_code == 201

    response = add_medicine_item(
        client,
        csrf,
        prescription_response.json()["id"],
        setup["inactive_medicine"].id,
    )

    assert response.status_code == 404


def test_doctor_can_update_draft_prescription_notes(
    client,
    db,
    prescription_setup,
):
    setup = prescription_setup
    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    prescription_response = create_prescription(
        client,
        csrf,
        consultation_id,
    )
    assert prescription_response.status_code == 201

    prescription_id = prescription_response.json()["id"]

    update_response = client.patch(
        f"/api/v1/pharmacy/prescriptions/{prescription_id}",
        headers={"X-CSRF-Token": csrf},
        json={"notes": "Updated prescription notes"},
    )

    assert update_response.status_code == 200, update_response.text
    assert update_response.json()["notes"] == "Updated prescription notes"
    
    audit_entry = get_prescription_audit(
        db,
        "pharmacy.prescription_updated",
        prescription_id,
    )

    assert audit_entry.actor_user_id == setup["doctor_one"].id
    assert audit_entry.details["updated_fields"] == ["notes"]
    assert audit_entry.details["status"] == "Draft"
    assert "Updated prescription notes" not in str(audit_entry.details)


def test_empty_prescription_cannot_be_issued(
    client,
    prescription_setup,
):
    setup = prescription_setup
    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    prescription_response = create_prescription(
        client,
        csrf,
        consultation_id,
    )
    assert prescription_response.status_code == 201

    prescription_id = prescription_response.json()["id"]

    response = client.post(
        f"/api/v1/pharmacy/prescriptions/{prescription_id}/issue",
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 409


def test_doctor_can_issue_prescription(
    client,
    db,
    prescription_setup,
):
    setup = prescription_setup
    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    prescription_response = create_prescription(
        client,
        csrf,
        consultation_id,
    )
    assert prescription_response.status_code == 201

    prescription_id = prescription_response.json()["id"]

    item_response = add_medicine_item(
        client,
        csrf,
        prescription_id,
        setup["medicine"].id,
    )
    assert item_response.status_code == 201, item_response.text

    issue_response = client.post(
        f"/api/v1/pharmacy/prescriptions/{prescription_id}/issue",
        headers={"X-CSRF-Token": csrf},
    )

    assert issue_response.status_code == 200, issue_response.text

    issued = issue_response.json()

    assert issued["status"] == "Issued"
    assert issued["issued_by_user_id"] == setup["doctor_one"].id
    assert issued["issued_at"] is not None
    assert len(issued["items"]) == 1

    db.expire_all()

    prescription = db.query(Prescription).filter_by(
        id=prescription_id
    ).one()

    assert prescription.status == "Issued"
    assert prescription.issued_by_user_id == setup["doctor_one"].id


def test_issued_prescription_cannot_be_modified(
    client,
    prescription_setup,
):
    setup = prescription_setup
    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    prescription_response = create_prescription(
        client,
        csrf,
        consultation_id,
    )
    assert prescription_response.status_code == 201

    prescription_id = prescription_response.json()["id"]

    item_response = add_medicine_item(
        client,
        csrf,
        prescription_id,
        setup["medicine"].id,
    )
    assert item_response.status_code == 201

    issue_response = client.post(
        f"/api/v1/pharmacy/prescriptions/{prescription_id}/issue",
        headers={"X-CSRF-Token": csrf},
    )
    assert issue_response.status_code == 200

    update_response = client.patch(
        f"/api/v1/pharmacy/prescriptions/{prescription_id}",
        headers={"X-CSRF-Token": csrf},
        json={"notes": "Attempt to change issued prescription"},
    )

    assert update_response.status_code == 409


def test_non_doctor_cannot_access_prescription_endpoints(
    client,
    prescription_setup,
):
    setup = prescription_setup

    doctor_csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        doctor_csrf,
        setup["visit_business_id"],
    )

    prescription_response = create_prescription(
        client,
        doctor_csrf,
        consultation_id,
    )
    assert prescription_response.status_code == 201

    receptionist_csrf = login_helper(
        client,
        "prescription.receptionist",
        "RecepPass!1",
    )

    response = client.get(
        f"/api/v1/pharmacy/prescriptions/"
        f"{prescription_response.json()['id']}",
    )

    assert response.status_code == 403


def test_prescription_creation_requires_csrf(
    client,
    prescription_setup,
):
    setup = prescription_setup

    csrf = login_helper(
        client,
        "prescription.dr.alpha",
        "DoctorPass!1",
    )

    consultation_id = create_completed_consultation(
        client,
        csrf,
        setup["visit_business_id"],
    )

    response = client.post(
        "/api/v1/pharmacy/prescriptions/",
        json={"consultation_id": consultation_id},
    )

    assert response.status_code == 403
