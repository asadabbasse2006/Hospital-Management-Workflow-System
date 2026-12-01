from datetime import datetime, timedelta, timezone

import pytest

from app.core.rate_limit import limiter
from app.db.models import (
    Patient,
    Role,
    User,
    Visit,
    VisitStatusHistory,
)
from app.modules.auth.security import hash_password


@pytest.fixture(autouse=True)
def reset_rate_limit_storage():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def visit_setup(db):
    role_names = [
        "Admin",
        "Receptionist",
        "Doctor",
        "Lab Assistant",
        "Pathologist",
        "Pharmacy Assistant",
        "Printing Assistant",
    ]

    roles = {}
    for role_name in role_names:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role

    db.flush()

    users = {}
    user_password = "VisitTestPass!1"

    user_definitions = [
        ("admin", "Visit Admin", "Admin"),
        ("receptionist", "Visit Receptionist", "Receptionist"),
        ("doctor_one", "Dr. Visit One", "Doctor"),
        ("doctor_two", "Dr. Visit Two", "Doctor"),
        ("lab", "Lab Assistant", "Lab Assistant"),
        ("pathologist", "Pathologist", "Pathologist"),
        ("pharmacy", "Pharmacy Assistant", "Pharmacy Assistant"),
        ("printing", "Printing Assistant", "Printing Assistant"),
    ]

    for key, full_name, role_name in user_definitions:
        user = User(
            full_name=full_name,
            username=f"visit.{key}",
            password_hash=hash_password(user_password),
            role_id=roles[role_name].id,
            is_active=True,
        )
        db.add(user)
        users[key] = user

    db.flush()

    patients = []
    for index in range(1, 4):
        patient = Patient(
            patient_id=f"PAT-VISIT-{index:03d}",
            patient_name=f"Visit Patient {index}",
            phone=f"0300000000{index}",
            address="Lahore",
        )
        db.add(patient)
        patients.append(patient)

    db.flush()

    visit_definitions = [
        ("VIS-2026-VM-001", patients[0], users["doctor_one"], "With Doctor", "Normal"),
        ("VIS-2026-VM-002", patients[1], users["doctor_two"], "Lab Tests", "Emergency"),
        ("VIS-2026-VM-003", patients[2], users["doctor_one"], "Pharmacy", "Normal"),
    ]

    visits = {}

    for visit_id, patient, doctor, status, priority in visit_definitions:
        visit = Visit(
            visit_id=visit_id,
            patient_id=patient.id,
            doctor_id=doctor.id,
            status=status,
            priority=priority,
        )
        db.add(visit)
        visits[visit_id] = visit

    db.flush()

    return {
        "users": users,
        "patients": patients,
        "visits": visits,
        "password": user_password,
    }


def login_helper(client, username, password):
    response = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200, response.text
    return response.json()["csrf_token"]


def test_admin_can_list_all_visits(client, visit_setup):
    login_helper(client, "visit.admin", visit_setup["password"])

    response = client.get("/api/v1/visits")

    assert response.status_code == 200
    assert len(response.json()) == 3


def test_receptionist_can_list_all_visits(client, visit_setup):
    login_helper(client, "visit.receptionist", visit_setup["password"])

    response = client.get("/api/v1/visits")

    assert response.status_code == 200
    assert len(response.json()) == 3


def test_doctor_only_sees_own_assigned_visits(client, visit_setup):
    login_helper(client, "visit.doctor_one", visit_setup["password"])

    response = client.get("/api/v1/visits")

    assert response.status_code == 200

    returned_ids = {item["visit_id"] for item in response.json()}

    assert returned_ids == {
        "VIS-2026-VM-001",
        "VIS-2026-VM-003",
    }


def test_doctor_cannot_read_another_doctors_visit(client, visit_setup):
    login_helper(client, "visit.doctor_one", visit_setup["password"])

    response = client.get("/api/v1/visits/VIS-2026-VM-002")

    assert response.status_code == 404
    assert response.json()["detail"] == "Visit not found."


def test_lab_roles_only_see_lab_stage_visits(
    client,
    visit_setup,
):
    for username in ["visit.lab", "visit.pathologist"]:
        login_helper(client, username, visit_setup["password"])

        response = client.get("/api/v1/visits")

        assert response.status_code == 200
        assert len(response.json()) == 1
        assert response.json()[0]["visit_id"] == "VIS-2026-VM-002"

        forbidden_visit = client.get(
            "/api/v1/visits/VIS-2026-VM-001"
        )
        assert forbidden_visit.status_code == 404

        client.post("/api/v1/auth/logout")


@pytest.mark.parametrize(
    ("username", "expected_visit_id"),
    [
        ("visit.pharmacy", "VIS-2026-VM-003"),
    ],
)
def test_pharmacy_role_only_sees_pharmacy_stage_visits(
    client,
    visit_setup,
    username,
    expected_visit_id,
):
    login_helper(client, username, visit_setup["password"])

    response = client.get("/api/v1/visits")

    assert response.status_code == 200
    assert [item["visit_id"] for item in response.json()] == [
        expected_visit_id
    ]


def test_printing_role_only_sees_printing_stage_visits(
    client,
    visit_setup,
):
    login_helper(client, "visit.printing", visit_setup["password"])

    response = client.get("/api/v1/visits")

    assert response.status_code == 200
    assert response.json() == []


def test_visit_detail_contains_patient_and_doctor_information(
    client,
    visit_setup,
):
    login_helper(client, "visit.admin", visit_setup["password"])

    response = client.get("/api/v1/visits/VIS-2026-VM-001")

    assert response.status_code == 200

    data = response.json()
    assert data["visit_id"] == "VIS-2026-VM-001"
    assert data["patient_business_id"] == "PAT-VISIT-001"
    assert data["patient_name"] == "Visit Patient 1"
    assert data["doctor_name"] == "Dr. Visit One"
    assert data["status"] == "With Doctor"


def test_unknown_visit_returns_404(client, visit_setup):
    login_helper(client, "visit.admin", visit_setup["password"])

    response = client.get("/api/v1/visits/VIS-DOES-NOT-EXIST")

    assert response.status_code == 404
    assert response.json()["detail"] == "Visit not found."


def test_visit_history_is_returned_chronologically(
    client,
    db,
    visit_setup,
):
    visit = visit_setup["visits"]["VIS-2026-VM-001"]
    actor = visit_setup["users"]["receptionist"]

    first_time = datetime(2026, 1, 1, 9, 0, tzinfo=timezone.utc)
    second_time = first_time + timedelta(minutes=10)

    db.add_all(
        [
            VisitStatusHistory(
                visit_pk=visit.id,
                changed_by_user_id=actor.id,
                from_status="Created",
                to_status="Receptionist",
                reason="Visit registered",
                changed_at=first_time,
            ),
            VisitStatusHistory(
                visit_pk=visit.id,
                changed_by_user_id=actor.id,
                from_status="Receptionist",
                to_status="With Doctor",
                reason="Patient sent to doctor",
                changed_at=second_time,
            ),
        ]
    )
    db.flush()

    login_helper(client, "visit.admin", visit_setup["password"])

    response = client.get(
        "/api/v1/visits/VIS-2026-VM-001/history"
    )

    assert response.status_code == 200

    history = response.json()
    assert len(history) == 2
    assert history[0]["from_status"] == "Created"
    assert history[0]["to_status"] == "Receptionist"
    assert history[1]["from_status"] == "Receptionist"
    assert history[1]["to_status"] == "With Doctor"
    assert history[0]["changed_by_name"] == "Visit Receptionist"


def test_visit_list_filters_and_pagination(client, visit_setup):
    login_helper(client, "visit.admin", visit_setup["password"])

    filtered = client.get(
        "/api/v1/visits",
        params={"status": "With Doctor", "priority": "Normal"},
    )

    assert filtered.status_code == 200
    assert len(filtered.json()) == 1

    paginated = client.get(
        "/api/v1/visits",
        params={"offset": 0, "limit": 1},
    )

    assert paginated.status_code == 200
    assert len(paginated.json()) == 1

    next_page = client.get(
        "/api/v1/visits",
        params={"offset": 1, "limit": 1},
    )

    assert next_page.status_code == 200
    assert len(next_page.json()) == 1

    assert (
        paginated.json()[0]["visit_id"]
        != next_page.json()[0]["visit_id"]
    )


def test_doctor_cannot_filter_for_another_doctor(
    client,
    visit_setup,
):
    login_helper(client, "visit.doctor_one", visit_setup["password"])

    other_doctor_id = visit_setup["users"]["doctor_two"].id

    response = client.get(
        "/api/v1/visits",
        params={"doctor_id": other_doctor_id},
    )

    assert response.status_code == 403
    assert "own assigned Visits" in response.json()["detail"]


def test_unauthenticated_user_cannot_access_visits(client):
    response = client.get("/api/v1/visits")

    assert response.status_code in (401, 403)


def test_invalid_visit_status_filter_returns_422(
    client,
    visit_setup,
):
    login_helper(client, "visit.admin", visit_setup["password"])

    response = client.get(
        "/api/v1/visits",
        params={"status": "Invalid Status"},
    )

    assert response.status_code == 422


def test_reversed_date_range_returns_422(
    client,
    visit_setup,
):
    login_helper(client, "visit.admin", visit_setup["password"])

    response = client.get(
        "/api/v1/visits",
        params={
            "start_date": "2026-12-31T00:00:00",
            "end_date": "2026-01-01T00:00:00",
        },
    )

    assert response.status_code == 422
    assert "start_date" in response.json()["detail"]