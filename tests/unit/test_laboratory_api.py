"""Laboratory workflow, scoping and correction rules (API level)."""

from decimal import Decimal

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.core.rate_limit import limiter
from app.db.laboratory_models import (
    LabOrderHistory,
    LabOrderItem,
    LabResult,
    LabResultRevision,
    LabTest,
    Sample,
    SampleTest,
)
from app.db.models import Department, Patient, Role, User, Visit
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.auth.security import hash_password

PASSWORD = "TestPassword!123"
BASE = "/api/v1/laboratory"


@pytest.fixture(autouse=True)
def reset_rate_limit():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def env(db):
    roles = {
        name: Role(name=name)
        for name in (
            "Admin",
            "Receptionist",
            "Doctor",
            "Lab Assistant",
            "Pathologist",
        )
    }
    db.add_all(roles.values())
    db.flush()

    hem = Department(name="Hematology Lab", is_active=True)
    bio = Department(name="Biochemistry Lab", is_active=True)
    db.add_all([hem, bio])
    db.flush()

    password_hash = hash_password(PASSWORD)

    def user(username, role, department=None):
        u = User(
            full_name=username.replace(".", " ").title(),
            username=username,
            password_hash=password_hash,
            role_id=roles[role].id,
            department_id=department.id if department else None,
            is_active=True,
        )
        db.add(u)
        db.flush()
        return u

    users = {
        "admin": user("lab.admin", "Admin"),
        "reception": user("lab.reception", "Receptionist"),
        "doctor": user("lab.doctor", "Doctor"),
        "doctor2": user("lab.doctor2", "Doctor"),
        "hem": user("lab.hem", "Lab Assistant", hem),
        "hem2": user("lab.hem2", "Lab Assistant", hem),
        "bio": user("lab.bio", "Lab Assistant", bio),
        "nodept": user("lab.nodept", "Lab Assistant"),
        "path": user("lab.path", "Pathologist"),
    }

    phones = iter(range(3001112200, 3001112300))

    def patient(code):
        p = Patient(
            patient_id=code,
            patient_name=f"Patient {code}",
            phone=f"0{next(phones)}",
        )
        db.add(p)
        db.flush()
        return p

    def visit(code, doctor, status="With Doctor"):
        v = Visit(
            visit_id=code,
            patient_id=patient("PAT-" + code).id,
            doctor_id=doctor.id,
            status=status,
            priority="Normal",
        )
        db.add(v)
        db.flush()
        return v

    visits = {
        "v1": visit("VIS-LAB-1", users["doctor"]),
        "v2": visit("VIS-LAB-2", users["doctor"]),
        "other": visit("VIS-LAB-3", users["doctor2"]),
        "notwith": visit("VIS-LAB-4", users["doctor"], status="Lab Tests"),
    }

    def test(code, name, dept, specimen="Blood", fee="500.00", tat=60, active=True):
        t = LabTest(
            code=code,
            name=name,
            specimen_type=specimen,
            department_id=dept.id if dept else None,
            fee=Decimal(fee),
            estimated_tat_minutes=tat,
            is_active=active,
        )
        db.add(t)
        db.flush()
        return t

    tests = {
        "cbc": test("CBC", "Complete Blood Count", hem, fee="800.00", tat=60),
        "lft": test("LFT", "Liver Function", hem, fee="1200.00", tat=90),
        "urine": test("URINE", "Urinalysis", hem, specimen="Urine", fee="400.00"),
        "glu": test("GLU", "Glucose", bio, fee="300.00", tat=30),
        "retired": test("OLD", "Retired Test", hem, active=False),
        "nodept": test("NODEPT", "Unassigned Test", None),
    }

    return {
        "roles": roles,
        "depts": {"hem": hem, "bio": bio},
        "users": users,
        "visits": visits,
        "tests": tests,
    }


def login_as(client, username):
    client.cookies.clear()
    limiter._storage.reset()
    response = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": PASSWORD},
    )
    assert response.status_code == 200, response.text
    return {"X-CSRF-Token": response.json()["csrf_token"]}


def result(code="HGB", value="13.5", **extra):
    body = {
        "analyte_code": code,
        "analyte_name": code.title(),
        "result_value": value,
        "unit": "g/dL",
        "reference_range": "12.0-16.0",
        "abnormal_flag": False,
    }
    body.update(extra)
    return body


def place_order(client, env, test_keys, visit="v1", doctor="lab.doctor"):
    headers = login_as(client, doctor)
    response = client.post(
        f"{BASE}/orders",
        headers=headers,
        json={
            "visit_id": env["visits"][visit].visit_id,
            "test_ids": [env["tests"][k].id for k in test_keys],
            "clinical_notes": "Fever for three days",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def collect(client, item_ids, user="lab.hem", **extra):
    headers = login_as(client, user)
    return client.post(
        f"{BASE}/samples",
        headers=headers,
        json={"item_ids": item_ids, **extra},
    )


def submit(client, item_id, results=None, user="lab.hem"):
    headers = login_as(client, user)
    return client.put(
        f"{BASE}/items/{item_id}/results",
        headers=headers,
        json={"results": results or [result()]},
    )


def ready_order(client, env, test_keys=("cbc", "lft"), visit="v1"):
    """Order → one shared sample → results for every test."""
    order = place_order(client, env, test_keys, visit=visit)
    item_ids = [i["item_id"] for i in order["items"]]
    assert collect(client, item_ids).status_code == 201
    for index, item_id in enumerate(item_ids):
        assert (
            submit(
                client,
                item_id,
                [result("HGB" if index == 0 else "ALT", "13.5" if index == 0 else "40")],
            ).status_code
            == 200
        )
    return order, item_ids


def finalize(client, order_id):
    headers = login_as(client, "lab.path")
    return client.post(f"{BASE}/orders/{order_id}/finalize", headers=headers)


def finalized_report(client, env, test_keys=("cbc", "lft"), visit="v1"):
    order, item_ids = ready_order(client, env, test_keys, visit)
    response = finalize(client, order["order_id"])
    assert response.status_code == 201, response.text
    return response.json(), order, item_ids


def audit_rows(db, action=None):
    stmt = select(AuditLog).order_by(AuditLog.id)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    return list(db.execute(stmt).scalars())


# ----------------------------------------------------------------- catalog


def test_doctor_sees_only_active_tests(client, env):
    login_as(client, "lab.doctor")

    codes = {t["code"] for t in client.get(f"{BASE}/tests").json()}

    assert "CBC" in codes
    assert "OLD" not in codes


def test_lab_assistant_creates_test_in_own_department(client, db, env):
    headers = login_as(client, "lab.hem")

    response = client.post(
        f"{BASE}/tests",
        headers=headers,
        json={
            "code": "tsh",
            "name": "Thyroid Stimulating Hormone",
            "specimen_type": "Serum",
            "department_id": env["depts"]["hem"].id,
            "fee": "950.00",
            "estimated_tat_minutes": 120,
        },
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["code"] == "TSH"
    assert Decimal(body["fee"]) == Decimal("950.00")
    assert audit_rows(db, audit.LAB_TEST_CREATED)[0].details["fee"] == "950.00"


def test_lab_assistant_cannot_manage_other_departments_catalog(client, env):
    headers = login_as(client, "lab.hem")

    created = client.post(
        f"{BASE}/tests",
        headers=headers,
        json={
            "code": "NEW",
            "name": "New",
            "specimen_type": "Blood",
            "department_id": env["depts"]["bio"].id,
            "fee": "10.00",
        },
    )
    updated = client.patch(
        f"{BASE}/tests/{env['tests']['glu'].id}",
        headers=headers,
        json={"fee": "1.00"},
    )

    assert created.status_code == 404
    assert updated.status_code == 404


def test_fee_change_does_not_alter_existing_orders_and_is_audited(
    client, db, env
):
    order = place_order(client, env, ["cbc"])
    item_id = order["items"][0]["item_id"]

    headers = login_as(client, "lab.admin")
    response = client.patch(
        f"{BASE}/tests/{env['tests']['cbc'].id}",
        headers=headers,
        json={"fee": "999.00"},
    )

    assert response.status_code == 200
    item = db.get(LabOrderItem, item_id)
    db.refresh(item)
    assert item.fee == Decimal("800.00")  # snapshot taken when ordered
    details = audit_rows(db, audit.LAB_TEST_UPDATED)[0].details
    assert details["fee_from"] == "800.00"
    assert details["fee_to"] == "999.00"


def test_duplicate_test_code_is_rejected(client, env):
    headers = login_as(client, "lab.admin")

    response = client.post(
        f"{BASE}/tests",
        headers=headers,
        json={
            "code": "cbc",
            "name": "Duplicate",
            "specimen_type": "Blood",
            "department_id": env["depts"]["hem"].id,
            "fee": "1.00",
        },
    )

    assert response.status_code == 409


def test_negative_fee_is_rejected(client, env):
    headers = login_as(client, "lab.admin")

    response = client.post(
        f"{BASE}/tests",
        headers=headers,
        json={
            "code": "NEG",
            "name": "Negative",
            "specimen_type": "Blood",
            "department_id": env["depts"]["hem"].id,
            "fee": "-5.00",
        },
    )

    assert response.status_code == 422


@pytest.mark.parametrize("username", ["lab.doctor", "lab.path", "lab.reception"])
def test_other_roles_cannot_manage_catalog(client, env, username):
    headers = login_as(client, username)

    response = client.post(
        f"{BASE}/tests",
        headers=headers,
        json={
            "code": "X",
            "name": "X",
            "specimen_type": "Blood",
            "department_id": env["depts"]["hem"].id,
            "fee": "1.00",
        },
    )

    assert response.status_code == 403


# ---------------------------------------------------------------- ordering


def test_doctor_orders_several_tests_in_one_order(client, db, env):
    order = place_order(client, env, ["cbc", "lft", "glu"])

    assert order["order_code"].startswith("LO-")
    assert len(order["items"]) == 3
    by_code = {i["test_code"]: i for i in order["items"]}
    assert all(i["status"] == "Ordered" for i in order["items"])
    assert Decimal(by_code["CBC"]["fee"]) == Decimal("800.00")
    assert by_code["LFT"]["estimated_tat_minutes"] == 90
    assert by_code["GLU"]["department_id"] == env["depts"]["bio"].id
    assert order["items"][0]["results"] is None

    history = db.scalars(
        select(LabOrderHistory).where(LabOrderHistory.action == "ITEM_ORDERED")
    ).all()
    assert len(history) == 3
    assert audit_rows(db, audit.LAB_ORDER_CREATED)[0].details["tests"] == 3


def test_order_requires_visit_with_doctor(client, env):
    headers = login_as(client, "lab.doctor")

    response = client.post(
        f"{BASE}/orders",
        headers=headers,
        json={
            "visit_id": env["visits"]["notwith"].visit_id,
            "test_ids": [env["tests"]["cbc"].id],
        },
    )

    assert response.status_code == 409


def test_doctor_cannot_order_for_another_doctors_visit(client, env):
    headers = login_as(client, "lab.doctor")

    response = client.post(
        f"{BASE}/orders",
        headers=headers,
        json={
            "visit_id": env["visits"]["other"].visit_id,
            "test_ids": [env["tests"]["cbc"].id],
        },
    )

    assert response.status_code == 404


def test_inactive_or_unassigned_tests_cannot_be_ordered(client, env):
    headers = login_as(client, "lab.doctor")
    visit_id = env["visits"]["v1"].visit_id

    retired = client.post(
        f"{BASE}/orders",
        headers=headers,
        json={"visit_id": visit_id, "test_ids": [env["tests"]["retired"].id]},
    )
    unassigned = client.post(
        f"{BASE}/orders",
        headers=headers,
        json={"visit_id": visit_id, "test_ids": [env["tests"]["nodept"].id]},
    )

    assert retired.status_code == 404
    assert unassigned.status_code == 409
    assert "department" in unassigned.json()["detail"]


def test_duplicate_tests_in_one_request_are_rejected(client, env):
    headers = login_as(client, "lab.doctor")
    test_id = env["tests"]["cbc"].id

    response = client.post(
        f"{BASE}/orders",
        headers=headers,
        json={
            "visit_id": env["visits"]["v1"].visit_id,
            "test_ids": [test_id, test_id],
        },
    )

    assert response.status_code == 422


@pytest.mark.parametrize("username", ["lab.hem", "lab.path", "lab.reception"])
def test_only_doctors_can_order(client, env, username):
    headers = login_as(client, username)

    response = client.post(
        f"{BASE}/orders",
        headers=headers,
        json={
            "visit_id": env["visits"]["v1"].visit_id,
            "test_ids": [env["tests"]["cbc"].id],
        },
    )

    assert response.status_code == 403


def test_doctor_can_add_tests_but_not_duplicates(client, env):
    order = place_order(client, env, ["cbc"])
    headers = login_as(client, "lab.doctor")

    added = client.post(
        f"{BASE}/orders/{order['order_id']}/items",
        headers=headers,
        json={"test_ids": [env["tests"]["glu"].id]},
    )
    duplicate = client.post(
        f"{BASE}/orders/{order['order_id']}/items",
        headers=headers,
        json={"test_ids": [env["tests"]["cbc"].id]},
    )

    assert added.status_code == 200
    assert len(added.json()["items"]) == 2
    assert duplicate.status_code == 409


def test_cancel_needs_patient_confirmation_and_unsampled_test(client, env):
    order = place_order(client, env, ["cbc", "lft"])
    first, second = [i["item_id"] for i in order["items"]]
    headers = login_as(client, "lab.doctor")

    unconfirmed = client.post(
        f"{BASE}/items/{first}/cancel",
        headers=headers,
        json={"reason": "Patient declined", "patient_confirmed": False},
    )
    cancelled = client.post(
        f"{BASE}/items/{first}/cancel",
        headers=headers,
        json={"reason": "Patient declined", "patient_confirmed": True},
    )
    assert collect(client, [second]).status_code == 201
    headers = login_as(client, "lab.doctor")
    too_late = client.post(
        f"{BASE}/items/{second}/cancel",
        headers=headers,
        json={"reason": "Changed mind", "patient_confirmed": True},
    )

    assert unconfirmed.status_code == 422
    assert cancelled.status_code == 200
    statuses = {i["item_id"]: i["status"] for i in cancelled.json()["items"]}
    assert statuses[first] == "Cancelled"
    assert statuses[second] == "Ordered"
    assert too_late.status_code == 409


# ------------------------------------------------------------------ samples


def test_one_physical_sample_serves_several_tests(client, db, env):
    order = place_order(client, env, ["cbc", "lft"])
    item_ids = [i["item_id"] for i in order["items"]]

    response = collect(client, item_ids)

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["sample_code"].startswith("SMP-")
    assert body["patient_name"] == "Patient PAT-VIS-LAB-1"
    assert sorted(body["item_ids"]) == sorted(item_ids)
    assert db.scalars(select(Sample)).all().__len__() == 1
    assert db.scalars(select(SampleTest)).all().__len__() == 2
    items = db.scalars(
        select(LabOrderItem).where(LabOrderItem.id.in_(item_ids))
    ).all()
    assert {i.status for i in items} == {"Specimen Collected"}
    assert all(i.specimen_collected_at is not None for i in items)


def test_mixed_specimen_types_need_an_explicit_choice(client, env):
    order = place_order(client, env, ["cbc", "urine"])
    item_ids = [i["item_id"] for i in order["items"]]

    mixed = collect(client, item_ids)
    explicit = collect(client, item_ids, specimen_type="Mixed")

    assert mixed.status_code == 422
    assert explicit.status_code == 201
    assert explicit.json()["specimen_type"] == "Mixed"


def test_sample_cannot_cover_different_visits(client, env):
    first = place_order(client, env, ["cbc"], visit="v1")
    second = place_order(client, env, ["lft"], visit="v2")

    response = collect(
        client, [first["items"][0]["item_id"], second["items"][0]["item_id"]]
    )

    assert response.status_code == 422


def test_item_cannot_be_collected_twice(client, env):
    order = place_order(client, env, ["cbc"])
    item_id = order["items"][0]["item_id"]

    assert collect(client, [item_id]).status_code == 201
    assert collect(client, [item_id]).status_code == 409


def test_lab_assistant_is_limited_to_their_department(client, env):
    order = place_order(client, env, ["cbc", "glu"])
    by_code = {i["test_code"]: i["item_id"] for i in order["items"]}

    other_department = collect(client, [by_code["GLU"]], user="lab.hem")
    own_department = collect(client, [by_code["GLU"]], user="lab.bio")
    no_department = collect(client, [by_code["CBC"]], user="lab.nodept")

    assert other_department.status_code == 404
    assert own_department.status_code == 201
    assert no_department.status_code == 403


# ------------------------------------------------------------------ results


def test_results_need_a_collected_sample(client, env):
    order = place_order(client, env, ["cbc"])

    response = submit(client, order["items"][0]["item_id"])

    assert response.status_code == 409


def test_result_submission_moves_test_to_pending_verification(client, db, env):
    order = place_order(client, env, ["cbc"])
    item_id = order["items"][0]["item_id"]
    collect(client, [item_id])

    response = submit(
        client, item_id, [result("HGB", "13.5"), result("WBC", "6.1")]
    )

    assert response.status_code == 200, response.text
    item = response.json()["items"][0]
    assert item["status"] == "Pending Verification"
    assert item["result_entered_at"] is not None
    assert {r["analyte_code"] for r in item["results"]} == {"HGB", "WBC"}


def test_duplicate_analytes_are_rejected_without_saving_anything(
    client, db, env
):
    order = place_order(client, env, ["cbc"])
    item_id = order["items"][0]["item_id"]
    collect(client, [item_id])

    response = submit(client, item_id, [result("HGB", "1"), result("hgb", "2")])

    assert response.status_code == 422
    assert db.scalars(select(LabResult)).all() == []
    assert db.get(LabOrderItem, item_id).status == "Specimen Collected"


def test_only_the_departments_lab_assistant_can_enter_results(client, env):
    order = place_order(client, env, ["cbc"])
    item_id = order["items"][0]["item_id"]
    collect(client, [item_id])

    assert submit(client, item_id, user="lab.bio").status_code == 404
    assert submit(client, item_id, user="lab.nodept").status_code == 403
    assert submit(client, item_id, user="lab.hem2").status_code == 200


# --------------------------------------------------------- verify / finalize


def test_report_needs_every_test_ready_before_finalizing(client, env):
    order = place_order(client, env, ["cbc", "lft"])
    first, second = [i["item_id"] for i in order["items"]]
    collect(client, [first, second])
    submit(client, first)

    early = finalize(client, order["order_id"])
    queue = client.get(f"{BASE}/verification-queue").json()

    assert early.status_code == 409
    assert "100%" in early.json()["detail"]
    assert queue[0]["ready_to_finalize"] is False
    assert queue[0]["items_outstanding"] == 1

    submit(client, second, [result("ALT", "40")])
    login_as(client, "lab.path")
    assert client.get(f"{BASE}/verification-queue").json()[0][
        "ready_to_finalize"
    ] is True

    done = finalize(client, order["order_id"])
    assert done.status_code == 201, done.text
    report = done.json()
    assert report["report_code"].startswith("RPT-")
    assert report["status"] == "Finalized"
    assert {i["status"] for i in report["items"]} == {"Finalized"}
    assert all(i["actual_tat_minutes"] is not None for i in report["items"])
    assert all(i["results"] for i in report["items"])


def test_order_cannot_be_finalized_twice(client, env):
    _report, order, _ids = finalized_report(client, env)

    assert finalize(client, order["order_id"]).status_code == 409


@pytest.mark.parametrize("username", ["lab.doctor", "lab.hem", "lab.admin"])
def test_only_the_pathologist_can_finalize(client, env, username):
    order, _ids = ready_order(client, env, ("cbc",))
    headers = login_as(client, username)

    response = client.post(
        f"{BASE}/orders/{order['order_id']}/finalize", headers=headers
    )

    assert response.status_code == 403


def test_cancelled_tests_do_not_block_finalization(client, env):
    order = place_order(client, env, ["cbc", "lft"])
    keep, drop = [i["item_id"] for i in order["items"]]
    headers = login_as(client, "lab.doctor")
    client.post(
        f"{BASE}/items/{drop}/cancel",
        headers=headers,
        json={"reason": "Not needed", "patient_confirmed": True},
    )
    collect(client, [keep])
    submit(client, keep)

    response = finalize(client, order["order_id"])

    assert response.status_code == 201
    assert len(response.json()["items"]) == 1


def test_reverification_round_trip(client, db, env):
    order, item_ids = ready_order(client, env, ("cbc",))
    item_id = item_ids[0]

    headers = login_as(client, "lab.path")
    sent_back = client.post(
        f"{BASE}/items/{item_id}/reverify",
        headers=headers,
        json={"reason": "Hemoglobin looks implausible"},
    )
    assert sent_back.status_code == 200
    assert sent_back.json()["items"][0]["status"] == "Reverification Requested"
    assert finalize(client, order["order_id"]).status_code == 409

    login_as(client, "lab.hem")
    queue = client.get(f"{BASE}/orders").json()
    assert [q["status"] for q in queue] == ["Reverification Requested"]

    resubmitted = submit(client, item_id, [result("HGB", "14.2")])
    assert resubmitted.status_code == 200
    values = [r["result_value"] for r in resubmitted.json()["items"][0]["results"]]
    assert values == ["14.2"]  # earlier raw value replaced

    assert finalize(client, order["order_id"]).status_code == 201


def test_pathologist_cannot_reverify_before_results_exist(client, env):
    order = place_order(client, env, ["cbc"])
    headers = login_as(client, "lab.path")

    response = client.post(
        f"{BASE}/items/{order['items'][0]['item_id']}/reverify",
        headers=headers,
        json={"reason": "Too early"},
    )

    assert response.status_code == 409


# --------------------------------------------------- clinical privacy (BR-9)


def test_doctor_sees_results_only_after_finalization(client, env):
    order, item_ids = ready_order(client, env, ("cbc",))

    login_as(client, "lab.doctor")
    before = client.get(f"{BASE}/orders/{order['order_id']}").json()
    assert before["items"][0]["results"] is None
    assert before["report_id"] is None

    finalize(client, order["order_id"])
    login_as(client, "lab.doctor")
    after = client.get(f"{BASE}/orders/{order['order_id']}").json()
    assert after["items"][0]["results"][0]["result_value"] == "13.5"
    assert after["report_code"].startswith("RPT-")


def test_lab_assistant_loses_sight_of_results_after_finalization(client, env):
    order, item_ids = ready_order(client, env, ("cbc",))

    login_as(client, "lab.hem")
    before = client.get(f"{BASE}/orders/{order['order_id']}").json()
    assert before["items"][0]["results"][0]["result_value"] == "13.5"

    finalize(client, order["order_id"])
    login_as(client, "lab.hem")
    after = client.get(f"{BASE}/orders/{order['order_id']}").json()
    assert after["items"][0]["results"] is None


def test_lab_assistant_sees_only_own_department_in_order_view(client, env):
    order = place_order(client, env, ["cbc", "glu"])

    login_as(client, "lab.hem")
    hem_view = client.get(f"{BASE}/orders/{order['order_id']}").json()
    assert [i["test_code"] for i in hem_view["items"]] == ["CBC"]

    login_as(client, "lab.bio")
    bio_view = client.get(f"{BASE}/orders/{order['order_id']}").json()
    assert [i["test_code"] for i in bio_view["items"]] == ["GLU"]


def test_lab_assistant_queue_is_department_scoped(client, env):
    place_order(client, env, ["cbc", "glu"])

    login_as(client, "lab.hem")
    hem = [q["test_code"] for q in client.get(f"{BASE}/orders").json()]
    login_as(client, "lab.bio")
    bio = [q["test_code"] for q in client.get(f"{BASE}/orders").json()]
    login_as(client, "lab.nodept")
    nodept = client.get(f"{BASE}/orders")

    assert hem == ["CBC"]
    assert bio == ["GLU"]
    assert nodept.status_code == 403


def test_other_doctor_admin_and_reception_cannot_open_report(client, env):
    report, _order, _ids = finalized_report(client, env, ("cbc",))
    url = f"{BASE}/reports/{report['report_id']}"

    login_as(client, "lab.doctor2")
    assert client.get(url).status_code == 404
    for username in ("lab.admin", "lab.reception", "lab.hem"):
        login_as(client, username)
        assert client.get(url).status_code == 403

    login_as(client, "lab.doctor")
    assert client.get(url).status_code == 200


def test_doctor_lists_reports_for_own_visit_only(client, env):
    report, _order, _ids = finalized_report(client, env, ("cbc",))

    login_as(client, "lab.doctor")
    own = client.get(f"{BASE}/visits/{env['visits']['v1'].visit_id}/reports")
    other = client.get(f"{BASE}/visits/{env['visits']['other'].visit_id}/reports")

    assert [r["report_id"] for r in own.json()] == [report["report_id"]]
    assert own.json()[0]["test_count"] == 1
    assert other.status_code == 404


def test_opening_a_report_is_audited(client, db, env):
    report, _order, _ids = finalized_report(client, env, ("cbc",))
    before = len(audit_rows(db, audit.LAB_REPORT_VIEWED))

    login_as(client, "lab.doctor")
    client.get(f"{BASE}/reports/{report['report_id']}")

    rows = audit_rows(db, audit.LAB_REPORT_VIEWED)
    assert len(rows) == before + 1
    assert rows[-1].actor_username == "lab.doctor"


def test_audit_log_never_contains_clinical_values(client, db, env):
    report, _order, _ids = finalized_report(client, env, ("cbc", "lft"))
    login_as(client, "lab.doctor")
    client.get(f"{BASE}/reports/{report['report_id']}")

    dump = " ".join(str(r.details) for r in audit_rows(db))

    assert "13.5" not in dump
    assert "HGB" not in dump
    assert audit_rows(db, audit.LAB_REPORT_FINALIZED)


# ----------------------------------------------------------------- comments


def test_doctor_and_pathologist_can_comment_but_not_lab_assistant(client, env):
    report, _order, _ids = finalized_report(client, env, ("cbc",))
    url = f"{BASE}/reports/{report['report_id']}/comments"

    headers = login_as(client, "lab.doctor")
    doctor = client.post(url, headers=headers, json={"comment": "Noted."})
    headers = login_as(client, "lab.path")
    pathologist = client.post(url, headers=headers, json={"comment": "Mild."})
    headers = login_as(client, "lab.hem")
    assistant = client.post(url, headers=headers, json={"comment": "Hi"})

    assert doctor.status_code == 201
    roles = [c["author_role"] for c in pathologist.json()["comments"]]
    assert roles == ["Doctor", "Pathologist"]
    assert assistant.status_code == 403


# -------------------------------------------------------------- corrections


def request_correction(client, report_id, user="lab.doctor"):
    headers = login_as(client, user)
    return client.post(
        f"{BASE}/reports/{report_id}/corrections",
        headers=headers,
        json={"reason": "Hemoglobin unit looks wrong"},
    )


def test_correction_overwrites_value_and_keeps_history(client, db, env):
    report, _order, _ids = finalized_report(client, env, ("cbc",))
    report_id = report["report_id"]
    result_id = report["items"][0]["results"][0]["id"]

    requested = request_correction(client, report_id)
    assert requested.status_code == 201
    login_as(client, "lab.doctor")
    assert (
        client.get(f"{BASE}/reports/{report_id}").json()["status"]
        == "Correction Requested"
    )
    assert request_correction(client, report_id).status_code == 409

    headers = login_as(client, "lab.path")
    pending = client.get(f"{BASE}/corrections").json()
    assert [c["status"] for c in pending] == ["Requested"]
    done = client.post(
        f"{BASE}/corrections/{requested.json()['correction_id']}/complete",
        headers=headers,
        json={
            "corrections": [
                {"result_id": result_id, "result_value": "12.9",
                 "abnormal_flag": False}
            ],
            "resolution_note": "Transcription error",
        },
    )

    assert done.status_code == 200, done.text
    assert done.json()["status"] == "Completed"
    assert db.get(LabResult, result_id).result_value == "12.9"

    login_as(client, "lab.doctor")
    after = client.get(f"{BASE}/reports/{report_id}").json()
    assert after["status"] == "Finalized"
    assert after["last_corrected_at"] is not None
    assert after["items"][0]["results"][0]["result_value"] == "12.9"

    login_as(client, "lab.path")
    revisions = client.get(f"{BASE}/reports/{report_id}/revisions").json()
    assert [(r["previous_value"], r["new_value"]) for r in revisions] == [
        ("13.5", "12.9")
    ]
    login_as(client, "lab.doctor")
    assert client.get(f"{BASE}/reports/{report_id}/revisions").status_code == 403

    dump = " ".join(str(r.details) for r in audit_rows(db))
    assert "12.9" not in dump and "13.5" not in dump


def test_previous_value_is_not_kept_when_history_is_disabled(
    client, db, env, monkeypatch
):
    monkeypatch.setattr(settings, "lab_retain_correction_history", False)
    report, _order, _ids = finalized_report(client, env, ("cbc",))
    result_id = report["items"][0]["results"][0]["id"]
    correction = request_correction(client, report["report_id"]).json()

    headers = login_as(client, "lab.path")
    done = client.post(
        f"{BASE}/corrections/{correction['correction_id']}/complete",
        headers=headers,
        json={"corrections": [{"result_id": result_id, "result_value": "12.9"}]},
    )

    assert done.status_code == 200
    assert db.scalars(select(LabResultRevision)).all() == []
    assert db.get(LabResult, result_id).result_value == "12.9"


def test_rejected_correction_restores_the_report(client, env):
    report, _order, _ids = finalized_report(client, env, ("cbc",))
    correction = request_correction(client, report["report_id"]).json()

    headers = login_as(client, "lab.path")
    rejected = client.post(
        f"{BASE}/corrections/{correction['correction_id']}/reject",
        headers=headers,
        json={"resolution_note": "Value confirmed on re-run"},
    )
    again = client.post(
        f"{BASE}/corrections/{correction['correction_id']}/reject",
        headers=headers,
        json={"resolution_note": "Second try"},
    )

    assert rejected.status_code == 200
    assert rejected.json()["status"] == "Rejected"
    assert again.status_code == 409
    login_as(client, "lab.path")
    assert (
        client.get(f"{BASE}/reports/{report['report_id']}").json()["status"]
        == "Finalized"
    )
    # a new request is possible once the earlier one is closed
    assert request_correction(client, report["report_id"]).status_code == 201


def test_only_the_ordering_doctor_can_request_a_correction(client, env):
    report, _order, _ids = finalized_report(client, env, ("cbc",))

    assert request_correction(client, report["report_id"], "lab.doctor2").status_code == 404
    assert request_correction(client, report["report_id"], "lab.path").status_code == 403
    assert request_correction(client, report["report_id"], "lab.hem").status_code == 403


def test_correction_must_target_results_of_that_report(client, env):
    report, _order, _ids = finalized_report(client, env, ("cbc",))
    other, _o, _i = finalized_report(client, env, ("lft",), visit="v2")
    foreign_result = other["items"][0]["results"][0]["id"]
    correction = request_correction(client, report["report_id"]).json()

    headers = login_as(client, "lab.path")
    response = client.post(
        f"{BASE}/corrections/{correction['correction_id']}/complete",
        headers=headers,
        json={"corrections": [{"result_id": foreign_result, "result_value": "1"}]},
    )

    assert response.status_code == 422


def test_doctor_sees_only_own_corrections(client, env):
    report, _order, _ids = finalized_report(client, env, ("cbc",))
    request_correction(client, report["report_id"])

    login_as(client, "lab.doctor")
    own = client.get(f"{BASE}/corrections", params={"status": "Requested"})
    login_as(client, "lab.doctor2")
    other = client.get(f"{BASE}/corrections", params={"status": "Requested"})

    assert len(own.json()) == 1
    assert other.json() == []
