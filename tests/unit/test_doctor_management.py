
from decimal import Decimal

import pytest

from app.core.rate_limit import limiter
from app.db.models import DoctorProfile, Role, User
from app.main import app
from app.modules.auth.security import hash_password

@pytest.fixture(autouse=True)
def reset_rate_limit_storage():
    """Isolate rate-limit storage between tests."""
    limiter._storage.reset()
    yield
    limiter._storage.reset()

@pytest.fixture
def doctor_setup(db):
    roles = {}

    for role_name in ["Admin", "Doctor", "Receptionist"]:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role

    db.flush()

    admin = User(
        full_name="Admin User",
        username="admin.doctors",
        password_hash=hash_password("AdminPass!1"),
        role_id=roles["Admin"].id,
        is_active=True,
    )

    doctor = User(
        full_name="Dr. Alpha",
        username="doctor.alpha",
        password_hash=hash_password("DoctorPass!1"),
        role_id=roles["Doctor"].id,
        is_active=True,
    )

    inactive_doctor = User(
        full_name="Dr. Inactive",
        username="doctor.inactive",
        password_hash=hash_password("DoctorPass!2"),
        role_id=roles["Doctor"].id,
        is_active=False,
    )

    receptionist = User(
        full_name="Receptionist User",
        username="recep.doctors",
        password_hash=hash_password("RecepPass!1"),
        role_id=roles["Receptionist"].id,
        is_active=True,
    )

    db.add_all([admin, doctor, inactive_doctor, receptionist])
    db.flush()

    doctor_profile = DoctorProfile(
        user_id=doctor.id,
        consultation_fee=Decimal("1000.00"),
    )

    inactive_profile = DoctorProfile(
        user_id=inactive_doctor.id,
        consultation_fee=Decimal("1500.00"),
    )

    db.add_all([doctor_profile, inactive_profile])
    db.flush()

    return {
        "admin": admin,
        "doctor": doctor,
        "doctor_profile": doctor_profile,
        "inactive_doctor": inactive_doctor,
        "inactive_profile": inactive_profile,
        "receptionist": receptionist,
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


def login_admin(client):
    return login_helper(
        client,
        "admin.doctors",
        "AdminPass!1",
    )


def test_doctor_routes_registered_in_openapi():
    paths = app.openapi()["paths"]

    assert "/api/v1/doctors" in paths
    assert "/api/v1/doctors/{doctor_id}" in paths
    assert "/api/v1/doctors/{doctor_id}/fee" in paths


def test_admin_can_list_doctors(client, doctor_setup):
    login_admin(client)

    response = client.get("/api/v1/doctors")

    assert response.status_code == 200, response.text

    doctors = response.json()

    assert len(doctors) == 2
    assert doctors[0]["full_name"] == "Dr. Alpha"
    assert doctors[0]["consultation_fee"] == "1000.00"


def test_admin_can_filter_doctors_by_active_status(client, doctor_setup):
    login_admin(client)

    response = client.get(
        "/api/v1/doctors",
        params={"is_active": "false"},
    )

    assert response.status_code == 200, response.text
    assert len(response.json()) == 1
    assert response.json()[0]["full_name"] == "Dr. Inactive"


def test_admin_can_search_doctors(client, doctor_setup):
    login_admin(client)

    response = client.get(
        "/api/v1/doctors",
        params={"search": "Alpha"},
    )

    assert response.status_code == 200, response.text
    assert len(response.json()) == 1
    assert response.json()[0]["username"] == "doctor.alpha"


def test_admin_can_get_doctor_profile(client, doctor_setup):
    login_admin(client)

    profile_id = doctor_setup["doctor_profile"].id

    response = client.get(f"/api/v1/doctors/{profile_id}")

    assert response.status_code == 200, response.text
    assert response.json()["full_name"] == "Dr. Alpha"
    assert response.json()["consultation_fee"] == "1000.00"


def test_missing_doctor_profile_returns_404(client, doctor_setup):
    login_admin(client)

    response = client.get("/api/v1/doctors/999999")

    assert response.status_code == 404


def test_admin_can_update_doctor_fee(client, doctor_setup):
    csrf_token = login_admin(client)

    profile_id = doctor_setup["doctor_profile"].id

    response = client.patch(
        f"/api/v1/doctors/{profile_id}/fee",
        json={"consultation_fee": "2500.00"},
        headers={"X-CSRF-Token": csrf_token},
    )

    assert response.status_code == 200, response.text
    assert response.json()["consultation_fee"] == "2500.00"


def test_negative_consultation_fee_is_rejected(client, doctor_setup):
    csrf_token = login_admin(client)

    profile_id = doctor_setup["doctor_profile"].id

    response = client.patch(
        f"/api/v1/doctors/{profile_id}/fee",
        json={"consultation_fee": "-100.00"},
        headers={"X-CSRF-Token": csrf_token},
    )

    assert response.status_code == 422


def test_consultation_fee_with_more_than_two_decimals_is_rejected(
    client,
    doctor_setup,
):
    csrf_token = login_admin(client)

    profile_id = doctor_setup["doctor_profile"].id

    response = client.patch(
        f"/api/v1/doctors/{profile_id}/fee",
        json={"consultation_fee": "1000.123"},
        headers={"X-CSRF-Token": csrf_token},
    )

    assert response.status_code == 422


def test_fee_update_requires_csrf_token(client, doctor_setup):
    login_admin(client)

    profile_id = doctor_setup["doctor_profile"].id

    response = client.patch(
        f"/api/v1/doctors/{profile_id}/fee",
        json={"consultation_fee": "2000.00"},
    )

    assert response.status_code == 403


def test_receptionist_can_list_doctors_but_cannot_manage_profiles_or_fees(
    client,
    doctor_setup,
):
    csrf_token = login_helper(
        client,
        "recep.doctors",
        "RecepPass!1",
    )

    list_response = client.get("/api/v1/doctors")
    assert list_response.status_code == 200

    profile_id = doctor_setup["doctor_profile"].id
    detail_response = client.get(f"/api/v1/doctors/{profile_id}")
    assert detail_response.status_code == 403

    fee_response = client.patch(
        f"/api/v1/doctors/{profile_id}/fee",
        json={"consultation_fee": "2000.00"},
        headers={"X-CSRF-Token": csrf_token},
    )
    assert fee_response.status_code == 403


def test_doctor_cannot_access_doctor_management(
    client,
    doctor_setup,
):
    login_helper(
        client,
        "doctor.alpha",
        "DoctorPass!1",
    )

    response = client.get("/api/v1/doctors")

    assert response.status_code == 403


def test_unauthenticated_user_cannot_access_doctor_management(
    client,
):
    response = client.get("/api/v1/doctors")

    assert response.status_code == 401
