from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import pytest

from app.core.rate_limit import limiter
from app.db.models import Appointment, DoctorProfile, Patient, Role, User
from app.main import app
from app.modules.auth.security import hash_password

from app.modules.audit.models import AuditLog

HOSPITAL_TIMEZONE = ZoneInfo("Asia/Karachi")


@pytest.fixture(autouse=True)
def reset_rate_limit_storage():
    """Isolate rate-limit storage between tests."""
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def appointment_setup(db):
    roles = {}
    for role_name in ["Admin", "Receptionist", "Doctor", "Lab Assistant"]:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role
    db.flush()

    doctor_one = User(
        full_name="Dr. Alpha",
        username="dr.alpha",
        password_hash=hash_password("DoctorPass!1"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )
    doctor_two = User(
        full_name="Dr. Beta",
        username="dr.beta",
        password_hash=hash_password("DoctorPass!2"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )
    inactive_doctor = User(
        full_name="Dr. Inactive",
        username="dr.inactive",
        password_hash=hash_password("DoctorPass!3"),
        role_id=roles["Doctor"].id,
        is_active=False,
    )
    receptionist = User(
        full_name="Recep Alpha",
        username="recep.alpha",
        password_hash=hash_password("RecepPass!1"),
        role_id=roles["Receptionist"].id,
        is_active=True,
    )
    admin = User(
        full_name="Admin Boss",
        username="admin.boss",
        password_hash=hash_password("AdminPass!1"),
        role_id=roles["Admin"].id,
        is_active=True,
    )
    lab_assistant = User(
        full_name="Lab Tech",
        username="lab.tech",
        password_hash=hash_password("LabPass!1"),
        role_id=roles["Lab Assistant"].id,
        is_active=True,
    )
    db.add_all([
        doctor_one,
        doctor_two,
        inactive_doctor,
        receptionist,
        admin,
        lab_assistant,
    ])
    db.flush()

    db.add_all([
        DoctorProfile(user_id=doctor_one.id, consultation_fee=1000),
        DoctorProfile(user_id=doctor_two.id, consultation_fee=1500),
    ])

    patient_one = Patient(
        patient_id="PAT-APP-001",
        patient_name="Patient John",
        phone="+923001234567",
        address="Lahore",
    )
    patient_two = Patient(
        patient_id="PAT-APP-002",
        patient_name="Patient Jane",
        phone="+923009876543",
        address="Karachi",
    )
    db.add_all([patient_one, patient_two])
    db.flush()

    return {
        "doctor_one": doctor_one,
        "doctor_two": doctor_two,
        "inactive_doctor": inactive_doctor,
        "receptionist": receptionist,
        "admin": admin,
        "lab_assistant": lab_assistant,
        "patient_one": patient_one,
        "patient_two": patient_two,
    }


def login_helper(client, username, password):
    res = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert res.status_code == 200, res.text
    return res.json()["csrf_token"]


def test_appointment_routes_registered_in_openapi():
    schema = app.openapi()
    paths = schema.get("paths", {})
    assert "/api/v1/appointments" in paths
    assert "/api/v1/appointments/{appointment_id}" in paths
    assert "/api/v1/appointments/{appointment_id}/status" in paths


def test_create_appointment_receptionist_success(client, db, appointment_setup):
    csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=2)

    response = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
            "status": "Pending",
            "notes": "Follow-up checkup",
        },
    )
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["id"] is not None
    assert data["patient_name"] == "Patient John"
    assert data["doctor_name"] == "Dr. Alpha"
    assert data["status"] == "Pending"
    assert data["notes"] == "Follow-up checkup"
    
    audit_entry = (
        db.query(AuditLog)
        .filter_by(
            action="appointment.created",
            entity_type="appointment",
            entity_id=str(data["id"]),
            )
        .one()
        )

    assert audit_entry.actor_user_id == appointment_setup["receptionist"].id
    assert audit_entry.actor_username == "recep.alpha"
    assert audit_entry.outcome == "success"
    assert audit_entry.details["appointment_id"] == data["id"]
    assert audit_entry.details["patient_id"] == (appointment_setup["patient_one"].patient_id)
    assert audit_entry.details["doctor_id"] == appointment_setup["doctor_one"].id


def test_create_appointment_with_patient_business_id(client, db, appointment_setup):
    csrf = login_helper(client, "admin.boss", "AdminPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=3)

    response = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_business_id": appointment_setup["patient_two"].patient_id,
            "doctor_id": appointment_setup["doctor_two"].id,
            "appointment_datetime": future_time.isoformat(),
            "status": "Booked",
        },
    )
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["patient_business_id"] == "PAT-APP-002"
    assert data["status"] == "Booked"


def test_create_appointment_past_datetime_rejected(client, db, appointment_setup):
    csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    past_time = datetime.now(timezone.utc) - timedelta(hours=1)

    response = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": past_time.isoformat(),
        },
    )
    assert response.status_code == 422
    assert "future" in response.json()["detail"].lower()


def test_create_appointment_nonexistent_patient_rejected(client, db, appointment_setup):
    csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=1)

    response = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": 999999,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
        },
    )
    assert response.status_code == 404
    assert response.json()["detail"] == "Patient not found."


def test_create_appointment_inactive_doctor_rejected(client, db, appointment_setup):
    csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=1)

    response = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["inactive_doctor"].id,
            "appointment_datetime": future_time.isoformat(),
        },
    )
    assert response.status_code == 422
    assert "active doctor" in response.json()["detail"].lower()


def test_create_appointment_doctor_conflict_rejected(client, db, appointment_setup):
    csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=4)

    # First booking
    res1 = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
        },
    )
    assert res1.status_code == 201

    # Conflicting booking within slot window (5 minutes later)
    res2 = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_two"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": (future_time + timedelta(minutes=5)).isoformat(),
        },
    )
    assert res2.status_code == 409
    assert "already has an appointment" in res2.json()["detail"]


def test_create_appointment_doctor_can_only_book_for_self(client, db, appointment_setup):
    csrf = login_helper(client, "dr.alpha", "DoctorPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=5)

    # Dr. Alpha books for Dr. Beta (forbidden)
    res_forbidden = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_two"].id,
            "appointment_datetime": future_time.isoformat(),
        },
    )
    assert res_forbidden.status_code == 403

    # Dr. Alpha books for self (allowed)
    res_ok = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
        },
    )
    assert res_ok.status_code == 201


def test_create_appointment_unauthorized_role_rejected(client, db, appointment_setup):
    csrf = login_helper(client, "lab.tech", "LabPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=1)

    response = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
        },
    )
    assert response.status_code == 403


def test_create_appointment_requires_csrf(client, db, appointment_setup):
    login_helper(client, "recep.alpha", "RecepPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=1)

    # Missing CSRF token header
    response = client.post(
        "/api/v1/appointments",
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
        },
    )
    assert response.status_code == 403
    assert "csrf" in response.json()["detail"].lower()


def test_get_and_list_appointments_scoping(client, db, appointment_setup):
    recep_csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    time_dr1 = datetime.now(timezone.utc) + timedelta(days=6)
    time_dr2 = datetime.now(timezone.utc) + timedelta(days=7)

    # Create one appointment for Dr. One, one for Dr. Two
    res1 = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": recep_csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": time_dr1.isoformat(),
            "status": "Pending",
        },
    )
    app1_id = res1.json()["id"]

    res2 = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": recep_csrf},
        json={
            "patient_id": appointment_setup["patient_two"].id,
            "doctor_id": appointment_setup["doctor_two"].id,
            "appointment_datetime": time_dr2.isoformat(),
            "status": "Booked",
        },
    )
    app2_id = res2.json()["id"]

    # Receptionist can list all appointments
    res_list_recep = client.get("/api/v1/appointments")
    assert res_list_recep.status_code == 200
    ids_recep = [a["id"] for a in res_list_recep.json()]
    assert app1_id in ids_recep
    assert app2_id in ids_recep

    # Login as Dr. One
    login_helper(client, "dr.alpha", "DoctorPass!1")

    # Dr. One can view own appointment
    res_get_own = client.get(f"/api/v1/appointments/{app1_id}")
    assert res_get_own.status_code == 200
    assert res_get_own.json()["doctor_id"] == appointment_setup["doctor_one"].id

    # Dr. One CANNOT view Dr. Two's appointment (404)
    res_get_other = client.get(f"/api/v1/appointments/{app2_id}")
    assert res_get_other.status_code == 404

    # Dr. One list is scoped to Dr. One only
    res_list_dr1 = client.get("/api/v1/appointments")
    assert res_list_dr1.status_code == 200
    ids_dr1 = [a["id"] for a in res_list_dr1.json()]
    assert app1_id in ids_dr1
    assert app2_id not in ids_dr1

    # Dr. One cannot request appointments of Dr. Two
    res_dr1_filter_dr2 = client.get(
        f"/api/v1/appointments?doctor_id={appointment_setup['doctor_two'].id}"
    )
    assert res_dr1_filter_dr2.status_code == 403


def test_update_appointment_reschedule_and_scoping(client, db, appointment_setup):
    recep_csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    time1 = datetime.now(timezone.utc) + timedelta(days=8)
    time2 = datetime.now(timezone.utc) + timedelta(days=9)

    res = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": recep_csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": time1.isoformat(),
            "notes": "Original note",
        },
    )
    app_id = res.json()["id"]

    # Receptionist reschedules
    patch_res = client.patch(
        f"/api/v1/appointments/{app_id}",
        headers={"X-CSRF-Token": recep_csrf},
        json={
            "appointment_datetime": time2.isoformat(),
            "notes": "Updated note",
        },
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["notes"] == "Updated note"
    audit_entry = (
        db.query(AuditLog)
        .filter_by(
            action="appointment.updated",
            entity_type="appointment",
            entity_id=str(app_id),
            )
        .one()
        )

    assert audit_entry.actor_user_id == appointment_setup["receptionist"].id
    assert audit_entry.actor_username == "recep.alpha"
    assert audit_entry.outcome == "success"
    assert set(audit_entry.details["updated_fields"]) == {
        "appointment_datetime",
        "notes",
    }

    # Dr. Beta attempts to update Dr. Alpha's appointment (404)
    beta_csrf = login_helper(client, "dr.beta", "DoctorPass!2")
    patch_beta = client.patch(
        f"/api/v1/appointments/{app_id}",
        headers={"X-CSRF-Token": beta_csrf},
        json={"notes": "Malicious edit"},
    )
    assert patch_beta.status_code == 404


def test_status_transitions_and_rules(client, db, appointment_setup):
    recep_csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=10)

    res = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": recep_csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
            "status": "Pending",
        },
    )
    app_id = res.json()["id"]

    # Dr. Alpha cannot confirm/book appointment directly (403)
    alpha_csrf = login_helper(client, "dr.alpha", "DoctorPass!1")
    res_book_dr = client.patch(
        f"/api/v1/appointments/{app_id}/status",
        headers={"X-CSRF-Token": alpha_csrf},
        json={"status": "Booked"},
    )
    assert res_book_dr.status_code == 403

    # Login again as Receptionist because Doctor login replaced the session cookie.
    recep_csrf = login_helper(client, "recep.alpha", "RecepPass!1")

    # Receptionist confirms/books
    res_book = client.patch(
        f"/api/v1/appointments/{app_id}/status",
        headers={"X-CSRF-Token": recep_csrf},
        json={"status": "Booked"},
    )
    assert res_book.status_code == 200
    
    audit_entry = (
        db.query(AuditLog)
        .filter_by(
            action="appointment.status_changed",
            entity_type="appointment",
            entity_id=str(app_id),
            )
        .one()
        )

    assert audit_entry.actor_user_id == appointment_setup["receptionist"].id
    assert audit_entry.actor_username == "recep.alpha"
    assert audit_entry.details["from_status"] == "Pending"
    assert audit_entry.details["to_status"] == "Booked"

    # Login again as Doctor Alpha because Receptionist login replaced the session cookie.
    alpha_csrf = login_helper(client, "dr.alpha", "DoctorPass!1")

    # Dr. Alpha marks own booked appointment as Completed
    # A doctor cannot directly complete an appointment.
    res_complete = client.patch(
        f"/api/v1/appointments/{app_id}/status",
        headers={"X-CSRF-Token": alpha_csrf},
        json={"status": "Completed"},
    )
    assert res_complete.status_code == 409

    # The appointment must remain Booked.
    appointment_after_attempt = client.get(
        f"/api/v1/appointments/{app_id}"
    )
    assert appointment_after_attempt.status_code == 200
    assert appointment_after_attempt.json()["status"] == "Booked"
    # Completed appointment cannot be updated or transitioned again (409).
    # Log in again as Receptionist because Doctor login replaced the session cookie.
    recep_csrf = login_helper(client, "recep.alpha", "RecepPass!1")

    res_fail_trans = client.patch(
        f"/api/v1/appointments/{app_id}/status",
        headers={"X-CSRF-Token": recep_csrf},
        json={"status": "Pending"},
    )
    assert res_fail_trans.status_code == 409

    # A Booked appointment can still be edited.
    res_edit = client.patch(
        f"/api/v1/appointments/{app_id}",
        headers={"X-CSRF-Token": recep_csrf},
        json={"notes": "Updated appointment notes"},
    )

    assert res_edit.status_code == 200, res_edit.text
    assert res_edit.json()["notes"] == "Updated appointment notes"
    assert res_edit.json()["status"] == "Booked"


def test_schema_appointment_create_validation():
    from app.modules.appointments.schemas import (
        AppointmentCreate,
        AppointmentStatusUpdate,
        AppointmentUpdate,
    )
    from pydantic import ValidationError

    future_dt = datetime.now(timezone.utc) + timedelta(days=1)

    # Valid with patient_id
    valid1 = AppointmentCreate(
        patient_id=1,
        doctor_id=2,
        appointment_datetime=future_dt,
    )
    assert valid1.patient_id == 1
    assert valid1.status == "Pending"

    # Valid with patient_business_id
    valid2 = AppointmentCreate(
        patient_business_id="PAT-000001",
        doctor_id=2,
        appointment_datetime=future_dt,
        status="Booked",
    )
    assert valid2.patient_business_id == "PAT-000001"

    # Missing both patient_id and patient_business_id -> ValidationError
    with pytest.raises(ValidationError):
        AppointmentCreate(
            doctor_id=2,
            appointment_datetime=future_dt,
        )

    # Invalid status
    with pytest.raises(ValidationError):
        AppointmentCreate(
            patient_id=1,
            doctor_id=2,
            appointment_datetime=future_dt,
            status="UnknownStatus",  # type: ignore
        )

    # Extra forbidden field
    with pytest.raises(ValidationError):
        AppointmentCreate(
            patient_id=1,
            doctor_id=2,
            appointment_datetime=future_dt,
            extra_field="disallowed",  # type: ignore
        )

    # AppointmentStatusUpdate validation
    status_update = AppointmentStatusUpdate(status="Completed")
    assert status_update.status == "Completed"

    with pytest.raises(ValidationError):
        AppointmentStatusUpdate(status="InvalidStatus")  # type: ignore


def test_service_future_datetime_validation():
    from app.modules.appointments.service import _validate_future_datetime
    from fastapi import HTTPException

    future_dt = datetime.now(timezone.utc) + timedelta(hours=2)
    validated = _validate_future_datetime(future_dt)
    assert validated.tzinfo is not None

    past_dt = datetime.now(timezone.utc) - timedelta(minutes=5)
    with pytest.raises(HTTPException) as exc_info:
        _validate_future_datetime(past_dt)
    assert exc_info.value.status_code == 422
    assert "future" in exc_info.value.detail.lower()



def test_appointment_create_requires_exactly_one_patient_identifier():
    from pydantic import ValidationError
    from app.modules.appointments.schemas import AppointmentCreate

    future_dt = datetime.now(timezone.utc) + timedelta(days=1)

    with pytest.raises(ValidationError):
        AppointmentCreate(
            doctor_id=1,
            appointment_datetime=future_dt,
        )

    with pytest.raises(ValidationError):
        AppointmentCreate(
            patient_id=1,
            patient_business_id="PAT-000001",
            doctor_id=2,
            appointment_datetime=future_dt,
        )


def test_appointment_update_rejects_empty_payload():
    from pydantic import ValidationError
    from app.modules.appointments.schemas import AppointmentUpdate

    with pytest.raises(ValidationError):
        AppointmentUpdate()


def test_appointment_update_allows_clearing_notes():
    from app.modules.appointments.schemas import AppointmentUpdate

    update = AppointmentUpdate(notes=None)

    assert "notes" in update.model_fields_set
    assert update.notes is None


def test_doctor_cannot_create_booked_appointment(client, db, appointment_setup):
    csrf = login_helper(client, "dr.alpha", "DoctorPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=12)

    response = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
            "status": "Booked",
        },
    )

    assert response.status_code == 403


def test_receptionist_arrival_creates_one_linked_visit(client, db, appointment_setup):
    csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=13)

    created = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
            "status": "Booked",
        },
    )
    assert created.status_code == 201, created.text
    appointment_id = created.json()["id"]

    arrived = client.post(
        f"/api/v1/appointments/{appointment_id}/arrive",
        headers={"X-CSRF-Token": csrf},
    )
    assert arrived.status_code == 200, arrived.text

    data = arrived.json()
    assert data["appointment"]["status"] == "Arrived"
    assert data["visit"]["doctor_id"] == appointment_setup["doctor_one"].id

    from app.db.models import Visit, VisitStatusHistory

    visit = db.query(Visit).filter_by(appointment_id=appointment_id).one()
    assert visit.id == data["visit"]["id"]
    assert visit.patient_id == appointment_setup["patient_one"].id
    assert visit.status == "Receptionist"

    history = (
        db.query(VisitStatusHistory)
        .filter(VisitStatusHistory.visit_pk == visit.id)
        .all()
    )
    assert len(history) == 1
    assert history[0].changed_by_user_id == appointment_setup["receptionist"].id
    assert history[0].from_status == "Created"
    assert history[0].to_status == "Receptionist"
    
    arrival_audit = (
        db.query(AuditLog)
        .filter_by(
            action="appointment.arrived",
            entity_type="appointment",
            entity_id=str(appointment_id),
            )
        .one()
        )

    assert arrival_audit.actor_user_id == appointment_setup["receptionist"].id
    assert arrival_audit.actor_username == "recep.alpha"
    assert arrival_audit.details["from_status"] == "Booked"
    assert arrival_audit.details["to_status"] == "Arrived"
    assert arrival_audit.details["visit_id"] == visit.visit_id


def test_repeated_arrival_returns_existing_visit(client, db, appointment_setup):
    csrf = login_helper(client, "recep.alpha", "RecepPass!1")
    future_time = datetime.now(timezone.utc) + timedelta(days=14)

    created = client.post(
        "/api/v1/appointments",
        headers={"X-CSRF-Token": csrf},
        json={
            "patient_id": appointment_setup["patient_one"].id,
            "doctor_id": appointment_setup["doctor_one"].id,
            "appointment_datetime": future_time.isoformat(),
        },
    )
    assert created.status_code == 201, created.text
    appointment_id = created.json()["id"]

    first = client.post(
        f"/api/v1/appointments/{appointment_id}/arrive",
        headers={"X-CSRF-Token": csrf},
    )
    second = client.post(
        f"/api/v1/appointments/{appointment_id}/arrive",
        headers={"X-CSRF-Token": csrf},
    )

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert first.json()["visit"]["id"] == second.json()["visit"]["id"]

    from app.db.models import Visit

    visits = db.query(Visit).filter_by(appointment_id=appointment_id).all()
    assert len(visits) == 1
    
    arrival_audit_count = (
        db.query(AuditLog)
        .filter_by(
            action="appointment.arrived",
            entity_type="appointment",
            entity_id=str(appointment_id),
            )
        .count()
        )

    assert arrival_audit_count == 1


def test_doctor_cannot_register_appointment_arrival(client, appointment_setup):
    csrf = login_helper(client, "dr.alpha", "DoctorPass!1")

    response = client.post(
        "/api/v1/appointments/1/arrive",
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 403
