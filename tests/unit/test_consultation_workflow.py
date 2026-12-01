
import pytest

from app.core.rate_limit import limiter
from app.db.models import (
    Consultation,
    DoctorProfile,
    Patient,
    Role,
    User,
    Visit,
    VisitStatusHistory,
)

from app.modules.audit.models import AuditLog
from app.main import app
from app.modules.auth.security import hash_password
from app.modules.patients.schemas import CreateVisitRequest
from app.modules.patients.service import (
    create_visit_for_existing_patient,
    transition_visit,
)


@pytest.fixture(autouse=True)
def reset_rate_limit_storage():
    """Isolate rate-limit storage between tests."""
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def consultation_setup(db):
    roles = {}
    for role_name in ["Admin", "Receptionist", "Doctor"]:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role
    db.flush()

    doctor_one = User(
        full_name="Dr. Alpha",
        username="consult.dr.alpha",
        password_hash=hash_password("DoctorPass!1"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )
    doctor_two = User(
        full_name="Dr. Beta",
        username="consult.dr.beta",
        password_hash=hash_password("DoctorPass!2"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )
    receptionist = User(
        full_name="Recep Alpha",
        username="consult.recep",
        password_hash=hash_password("RecepPass!1"),
        role_id=roles["Receptionist"].id,
        is_active=True,
    )
    admin = User(
        full_name="Admin Boss",
        username="consult.admin",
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
        patient_id="PAT-CON-001",
        patient_name="Consultation Patient",
        phone="+923001112233",
        address="Lahore",
    )
    db.add(patient)
    db.flush()

    # Create the Visit through the existing patient workflow.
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

    # Move the Visit into the doctor's queue.
    transition_visit(
        db,
        visit_business_id,
        "With Doctor",
        "Receptionist",
        receptionist.id,
        "Patient handed over to doctor",
    )

    return {
        "doctor_one": doctor_one,
        "doctor_two": doctor_two,
        "receptionist": receptionist,
        "admin": admin,
        "patient": patient,
        "visit_business_id": visit_business_id,
    }


def login_helper(client, username, password):
    response = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200, response.text
    return response.json()["csrf_token"]



def test_consultation_routes_registered_in_openapi():
    paths = app.openapi()["paths"]

    assert "/api/v1/consultations/visits/{visit_business_id}" in paths
    assert "/api/v1/consultations/visits/{visit_business_id}/complete" in paths

    consultation_path = paths[
        "/api/v1/consultations/visits/{visit_business_id}"
    ]
    assert {"get", "post", "patch"}.issubset(consultation_path.keys())


def test_doctor_can_create_and_read_consultation_draft(
    client,
    db,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.alpha",
        "DoctorPass!1",
    )
    visit_id = consultation_setup["visit_business_id"]

    create_response = client.post(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={
            "chief_complaint": "Persistent headache",
            "history_of_present_illness": "Headache for three days",
            "examination_notes": "Patient alert and oriented",
            "diagnosis": "Under evaluation",
            "treatment_plan": "Further assessment required",
            "follow_up_notes": "Review after investigations",
        },
    )

    assert create_response.status_code == 201, create_response.text
    created = create_response.json()

    assert created["visit_id"] is not None
    assert created["doctor_id"] == consultation_setup["doctor_one"].id
    assert created["chief_complaint"] == "Persistent headache"
    assert created["status"] == "Draft"
    assert created["completed_at"] is None

    read_response = client.get(
        f"/api/v1/consultations/visits/{visit_id}"
    )

    assert read_response.status_code == 200, read_response.text
    assert read_response.json()["id"] == created["id"]
    assert read_response.json()["diagnosis"] == "Under evaluation"

    consultation = db.query(Consultation).filter_by(
        visit_id=created["visit_id"]
    ).one()

    assert consultation.status == "Draft"
    
    audit_entry = (
        db.query(AuditLog)
        .filter_by(
            action="consultation.created",
            entity_type="consultation",
            entity_id=str(consultation.id),
        )
        .one()
    )

    assert audit_entry.actor_user_id == consultation_setup["doctor_one"].id
    assert audit_entry.actor_username == "consult.dr.alpha"
    assert audit_entry.outcome == "success"
    assert audit_entry.details["visit_id"] == visit_id
    assert audit_entry.details["status"] == "Draft"

    # Clinical information must not appear in audit metadata.
    assert "diagnosis" not in audit_entry.details
    assert "chief_complaint" not in audit_entry.details
    assert "treatment_plan" not in audit_entry.details


def test_doctor_can_update_consultation_draft(
    client,
    db,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.alpha",
        "DoctorPass!1",
    )
    visit_id = consultation_setup["visit_business_id"]

    create_response = client.post(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Initial complaint"},
    )
    assert create_response.status_code == 201, create_response.text

    update_response = client.patch(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={
            "chief_complaint": "Updated complaint",
            "diagnosis": "Migraine",
        },
    )

    assert update_response.status_code == 200, update_response.text
    updated = update_response.json()

    assert updated["chief_complaint"] == "Updated complaint"
    assert updated["diagnosis"] == "Migraine"
    assert updated["status"] == "Draft"
    
    consultation = db.query(Consultation).filter_by(
        visit_id=updated["visit_id"]
        ).one()

    audit_entry = (
        db.query(AuditLog)
        .filter_by(
            action="consultation.updated",
            entity_type="consultation",
            entity_id=str(consultation.id),
        )
        .one()
    )

    assert audit_entry.actor_user_id == consultation_setup["doctor_one"].id
    assert audit_entry.actor_username == "consult.dr.alpha"
    assert audit_entry.details["visit_id"] == visit_id
    assert set(audit_entry.details["updated_fields"]) == {
        "chief_complaint",
        "diagnosis",
    }

    assert "Migraine" not in str(audit_entry.details)
    assert "Updated complaint" not in str(audit_entry.details)



def test_doctor_cannot_access_another_doctors_visit(
    client,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.beta",
        "DoctorPass!2",
    )
    visit_id = consultation_setup["visit_business_id"]

    response = client.post(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Unauthorized access attempt"},
    )

    assert response.status_code == 404


def test_non_doctor_cannot_create_consultation(
    client,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.recep",
        "RecepPass!1",
    )
    visit_id = consultation_setup["visit_business_id"]

    response = client.post(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Receptionist attempt"},
    )

    assert response.status_code == 403


def test_duplicate_consultation_creation_rejected(
    client,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.alpha",
        "DoctorPass!1",
    )
    visit_id = consultation_setup["visit_business_id"]
    url = f"/api/v1/consultations/visits/{visit_id}"

    first_response = client.post(
        url,
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Initial complaint"},
    )
    assert first_response.status_code == 201, first_response.text

    second_response = client.post(
        url,
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Duplicate complaint"},
    )

    assert second_response.status_code == 409


def test_empty_consultation_update_rejected(
    client,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.alpha",
        "DoctorPass!1",
    )
    visit_id = consultation_setup["visit_business_id"]

    create_response = client.post(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Headache"},
    )
    assert create_response.status_code == 201, create_response.text

    response = client.patch(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={},
    )

    assert response.status_code == 422


def test_doctor_can_complete_consultation_and_visit_atomically(
    client,
    db,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.alpha",
        "DoctorPass!1",
    )
    visit_id = consultation_setup["visit_business_id"]
    url = f"/api/v1/consultations/visits/{visit_id}"

    create_response = client.post(
        url,
        headers={"X-CSRF-Token": csrf},
        json={
            "chief_complaint": "Severe headache",
            "diagnosis": "Migraine",
            "treatment_plan": "Medication and follow-up",
        },
    )
    assert create_response.status_code == 201, create_response.text

    consultation_pk = create_response.json()["id"]
    visit_pk = create_response.json()["visit_id"]

    complete_response = client.post(
        f"{url}/complete",
        headers={"X-CSRF-Token": csrf},
    )

    assert complete_response.status_code == 200, complete_response.text
    completed = complete_response.json()

    assert completed["id"] == consultation_pk
    assert completed["status"] == "Completed"
    assert completed["completed_at"] is not None

    db.expire_all()

    visit = db.query(Visit).filter_by(id=visit_pk).one()
    consultation = db.query(Consultation).filter_by(
        id=consultation_pk
    ).one()

    assert visit.status == "Completed"
    assert visit.closed_at is not None
    assert consultation.status == "Completed"

    history = (
        db.query(VisitStatusHistory)
        .filter_by(visit_pk=visit_pk, to_status="Completed")
        .one()
    )

    assert history.from_status == "With Doctor"
    assert history.changed_by_user_id == consultation_setup["doctor_one"].id
    assert history.reason == "Clinical consultation completed"
    
    consultation_audit = (
        db.query(AuditLog)
        .filter_by(
            action="consultation.completed",
            entity_type="consultation",
            entity_id=str(consultation_pk),
        )
        .one()
    )

    assert consultation_audit.actor_user_id == consultation_setup["doctor_one"].id
    assert consultation_audit.actor_username == "consult.dr.alpha"
    assert consultation_audit.details["visit_id"] == visit_id
    assert consultation_audit.details["status"] == "Completed"

    visit_audit_entries = (
        db.query(AuditLog)
        .filter_by(
            action="visit.status_changed",
            entity_type="visit",
            entity_id=visit_id,
            )
        
        .all()
        )

    visit_audit = next(
        (
            entry
            for entry in visit_audit_entries
            if entry.details.get("to_status") == "Completed"
        ),
        None,
    )

    assert visit_audit is not None
    assert visit_audit.actor_user_id == consultation_setup["doctor_one"].id
    assert visit_audit.actor_username == "consult.dr.alpha"
    assert visit_audit.details["from_status"] == "With Doctor"
    assert visit_audit.details["to_status"] == "Completed"

    assert visit_audit.actor_user_id == consultation_setup["doctor_one"].id
    assert visit_audit.details["from_status"] == "With Doctor"
    assert visit_audit.details["to_status"] == "Completed"


def test_completed_consultation_cannot_be_updated(
    client,
    db,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.alpha",
        "DoctorPass!1",
    )
    visit_id = consultation_setup["visit_business_id"]
    url = f"/api/v1/consultations/visits/{visit_id}"

    create_response = client.post(
        url,
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Initial complaint"},
    )
    assert create_response.status_code == 201, create_response.text

    complete_response = client.post(
        f"{url}/complete",
        headers={"X-CSRF-Token": csrf},
    )
    assert complete_response.status_code == 200, complete_response.text

    update_response = client.patch(
        url,
        headers={"X-CSRF-Token": csrf},
        json={"diagnosis": "Attempted change"},
    )

    assert update_response.status_code == 409
    
    consultation = db.query(Consultation).one()

    update_audit_count = (
        db.query(AuditLog)
        .filter_by(
            action="consultation.updated",
            entity_type="consultation",
            entity_id=str(consultation.id),
        )
        .count()
    )

    assert update_audit_count == 0


def test_completed_consultation_cannot_be_completed_again(
    client,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.alpha",
        "DoctorPass!1",
    )
    visit_id = consultation_setup["visit_business_id"]
    url = f"/api/v1/consultations/visits/{visit_id}"

    create_response = client.post(
        url,
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Initial complaint"},
    )
    assert create_response.status_code == 201, create_response.text

    first_completion = client.post(
        f"{url}/complete",
        headers={"X-CSRF-Token": csrf},
    )
    assert first_completion.status_code == 200, first_completion.text

    second_completion = client.post(
        f"{url}/complete",
        headers={"X-CSRF-Token": csrf},
    )

    assert second_completion.status_code == 409


def test_doctor_cannot_complete_another_doctors_visit(
    client,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.beta",
        "DoctorPass!2",
    )

    response = client.post(
        f"/api/v1/consultations/visits/"
        f"{consultation_setup['visit_business_id']}/complete",
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 404


def test_consultation_creation_rejected_when_visit_not_with_doctor(
    client,
    db,
    consultation_setup,
):
    visit_id = consultation_setup["visit_business_id"]

    # Move the Visit through a valid workflow transition.
    from app.modules.patients.service import transition_visit

    transition_visit(
        db,
        visit_id,
        "Lab Tests",
        "Doctor",
        consultation_setup["doctor_one"].id,
        "Test invalid consultation stage",
    )

    csrf = login_helper(client, "consult.dr.alpha", "DoctorPass!1")

    response = client.post(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Headache"},
    )

    assert response.status_code == 409

def test_doctor_cannot_complete_visit_without_consultation(
    client,
    consultation_setup,
):
    csrf = login_helper(
        client,
        "consult.dr.alpha",
        "DoctorPass!1",
    )

    response = client.post(
        f"/api/v1/consultations/visits/"
        f"{consultation_setup['visit_business_id']}/complete",
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 404


def test_doctor_cannot_update_consultation_when_visit_not_with_doctor(
    client,
    db,
    consultation_setup,
):
    visit_id = consultation_setup["visit_business_id"]

    csrf = login_helper(client, "consult.dr.alpha", "DoctorPass!1")

    # Create a Consultation draft first.
    create_response = client.post(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={"chief_complaint": "Headache"},
    )
    assert create_response.status_code == 201

    # Move the Visit to Lab Tests through a valid transition.
    from app.modules.patients.service import transition_visit

    transition_visit(
        db,
        visit_id,
        "Lab Tests",
        "Doctor",
        consultation_setup["doctor_one"].id,
        "Test consultation update restriction",
    )

    # Attempt to update the existing draft.
    update_response = client.patch(
        f"/api/v1/consultations/visits/{visit_id}",
        headers={"X-CSRF-Token": csrf},
        json={"diagnosis": "Updated diagnosis"},
    )

    assert update_response.status_code == 409

def test_read_consultation_returns_404_when_none_exists(
    client,
    consultation_setup,
):
    csrf = login_helper(client, "consult.dr.alpha", "DoctorPass!1")

    response = client.get(
        f"/api/v1/consultations/visits/"
        f"{consultation_setup['visit_business_id']}",
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 404