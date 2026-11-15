
import pytest

from app.db.models import Role, User
from app.core.rate_limit import limiter
from app.modules.auth.security import hash_password


@pytest.fixture(autouse=True)
def reset_medicine_rate_limit():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def medicine_api_setup(db):
    roles = {}

    for role_name in [
        "Admin",
        "Pharmacy Assistant",
        "Receptionist",
        "Doctor",
    ]:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role

    db.flush()

    password = "Medicine!Password123"
    users = {}

    for role_name, username in [
        ("Admin", "medicine.admin"),
        ("Pharmacy Assistant", "medicine.pharmacy"),
        ("Receptionist", "medicine.receptionist"),
        ("Doctor", "medicine.doctor"),
    ]:
        user = User(
            full_name=f"Medicine {role_name}",
            username=username,
            password_hash=hash_password(password),
            role_id=roles[role_name].id,
            is_active=True,
        )
        db.add(user)
        users[role_name] = user

    db.flush()

    return {
        "users": users,
        "password": password,
    }


def login_medicine_user(client, username, password):
    response = client.post(
        "/api/v1/auth/login",
        json={
            "username": username,
            "password": password,
        },
    )

    assert response.status_code == 200
    return response.json()["csrf_token"]


def create_medicine_category(client, csrf_token, name="Antibiotics"):
    return client.post(
        "/api/v1/pharmacy/medicines/categories",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "name": name,
            "description": "Medicine API test category",
        },
    )


def create_medicine(client, csrf_token, category_id):
    return client.post(
        "/api/v1/pharmacy/medicines",
        headers={"X-CSRF-Token": csrf_token},
        json={
            "medicine_code": "MED-API-001",
            "generic_name": "Paracetamol",
            "brand_name": "Panadol",
            "category_id": category_id,
            "strength": "500 mg",
            "dosage_form": "Tablet",
            "manufacturer": "Test Manufacturer",
            "unit_of_measure": "Tablet",
            "selling_price": "25.00",
            "reorder_level": 20,
            "requires_prescription": False,
        },
    )


def test_admin_can_create_medicine_category(
    client,
    medicine_api_setup,
):
    csrf_token = login_medicine_user(
        client,
        medicine_api_setup["users"]["Admin"].username,
        medicine_api_setup["password"],
    )

    response = create_medicine_category(client, csrf_token)

    assert response.status_code == 201

    data = response.json()

    assert data["name"] == "Antibiotics"
    assert data["is_active"] is True
    assert data["id"] > 0


def test_pharmacy_assistant_can_create_medicine(
    client,
    medicine_api_setup,
):
    csrf_token = login_medicine_user(
        client,
        medicine_api_setup["users"]["Pharmacy Assistant"].username,
        medicine_api_setup["password"],
    )

    category_response = create_medicine_category(
        client,
        csrf_token,
    )

    assert category_response.status_code == 201

    category_id = category_response.json()["id"]

    response = create_medicine(
        client,
        csrf_token,
        category_id,
    )

    assert response.status_code == 201

    data = response.json()

    assert data["medicine_code"] == "MED-API-001"
    assert data["generic_name"] == "Paracetamol"
    assert data["brand_name"] == "Panadol"
    assert data["category_id"] == category_id
    assert data["selling_price"] == "25.00"
    assert data["is_active"] is True


def test_pharmacy_assistant_can_list_medicines(
    client,
    medicine_api_setup,
):
    csrf_token = login_medicine_user(
        client,
        medicine_api_setup["users"]["Pharmacy Assistant"].username,
        medicine_api_setup["password"],
    )

    category_response = create_medicine_category(
        client,
        csrf_token,
    )

    category_id = category_response.json()["id"]

    medicine_response = create_medicine(
        client,
        csrf_token,
        category_id,
    )

    assert medicine_response.status_code == 201

    response = client.get(
        "/api/v1/pharmacy/medicines",
    )

    assert response.status_code == 200
    assert len(response.json()) == 1
    assert response.json()[0]["medicine_code"] == "MED-API-001"


def test_medicine_search_by_generic_name(
    client,
    medicine_api_setup,
):
    csrf_token = login_medicine_user(
        client,
        medicine_api_setup["users"]["Admin"].username,
        medicine_api_setup["password"],
    )

    category_response = create_medicine_category(
        client,
        csrf_token,
    )

    create_medicine(
        client,
        csrf_token,
        category_response.json()["id"],
    )

    response = client.get(
        "/api/v1/pharmacy/medicines",
        params={"search": "Paracetamol"},
    )

    assert response.status_code == 200
    assert len(response.json()) == 1


@pytest.mark.parametrize(
    "role_name",
    ["Receptionist", "Doctor"],
)
def test_unauthorized_roles_cannot_access_medicines(
    client,
    medicine_api_setup,
    role_name,
):
    login_medicine_user(
        client,
        medicine_api_setup["users"][role_name].username,
        medicine_api_setup["password"],
    )

    response = client.get(
        "/api/v1/pharmacy/medicines",
    )

    assert response.status_code == 403


def test_unauthenticated_user_cannot_access_medicines(client):
    response = client.get(
        "/api/v1/pharmacy/medicines",
    )

    assert response.status_code == 401


def test_create_medicine_requires_csrf_token(
    client,
    medicine_api_setup,
):
    login_medicine_user(
        client,
        medicine_api_setup["users"]["Admin"].username,
        medicine_api_setup["password"],
    )

    response = client.post(
        "/api/v1/pharmacy/medicines/categories",
        json={
            "name": "CSRF Test",
            "description": "Testing CSRF protection",
        },
    )

    assert response.status_code == 403


def test_duplicate_medicine_code_returns_conflict(
    client,
    medicine_api_setup,
):
    csrf_token = login_medicine_user(
        client,
        medicine_api_setup["users"]["Admin"].username,
        medicine_api_setup["password"],
    )

    category_response = create_medicine_category(
        client,
        csrf_token,
    )

    category_id = category_response.json()["id"]

    first_response = create_medicine(
        client,
        csrf_token,
        category_id,
    )

    assert first_response.status_code == 201

    second_response = create_medicine(
        client,
        csrf_token,
        category_id,
    )

    assert second_response.status_code == 409


def test_invalid_category_returns_not_found(
    client,
    medicine_api_setup,
):
    csrf_token = login_medicine_user(
        client,
        medicine_api_setup["users"]["Admin"].username,
        medicine_api_setup["password"],
    )

    response = create_medicine(
        client,
        csrf_token,
        999999,
    )

    assert response.status_code == 404
