
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest

from app.core.rate_limit import limiter
from app.db.models import DoctorProfile, Patient, Role, User, Visit
from app.main import app
from app.modules.auth.security import hash_password


@pytest.fixture(autouse=True)
def reset_rate_limit_storage():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def doctor_queue_setup(db):
    roles = {}

    for role_name in ["Doctor", "Receptionist"]:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role

    db.flush()

    doctor_one = User(
        full_name="Dr. One",
        username="queue.dr.one",
        password_hash=hash_password("DoctorPass!1"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )

    doctor_two = User(
        full_name="Dr. Two",
        username="queue.dr.two",
        password_hash=hash_password("DoctorPass!2"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )

    receptionist = User(
        full_name="Receptionist",
        username="queue.receptionist",
        password_hash=hash_password("RecepPass!1"),
        role_id=roles["Receptionist"].id,
        is_active=True,
    )

    db.add_all([doctor_one, doctor_two, receptionist])
    db.flush()

    db.add_all([
        DoctorProfile(
            user_id=doctor_one.id,
            consultation_fee=Decimal("1000.00"),
        ),
        DoctorProfile(
            user_id=doctor_two.id,
            consultation_fee=Decimal("1200.00"),
        ),
    ])

    patient_one = Patient(
        patient_id="PAT-QUEUE-001",
        patient_name="Patient One",
        phone="03001111111",
    )

    patient_two = Patient(
        patient_id="PAT-QUEUE-002",
        patient_name="Patient Two",
        phone="03002222222",
    )

    patient_three = Patient(
        patient_id="PAT-QUEUE-003",
        patient_name="Patient Three",
        phone="03003333333",
    )

    db.add_all([patient_one, patient_two, patient_three])
    db.flush()

    now = datetime.now(timezone.utc)

    visit_one = Visit(
        visit_id="VIS-QUEUE-001",
        patient_id=patient_one.id,
        doctor_id=doctor_one.id,
        status="With Doctor",
        priority="Normal",
        created_at=now - timedelta(minutes=30),
    )

    visit_two = Visit(
        visit_id="VIS-QUEUE-002",
        patient_id=patient_two.id,
        doctor_id=doctor_one.id,
        status="With Doctor",
        priority="Emergency",
        created_at=now - timedelta(minutes=10),
    )

    visit_three = Visit(
        visit_id="VIS-QUEUE-003",
        patient_id=patient_three.id,
        doctor_id=doctor_two.id,
        status="With Doctor",
        priority="Emergency",
        created_at=now - timedelta(minutes=20),
    )

    db.add_all([visit_one, visit_two, visit_three])
    db.flush()

    return {
        "doctor_one": doctor_one,
        "doctor_two": doctor_two,
        "receptionist": receptionist,
        "visit_one": visit_one,
        "visit_two": visit_two,
        "visit_three": visit_three,
    }


def login_helper(client, username, password):
    response = client.post(
        "/api/v1/auth/login",
        json={
            "username": username,
            "password": password,
        },
    )

    assert response.status_code == 200, response.text
    return response.json()["csrf_token"]


def test_doctor_queue_routes_registered():
    paths = app.openapi()["paths"]

    assert "/api/v1/doctor-queue" in paths
    assert "/api/v1/doctor-queue/summary" in paths


def test_unauthenticated_user_cannot_access_doctor_queue(client):
    response = client.get("/api/v1/doctor-queue")

    assert response.status_code == 401


def test_non_doctor_cannot_access_doctor_queue(
    client,
    doctor_queue_setup,
):
    login_helper(
        client,
        "queue.receptionist",
        "RecepPass!1",
    )

    response = client.get("/api/v1/doctor-queue")

    assert response.status_code == 403


def test_doctor_sees_only_own_queue(
    client,
    doctor_queue_setup,
):
    login_helper(
        client,
        "queue.dr.one",
        "DoctorPass!1",
    )

    response = client.get("/api/v1/doctor-queue")

    assert response.status_code == 200, response.text

    queue = response.json()

    assert len(queue) == 2

    visit_ids = {item["visit_id"] for item in queue}

    assert visit_ids == {
        "VIS-QUEUE-001",
        "VIS-QUEUE-002",
    }

    assert "VIS-QUEUE-003" not in visit_ids


def test_emergency_patients_appear_before_normal_patients(
    client,
    doctor_queue_setup,
):
    login_helper(
        client,
        "queue.dr.one",
        "DoctorPass!1",
    )

    response = client.get("/api/v1/doctor-queue")

    assert response.status_code == 200

    queue = response.json()

    assert queue[0]["priority"] == "Emergency"
    assert queue[0]["visit_id"] == "VIS-QUEUE-002"

    assert queue[1]["priority"] == "Normal"
    assert queue[1]["visit_id"] == "VIS-QUEUE-001"


def test_queue_includes_waiting_time(
    client,
    doctor_queue_setup,
):
    login_helper(
        client,
        "queue.dr.one",
        "DoctorPass!1",
    )

    response = client.get("/api/v1/doctor-queue")

    assert response.status_code == 200

    queue = response.json()

    for item in queue:
        assert isinstance(item["waiting_minutes"], int)
        assert item["waiting_minutes"] >= 0

    normal_visit = next(
        item for item in queue
        if item["visit_id"] == "VIS-QUEUE-001"
    )

    assert normal_visit["waiting_minutes"] >= 29


def test_doctor_queue_summary_counts_priorities(
    client,
    doctor_queue_setup,
):
    login_helper(
        client,
        "queue.dr.one",
        "DoctorPass!1",
    )

    response = client.get("/api/v1/doctor-queue/summary")

    assert response.status_code == 200, response.text

    summary = response.json()

    assert summary["total_waiting"] == 2
    assert summary["emergency_waiting"] == 1
    assert summary["normal_waiting"] == 1


def test_doctor_two_gets_separate_queue(
    client,
    doctor_queue_setup,
):
    login_helper(
        client,
        "queue.dr.two",
        "DoctorPass!2",
    )

    response = client.get("/api/v1/doctor-queue")

    assert response.status_code == 200

    queue = response.json()

    assert len(queue) == 1
    assert queue[0]["visit_id"] == "VIS-QUEUE-003"
