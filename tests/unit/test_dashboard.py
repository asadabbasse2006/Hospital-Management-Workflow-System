
import pytest

from app.core.rate_limit import limiter
from app.db.models import (
    Appointment,
    Consultation,
    Department,
    Patient,
    Role,
    User,
    Visit,
)
from app.modules.auth.security import hash_password


@pytest.fixture(autouse=True)
def reset_dashboard_rate_limit():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def dashboard_setup(db):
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

    for name in role_names:
        role = Role(name=name)
        db.add(role)
        roles[name] = role

    department = Department(name="Laboratory", is_active=True)
    db.add(department)
    db.flush()

    users = {}

    for role_name in role_names:
        username = role_name.lower().replace(" ", ".")
        user = User(
            full_name=f"Test {role_name}",
            username=username,
            password_hash=hash_password("TestPass!123"),
            role_id=roles[role_name].id,
            department_id=(
                department.id
                if role_name == "Lab Assistant"
                else None
            ),
            is_active=True,
        )
        db.add(user)
        users[role_name] = user

    db.flush()

    # Create a second doctor so every Visit has a valid doctor_id.
    doctor_two = User(
        full_name="Test Other Doctor",
        username="other.doctor",
        password_hash=hash_password("TestPass!123"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )
    db.add(doctor_two)
    db.flush()

    patient = Patient(
        patient_id="DASH-PAT-001",
        patient_name="Dashboard Test Patient",
        phone="03001234567",
        address="Test Address",
    )
    db.add(patient)
    db.flush()

    doctor_one = users["Doctor"]

    visit_one = Visit(
        visit_id="DASH-VIS-001",
        patient_id=patient.id,
        doctor_id=doctor_one.id,
        status="With Doctor",
        priority="Normal",
    )

    visit_two = Visit(
        visit_id="DASH-VIS-002",
        patient_id=patient.id,
        doctor_id=doctor_two.id,
        status="Receptionist",
        priority="Normal",
    )

    db.add_all([visit_one, visit_two])
    db.flush()

    return {
        "roles": roles,
        "users": users,
        "doctor_two": doctor_two,
        "department": department,
        "patient": patient,
        "visit_one": visit_one,
        "visit_two": visit_two,
    }


def login_dashboard_user(client, role_name):
    username = role_name.lower().replace(" ", ".")

    response = client.post(
        "/api/v1/auth/login",
        json={
            "username": username,
            "password": "TestPass!123",
        },
    )

    assert response.status_code == 200
    return response


DASHBOARD_ENDPOINTS = {
    "Admin": "/api/v1/dashboard/admin",
    "Receptionist": "/api/v1/dashboard/receptionist",
    "Doctor": "/api/v1/dashboard/doctor",
    "Pharmacy Assistant": "/api/v1/dashboard/pharmacy",
    "Lab Assistant": "/api/v1/dashboard/laboratory",
    "Pathologist": "/api/v1/dashboard/laboratory",
}


@pytest.mark.parametrize(
    "role_name,endpoint",
    DASHBOARD_ENDPOINTS.items(),
)
def test_authorized_role_can_access_own_dashboard(
    client,
    dashboard_setup,
    role_name,
    endpoint,
):
    login_dashboard_user(client, role_name)

    response = client.get(endpoint)

    assert response.status_code == 200


@pytest.mark.parametrize(
    "role_name,endpoint",
    [
        ("Receptionist", "/api/v1/dashboard/admin"),
        ("Doctor", "/api/v1/dashboard/receptionist"),
        ("Pharmacy Assistant", "/api/v1/dashboard/doctor"),
        ("Lab Assistant", "/api/v1/dashboard/pharmacy"),
        ("Pathologist", "/api/v1/dashboard/doctor"),
        ("Printing Assistant", "/api/v1/dashboard/admin"),
    ],
)
def test_wrong_role_cannot_access_dashboard(
    client,
    dashboard_setup,
    role_name,
    endpoint,
):
    login_dashboard_user(client, role_name)

    response = client.get(endpoint)

    assert response.status_code == 403


def test_dashboard_requires_authentication(client):
    response = client.get("/api/v1/dashboard/admin")

    assert response.status_code == 401


def test_doctor_dashboard_only_counts_own_active_visits(
    client,
    dashboard_setup,
):
    login_dashboard_user(client, "Doctor")

    response = client.get("/api/v1/dashboard/doctor")

    assert response.status_code == 200

    data = response.json()

    assert data["assigned_active_visits"] == 1
    assert data["pending_consultations"] == 1
    assert data["completed_consultations"] == 0
