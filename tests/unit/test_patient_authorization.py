
import pytest

from app.db.models import DoctorProfile, Patient, Role, User, Visit, VisitStatusHistory
from app.modules.auth.security import hash_password
from app.core.rate_limit import limiter
from app.modules.audit.models import AuditLog


@pytest.fixture(autouse=True)
def reset_auth_rate_limit():
    """Reset in-memory rate-limit state between authentication tests."""
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def hospital_setup(db):
    roles = {}

    for role_name in ["Admin", "Receptionist", "Doctor"]:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role

    db.flush()

    doctor_one = User(
        full_name="Dr. One",
        username="dr.one",
        password_hash=hash_password("DoctorPass!1"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )

    doctor_two = User(
        full_name="Dr. Two",
        username="dr.two",
        password_hash=hash_password("DoctorPass!2"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )

    receptionist = User(
        full_name="Recep One",
        username="recep.one",
        password_hash=hash_password("RecepPass!1"),
        role_id=roles["Receptionist"].id,
        is_active=True,
    )

    admin = User(
        full_name="Admin One",
        username="admin.one",
        password_hash=hash_password("AdminPass!1"),
        role_id=roles["Admin"].id,
        is_active=True,
    )

    db.add_all([doctor_one, doctor_two, receptionist, admin])
    db.flush()

    db.add_all([
        DoctorProfile(user_id=doctor_one.id, consultation_fee=1200),
        DoctorProfile(user_id=doctor_two.id, consultation_fee=1500),
    ])

    patient_one = Patient(
        patient_id="PAT-AUTH-001",
        patient_name="Patient One (Assigned Dr One)",
        phone="03001111111",
        address="Initial Address 1",
    )

    patient_two = Patient(
        patient_id="PAT-AUTH-002",
        patient_name="Patient Two (Assigned Dr Two)",
        phone="03002222222",
        address="Initial Address 2",
    )

    db.add_all([patient_one, patient_two])
    db.flush()

    visit_one = Visit(
        visit_id="VIS-2026-DR1",
        patient_id=patient_one.id,
        doctor_id=doctor_one.id,
        status="With Doctor",
        priority="Normal",
    )

    visit_two = Visit(
        visit_id="VIS-2026-DR2",
        patient_id=patient_two.id,
        doctor_id=doctor_two.id,
        status="With Doctor",
        priority="Emergency",
    )

    db.add_all([visit_one, visit_two])
    db.flush()

    return {
        "doctor_one": doctor_one,
        "doctor_two": doctor_two,
        "receptionist": receptionist,
        "patient_one": patient_one,
        "patient_two": patient_two,
        "visit_one": visit_one,
        "visit_two": visit_two,
        "admin": admin,
    }


def login_helper(client, username, password):
    res = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )

    assert res.status_code == 200
    return res.json()["csrf_token"]


def test_doctor_cannot_transition_another_doctors_visit(
    client, db, hospital_setup
):
    csrf_token = login_helper(client, "dr.one", "DoctorPass!1")

    response = client.patch(
        f"/api/v1/patients/visits/{hospital_setup['visit_two'].visit_id}/status",
        headers={"X-CSRF-Token": csrf_token},
        json={"status": "Lab Tests", "reason": "Unauthorized attempt"},
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "Visit not found."

    db.refresh(hospital_setup["visit_two"])
    assert hospital_setup["visit_two"].status == "With Doctor"

    history_count = (
        db.query(VisitStatusHistory)
        .filter(
            VisitStatusHistory.visit_pk == hospital_setup["visit_two"].id
        )
        .count()
    )

    assert history_count == 0


def test_doctor_can_transition_own_assigned_visit(client, db, hospital_setup):
    csrf_token = login_helper(client, "dr.one", "DoctorPass!1")

    response = client.patch(
        f"/api/v1/patients/visits/{hospital_setup['visit_one'].visit_id}/status",
        headers={"X-CSRF-Token": csrf_token},
        json={"status": "Lab Tests", "reason": "Routine lab order"},
    )

    assert response.status_code == 200
    assert response.json()["status"] == "Lab Tests"

    db.refresh(hospital_setup["visit_one"])
    assert hospital_setup["visit_one"].status == "Lab Tests"

    history = (
        db.query(VisitStatusHistory)
        .filter(
            VisitStatusHistory.visit_pk == hospital_setup["visit_one"].id
        )
        .first()
    )

    assert history is not None
    assert history.changed_by_user_id == hospital_setup["doctor_one"].id
    assert history.from_status == "With Doctor"
    assert history.to_status == "Lab Tests"

    visit_audit = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "visit.status_changed",
            AuditLog.entity_id == hospital_setup["visit_one"].visit_id,
        )
        .order_by(AuditLog.id.desc())
        .first()
    )

    assert visit_audit is not None
    assert visit_audit.actor_user_id == hospital_setup["doctor_one"].id
    assert visit_audit.actor_username == "dr.one"
    assert visit_audit.details["from_status"] == "With Doctor"
    assert visit_audit.details["to_status"] == "Lab Tests"


def test_invalid_visit_status_transition_is_rejected(
    client, db, hospital_setup
):
    csrf_token = login_helper(client, "dr.one", "DoctorPass!1")

    response = client.patch(
        f"/api/v1/patients/visits/{hospital_setup['visit_one'].visit_id}/status",
        headers={"X-CSRF-Token": csrf_token},
        json={"status": "With Doctor"},
    )

    assert response.status_code == 403
    assert "cannot change a visit" in response.json()["detail"]

    db.refresh(hospital_setup["visit_one"])
    assert hospital_setup["visit_one"].status == "With Doctor"


def test_doctor_visit_queue_scoped_to_authenticated_doctor(
    client, hospital_setup
):
    login_helper(client, "dr.one", "DoctorPass!1")

    queue_dr_one = client.get("/api/v1/patients/visits/queue").json()

    assert len(queue_dr_one) == 1
    assert queue_dr_one[0]["visit_id"] == hospital_setup["visit_one"].visit_id
    assert (
        queue_dr_one[0]["patient_business_id"]
        == hospital_setup["patient_one"].patient_id
    )

    login_helper(client, "dr.two", "DoctorPass!2")

    queue_dr_two = client.get("/api/v1/patients/visits/queue").json()

    assert len(queue_dr_two) == 1
    assert queue_dr_two[0]["visit_id"] == hospital_setup["visit_two"].visit_id
    assert (
        queue_dr_two[0]["patient_business_id"]
        == hospital_setup["patient_two"].patient_id
    )


def test_doctor_can_search_and_find_assigned_patient(client, hospital_setup):
    login_helper(client, "dr.one", "DoctorPass!1")

    res = client.get(
        "/api/v1/patients/search",
        params={"query": hospital_setup["patient_one"].patient_id},
    )

    assert res.status_code == 200

    results = res.json()
    assert len(results) == 1
    assert results[0]["patient_id"] == hospital_setup["patient_one"].patient_id


def test_doctor_can_update_assigned_patient_address_but_not_phone(
    client, db, hospital_setup
):
    csrf_token = login_helper(client, "dr.one", "DoctorPass!1")

    res_ok = client.patch(
        f"/api/v1/patients/{hospital_setup['patient_one'].patient_id}",
        headers={"X-CSRF-Token": csrf_token},
        json={"address": "Updated by Doctor One"},
    )

    assert res_ok.status_code == 200
    assert res_ok.json()["address"] == "Updated by Doctor One"

    res_phone = client.patch(
        f"/api/v1/patients/{hospital_setup['patient_one'].patient_id}",
        headers={"X-CSRF-Token": csrf_token},
        json={"phone": "03009999888"},
    )

    assert res_phone.status_code == 403
    assert (
        res_phone.json()["detail"]
        == "Only Receptionists can update a patient's phone number."
    )

    db.refresh(hospital_setup["patient_one"])
    assert hospital_setup["patient_one"].phone == "03001111111"

    doctor_audit = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "patient.updated",
            AuditLog.entity_id == hospital_setup["patient_one"].patient_id,
        )
        .order_by(AuditLog.id.desc())
        .first()
    )

    assert doctor_audit is not None
    assert doctor_audit.actor_user_id == hospital_setup["doctor_one"].id
    assert doctor_audit.actor_username == "dr.one"
    assert doctor_audit.details["updated_fields"] == ["address"]


def test_receptionist_can_update_phone_and_register_patient(
    client, db, hospital_setup
):
    csrf_token = login_helper(client, "recep.one", "RecepPass!1")

    res_phone = client.patch(
        f"/api/v1/patients/{hospital_setup['patient_one'].patient_id}",
        headers={"X-CSRF-Token": csrf_token},
        json={"phone": "03005555555"},
    )

    assert res_phone.status_code == 200
    assert res_phone.json()["phone"] == "+923005555555"

    res_reg = client.post(
        "/api/v1/patients/register-with-visit",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "patient_name": "New Registered Patient",
            "phone": "03007777777",
            "doctor_id": hospital_setup["doctor_one"].id,
            "priority": "Normal",
        },
    )

    assert res_reg.status_code == 201

    reg_data = res_reg.json()
    assert reg_data["patient"]["patient_name"] == "New Registered Patient"
    assert reg_data["visit"]["doctor_id"] == hospital_setup["doctor_one"].id

    visit_id = reg_data["visit"]["id"]

    history = (
        db.query(VisitStatusHistory)
        .filter(VisitStatusHistory.visit_pk == visit_id)
        .all()
    )

    assert len(history) == 1
    assert history[0].changed_by_user_id == hospital_setup["receptionist"].id
    assert history[0].from_status == "Created"
    assert history[0].to_status == "Receptionist"
    assert history[0].reason == "Visit created"

    receptionist_audit = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "patient.updated",
            AuditLog.entity_id == hospital_setup["patient_one"].patient_id,
        )
        .order_by(AuditLog.id.desc())
        .first()
    )

    assert receptionist_audit is not None
    assert receptionist_audit.actor_user_id == hospital_setup["receptionist"].id
    assert receptionist_audit.actor_username == "recep.one"
    assert receptionist_audit.details["updated_fields"] == ["phone"]
    patient_created_audit = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "patient.created",
            AuditLog.entity_id == reg_data["patient"]["patient_id"],
        )
        .order_by(AuditLog.id.desc())
        .first()
    )

    assert patient_created_audit is not None
    assert patient_created_audit.actor_user_id == hospital_setup["receptionist"].id
    assert patient_created_audit.actor_username == "recep.one"

    visit_created_audit = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "visit.created",
            AuditLog.entity_id == reg_data["visit"]["visit_id"],
        )
        .order_by(AuditLog.id.desc())
        .first()
    )

    assert visit_created_audit is not None
    assert visit_created_audit.actor_user_id == hospital_setup["receptionist"].id
    assert visit_created_audit.actor_username == "recep.one"


def test_doctor_cannot_register_patient(client, hospital_setup):
    csrf_token = login_helper(client, "dr.one", "DoctorPass!1")

    res = client.post(
        "/api/v1/patients/register-with-visit",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "patient_name": "Doctor Trying to Register",
            "phone": "03008888888",
            "doctor_id": hospital_setup["doctor_one"].id,
            "priority": "Normal",
        },
    )

    assert res.status_code == 403
    assert (
        res.json()["detail"]
        == "You do not have permission to perform this action."
    )


def test_receptionist_walk_in_visit_creates_initial_history(
    client, db, hospital_setup
):
    csrf_token = login_helper(client, "recep.one", "RecepPass!1")

    response = client.post(
        f"/api/v1/patients/{hospital_setup['patient_one'].patient_id}/visits",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "doctor_id": hospital_setup["doctor_one"].id,
            "priority": "Normal",
        },
    )

    assert response.status_code == 201

    visit_data = response.json()["visit"]
    visit_id = visit_data["id"]

    history = (
        db.query(VisitStatusHistory)
        .filter(VisitStatusHistory.visit_pk == visit_id)
        .all()
    )

    assert len(history) == 1
    assert history[0].changed_by_user_id == hospital_setup["receptionist"].id
    assert history[0].from_status == "Created"
    assert history[0].to_status == "Receptionist"
    assert history[0].reason == "Visit created"

    visit_audit = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "visit.created",
            AuditLog.entity_id == visit_data["visit_id"],
        )
        .order_by(AuditLog.id.desc())
        .first()
    )

    assert visit_audit is not None
    assert visit_audit.actor_user_id == hospital_setup["receptionist"].id
    assert visit_audit.actor_username == "recep.one"
    assert visit_audit.details["priority"] == "Normal"


def test_admin_patient_update_records_correct_audit_actor(
    client, db, hospital_setup
):
    csrf_token = login_helper(
        client,
        "admin.one",
        "AdminPass!1",
    )

    response = client.patch(
        f"/api/v1/patients/{hospital_setup['patient_one'].patient_id}",
        headers={"X-CSRF-Token": csrf_token},
        json={"address": "Updated by Admin"},
    )

    assert response.status_code == 200

    admin_audit = (
        db.query(AuditLog)
        .filter(
            AuditLog.action == "patient.updated",
            AuditLog.entity_id == hospital_setup["patient_one"].patient_id,
        )
        .order_by(AuditLog.id.desc())
        .first()
    )

    assert admin_audit is not None
    assert admin_audit.actor_user_id == hospital_setup["admin"].id
    assert admin_audit.actor_username == "admin.one"
    assert admin_audit.details["updated_fields"] == ["address"]
