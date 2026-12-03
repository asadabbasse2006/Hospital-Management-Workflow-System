"""Tests for GET /api/v1/patients/{patient_business_id}/visits (Batch 9)."""

import pytest

from app.db.models import (
    DoctorProfile,
    Patient,
    Role,
    User,
    Visit,
)
from app.modules.auth.security import hash_password


@pytest.fixture(autouse=True)
def reset_auth_rate_limit():
    """Reset in-memory rate-limit state between authentication tests."""
    from app.core.rate_limit import limiter

    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def history_setup(db):
    roles = {}
    for role_name in [
        "Admin",
        "Receptionist",
        "Doctor",
        "Lab Assistant",
        "Pathologist",
        "Pharmacy Assistant",
        "Printing Assistant",
    ]:
        role = Role(name=role_name)
        db.add(role)
        roles[role_name] = role
    db.flush()

    def make_user(username, role_name, password="Passw0rd!1"):
        user = User(
            full_name=f"User {username}",
            username=username,
            password_hash=hash_password(password),
            role_id=roles[role_name].id,
            is_active=True,
        )
        db.add(user)
        return user

    admin = make_user("admin.h", "Admin")
    recep = make_user("recep.h", "Receptionist")
    dr_one = make_user("dr.one.h", "Doctor")
    dr_two = make_user("dr.two.h", "Doctor")
    lab = make_user("lab.h", "Lab Assistant")
    path = make_user("path.h", "Pathologist")
    pharm = make_user("pharm.h", "Pharmacy Assistant")
    print_ = make_user("print.h", "Printing Assistant")
    db.flush()

    db.add_all([
        DoctorProfile(user_id=dr_one.id, consultation_fee=1000),
        DoctorProfile(user_id=dr_two.id, consultation_fee=1000),
    ])

    patient = Patient(
        patient_id="PAT-HIST-001",
        patient_name="History Patient",
        phone="03009998877",
        address="Secret Address",
        cnic="3520212345678",
    )
    other_patient = Patient(
        patient_id="PAT-HIST-002",
        patient_name="Other Patient",
        phone="03001112233",
    )
    db.add_all([patient, other_patient])
    db.flush()

    # Newest-first ordering relies on created_at; give explicit times.
    from datetime import datetime, timezone

    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    visits = [
        Visit(visit_id="VIS-H-OLD", patient_id=patient.id,
              doctor_id=dr_one.id, status="Completed",
              priority="Normal", created_at=base),
        Visit(visit_id="VIS-H-MID", patient_id=patient.id,
              doctor_id=dr_two.id, status="Lab Tests",
              priority="Emergency", created_at=base.replace(day=2)),
        Visit(visit_id="VIS-H-NEW", patient_id=patient.id,
              doctor_id=dr_one.id, status="With Doctor",
              priority="Normal", created_at=base.replace(day=3)),
        Visit(visit_id="VIS-H-OTHER", patient_id=other_patient.id,
              doctor_id=dr_one.id, status="Completed",
              priority="Normal", created_at=base.replace(day=4)),
    ]
    db.add_all(visits)
    db.flush()

    return {
        "admin": admin, "recep": recep,
        "dr_one": dr_one, "dr_two": dr_two,
        "lab": lab, "path": path, "pharm": pharm, "print": print_,
        "patient": patient, "other_patient": other_patient,
        "visits": visits,
    }


def login_helper(client, username, password="Passw0rd!1"):
    res = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert res.status_code == 200
    return res.json()["csrf_token"]


def url(patient_id="PAT-HIST-001"):
    return f"/api/v1/patients/{patient_id}/visits"


def test_admin_sees_all_visits_newest_first(client, db, history_setup):
    login_helper(client, "admin.h")
    res = client.get(url())
    assert res.status_code == 200
    body = res.json()
    assert body["total"] == 3
    assert body["limit"] == 20
    assert body["offset"] == 0
    ids = [i["visit_id"] for i in body["items"]]
    assert ids == ["VIS-H-NEW", "VIS-H-MID", "VIS-H-OLD"]
    # Completed visit included; other patient's visit excluded.
    assert "VIS-H-OTHER" not in ids
    # Minimal fields only — no CNIC/phone/address/internal ids.
    item = body["items"][0]
    assert set(item) == {
        "visit_id", "status", "priority", "doctor_id",
        "doctor_name", "created_at", "closed_at",
    }
    assert item["doctor_name"] == "User dr.one.h"
    assert item["status"] == "With Doctor"


def test_receptionist_has_full_access(client, db, history_setup):
    login_helper(client, "recep.h")
    res = client.get(url())
    assert res.status_code == 200
    assert res.json()["total"] == 3


def test_doctor_sees_only_own_visits_and_total_is_scoped(
    client, db, history_setup
):
    login_helper(client, "dr.one.h")
    res = client.get(url())
    assert res.status_code == 200
    body = res.json()
    # dr.one owns VIS-H-OLD + VIS-H-NEW; dr.two's VIS-H-MID hidden —
    # and total must not leak it either.
    assert body["total"] == 2
    assert {i["visit_id"] for i in body["items"]} == {
        "VIS-H-NEW", "VIS-H-OLD",
    }


def test_doctor_with_no_own_visits_gets_empty_page(client, db, history_setup):
    login_helper(client, "dr.two.h")
    # dr.two owns only VIS-H-MID for this patient.
    res = client.get(url())
    assert res.status_code == 200
    body = res.json()
    assert body["total"] == 1
    assert [i["visit_id"] for i in body["items"]] == ["VIS-H-MID"]


def test_department_roles_denied(client, db, history_setup):
    for username in ["lab.h", "path.h", "pharm.h", "print.h"]:
        login_helper(client, username)
        res = client.get(url())
        assert res.status_code == 403, username


def test_unknown_patient_404(client, db, history_setup):
    login_helper(client, "admin.h")
    res = client.get(url("PAT-NOPE-999"))
    assert res.status_code == 404


def test_unauthenticated_401(client, db, history_setup):
    res = client.get(url())
    assert res.status_code == 401


def test_pagination_and_validation(client, db, history_setup):
    login_helper(client, "admin.h")

    res = client.get(url(), params={"limit": 2, "offset": 1})
    assert res.status_code == 200
    body = res.json()
    assert body["total"] == 3
    assert body["limit"] == 2
    assert body["offset"] == 1
    assert [i["visit_id"] for i in body["items"]] == ["VIS-H-MID", "VIS-H-OLD"]

    # limit bounds
    assert client.get(url(), params={"limit": 0}).status_code == 422
    assert client.get(url(), params={"limit": 101}).status_code == 422
    assert client.get(url(), params={"limit": -1}).status_code == 422
    # offset bound
    assert client.get(url(), params={"offset": -1}).status_code == 422

    # empty page beyond end
    res = client.get(url(), params={"offset": 99})
    assert res.status_code == 200
    assert res.json()["items"] == []
    assert res.json()["total"] == 3


def test_history_access_writes_audit_event(client, db, history_setup):
    from app.modules.audit.models import AuditLog as AuditLogModel

    login_helper(client, "admin.h")
    res = client.get(url())
    assert res.status_code == 200

    db.flush()
    events = (
        db.query(AuditLogModel)
        .filter(AuditLogModel.action == "patient.visits_viewed")
        .all()
    )
    assert len(events) == 1
    assert events[0].entity_id == "PAT-HIST-001"
    details = events[0].details or {}
    assert details.get("patient_id") == "PAT-HIST-001"
    # No sensitive payload in audit details.
    assert "cnic" not in str(details).lower()
    assert "phone" not in str(details).lower()


def test_denied_access_writes_no_success_event(client, db, history_setup):
    from app.modules.audit.models import AuditLog as AuditLogModel

    login_helper(client, "lab.h")
    res = client.get(url())
    assert res.status_code == 403
    db.flush()
    events = (
        db.query(AuditLogModel)
        .filter(AuditLogModel.action == "patient.visits_viewed")
        .all()
    )
    assert events == []
