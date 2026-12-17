"""End-to-end integration tests for structured doctor prescriptions, laboratory
orders, pharmacy queue & dispensing, printing visit slip, and RBAC/audit rules.
"""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.core.rate_limit import limiter
from app.db.laboratory_models import LabOrder, LabTest
from app.db.models import (
    Department,
    DoctorProfile,
    Medicine,
    MedicineCategory,
    Patient,
    Prescription,
    Role,
    StockBatch,
    Supplier,
    User,
)
from app.modules.audit import service as audit
from app.modules.audit.models import AuditLog
from app.modules.auth.security import hash_password
from app.modules.patients.schemas import CreateVisitRequest
from app.modules.patients.service import (
    create_visit_for_existing_patient,
    transition_visit,
)

PASSWORD = "ClinicalPass!2026"


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    limiter._storage.reset()
    yield
    limiter._storage.reset()


@pytest.fixture
def clinical_env(db):
    role_names = (
        "Admin",
        "Receptionist",
        "Doctor",
        "Lab Assistant",
        "Pathologist",
        "Pharmacy Assistant",
        "Printing Assistant",
    )
    roles = {name: Role(name=name) for name in role_names}
    db.add_all(roles.values())
    db.flush()

    hem_dept = Department(name="Clinical Hematology", is_active=True)
    bio_dept = Department(name="Clinical Biochemistry", is_active=True)
    db.add_all([hem_dept, bio_dept])
    db.flush()

    pw_hash = hash_password(PASSWORD)

    def make_user(username: str, role: str, full_name: str, dept=None) -> User:
        u = User(
            full_name=full_name,
            username=username,
            password_hash=pw_hash,
            role_id=roles[role].id,
            department_id=dept.id if dept else None,
            is_active=True,
        )
        db.add(u)
        db.flush()
        return u

    users = {
        "admin": make_user("clin.admin", "Admin", "Clinical Admin"),
        "reception": make_user("clin.recep", "Receptionist", "Sara Reception"),
        "doctor1": make_user("clin.dr1", "Doctor", "Dr. Amina Khan"),
        "doctor2": make_user("clin.dr2", "Doctor", "Dr. Bilal Raza"),
        "lab_hem": make_user("clin.lab.hem", "Lab Assistant", "Hamza Lab", hem_dept),
        "lab_bio": make_user("clin.lab.bio", "Lab Assistant", "Zainab Bio", bio_dept),
        "pathologist": make_user("clin.path", "Pathologist", "Dr. Nadia Pathologist"),
        "pharmacy": make_user("clin.pharm", "Pharmacy Assistant", "Usman Pharmacist"),
        "printing": make_user("clin.print", "Printing Assistant", "Tariq Printing"),
    }

    db.add_all(
        [
            DoctorProfile(user_id=users["doctor1"].id, consultation_fee=Decimal("1500.00")),
            DoctorProfile(user_id=users["doctor2"].id, consultation_fee=Decimal("1500.00")),
        ]
    )
    db.flush()

    patient = Patient(
        patient_id="PAT-CLIN-001",
        patient_name="Ayesha Siddiqui",
        phone="+923009998877",
        gender="Female",
        address="Model Town",
    )
    db.add(patient)
    db.flush()

    category = MedicineCategory(
        name="Analgesics & Antibiotics",
        description="Clinical workflow test category",
        is_active=True,
    )
    db.add(category)
    db.flush()

    med_amox = Medicine(
        medicine_code="MED-AMOX-500",
        generic_name="Amoxicillin",
        brand_name="Amoxil",
        category_id=category.id,
        strength="500 mg",
        dosage_form="Capsule",
        manufacturer="Clinical Pharma",
        unit_of_measure="capsule",
        selling_price=Decimal("25.00"),
        reorder_level=10,
        requires_prescription=True,
        is_active=True,
    )
    med_para = Medicine(
        medicine_code="MED-PARA-500",
        generic_name="Paracetamol",
        brand_name="Calpol",
        category_id=category.id,
        strength="500 mg",
        dosage_form="Tablet",
        manufacturer="Clinical Pharma",
        unit_of_measure="tablet",
        selling_price=Decimal("10.00"),
        reorder_level=20,
        requires_prescription=True,
        is_active=True,
    )
    med_inactive = Medicine(
        medicine_code="MED-OLD-100",
        generic_name="Retired Drug",
        category_id=category.id,
        strength="100 mg",
        dosage_form="Tablet",
        unit_of_measure="tablet",
        selling_price=Decimal("5.00"),
        reorder_level=5,
        requires_prescription=True,
        is_active=False,
    )
    db.add_all([med_amox, med_para, med_inactive])
    db.flush()

    supplier = Supplier(
        name="Clinical Med Distributors",
        contact_person="Kamran",
        phone="+923001110000",
        is_active=True,
    )
    db.add(supplier)
    db.flush()

    future_expiry = date.today() + timedelta(days=365)
    db.add_all(
        [
            StockBatch(
                medicine_id=med_amox.id,
                batch_number="BATCH-AMOX-A1",
                expiry_date=future_expiry,
                received_quantity=Decimal("100.000"),
                available_quantity=Decimal("100.000"),
                purchase_cost=Decimal("15.00"),
                received_by_user_id=users["pharmacy"].id,
            ),
            StockBatch(
                medicine_id=med_para.id,
                batch_number="BATCH-PARA-B1",
                expiry_date=future_expiry,
                received_quantity=Decimal("80.000"),
                available_quantity=Decimal("80.000"),
                purchase_cost=Decimal("5.00"),
                received_by_user_id=users["pharmacy"].id,
            ),
        ]
    )

    test_cbc = LabTest(
        code="CBC-CLIN",
        name="Complete Blood Count",
        category="Hematology",
        specimen_type="Whole Blood",
        department_id=hem_dept.id,
        fee=Decimal("850.00"),
        estimated_tat_minutes=60,
        is_active=True,
    )
    test_crp = LabTest(
        code="CRP-CLIN",
        name="C-Reactive Protein",
        category="Hematology",
        specimen_type="Whole Blood",
        department_id=hem_dept.id,
        fee=Decimal("1100.00"),
        estimated_tat_minutes=90,
        is_active=True,
    )
    test_lft = LabTest(
        code="LFT-CLIN",
        name="Liver Function Profile",
        category="Biochemistry",
        specimen_type="Serum",
        department_id=bio_dept.id,
        fee=Decimal("1400.00"),
        estimated_tat_minutes=120,
        is_active=True,
    )
    db.add_all([test_cbc, test_crp, test_lft])
    db.flush()

    def make_visit_with_doctor(doctor_key: str = "doctor1", priority: str = "Normal") -> str:
        created = create_visit_for_existing_patient(
            db,
            patient.patient_id,
            CreateVisitRequest(doctor_id=users[doctor_key].id, priority=priority),
            users["reception"].id,
        )
        v_id = created.visit.visit_id
        transition_visit(
            db,
            v_id,
            "With Doctor",
            "Receptionist",
            users["reception"].id,
            "Patient sent to consultation room",
        )
        return v_id

    return {
        "users": users,
        "patient": patient,
        "medicines": {"amox": med_amox, "para": med_para, "inactive": med_inactive},
        "tests": {"cbc": test_cbc, "crp": test_crp, "lft": test_lft},
        "make_visit": make_visit_with_doctor,
    }


def login(client, username: str) -> dict[str, str]:
    client.cookies.clear()
    limiter._storage.reset()
    res = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": PASSWORD},
    )
    assert res.status_code == 200, res.text
    return {"X-CSRF-Token": res.json()["csrf_token"]}


# ---------------------------------------------------------------------------
# 1. Doctor Consultation Orders (Single/Multi Meds, Single/Multi Labs, Both, Neither)
# ---------------------------------------------------------------------------


def test_doctor_prescribes_single_medication_routes_to_pharmacy_without_lab_order(
    client, db, clinical_env
):
    visit_id = clinical_env["make_visit"]()
    headers = login(client, "clin.dr1")

    formulary_res = client.get("/api/v1/pharmacy/prescriptions/formulary")
    assert formulary_res.status_code == 200
    codes = {m["medicine_code"] for m in formulary_res.json()}
    assert "MED-AMOX-500" in codes
    assert "MED-OLD-100" not in codes  # inactive excluded

    finalize_res = client.post(
        f"/api/v1/consultations/visits/{visit_id}/finalize",
        headers=headers,
        json={
            "chief_complaint": "Sore throat and fever",
            "diagnosis": "Acute bacterial pharyngitis",
            "treatment_plan": "Oral antibiotic course",
            "follow_up_notes": "Review in 5 days if symptoms persist",
            "prescription_notes": "Complete the full antibiotic course.",
            "medications": [
                {
                    "medicine_id": clinical_env["medicines"]["amox"].id,
                    "dosage": "1 capsule",
                    "dosage_unit": "capsule",
                    "route": "Oral",
                    "frequency": "Three times daily",
                    "duration_days": 5,
                    "quantity": "15.000",
                    "instructions": "Take after meals with water",
                }
            ],
            "lab_tests": [],
        },
    )
    assert finalize_res.status_code == 200, finalize_res.text
    body = finalize_res.json()
    assert body["consultation"]["status"] == "Completed"
    assert body["visit_status"] == "Pharmacy"
    assert body["prescription"]["status"] == "Issued"
    assert body["prescription"]["fulfillment_status"] == "Pending"
    assert body["prescription"]["visit_id"] == visit_id
    assert body["prescription"]["patient_business_id"] == "PAT-CLIN-001"
    assert body["prescription"]["doctor_name"] == "Dr. Amina Khan"
    assert len(body["prescription"]["items"]) == 1
    assert body["prescription"]["items"][0]["dosage"] == "1 capsule"
    assert body["lab_order"] is None

    # Verify zero laboratory orders were created for this visit
    lab_count = db.scalars(select(LabOrder)).all()
    assert lab_count == []


def test_doctor_orders_single_and_multiple_lab_tests_without_medications(
    client, db, clinical_env
):
    # Single lab test
    v1 = clinical_env["make_visit"]()
    headers = login(client, "clin.dr1")

    r1 = client.post(
        f"/api/v1/consultations/visits/{v1}/finalize",
        headers=headers,
        json={
            "chief_complaint": "Persistent fatigue",
            "diagnosis": "Suspected anemia",
            "medications": [],
            "lab_tests": [
                {
                    "test_id": clinical_env["tests"]["cbc"].id,
                    "priority": "Urgent",
                    "instructions": "Check hemoglobin and platelet count",
                }
            ],
        },
    )
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    assert d1["visit_status"] == "Lab Tests"
    assert d1["prescription"] is None
    assert len(d1["lab_order"]["items"]) == 1
    assert d1["lab_order"]["items"][0]["priority"] == "Urgent"
    assert d1["lab_order"]["items"][0]["instructions"] == "Check hemoglobin and platelet count"

    # Multiple lab tests on a second visit
    v2 = clinical_env["make_visit"]()
    r2 = client.post(
        f"/api/v1/consultations/visits/{v2}/finalize",
        headers=headers,
        json={
            "chief_complaint": "High-grade fever and right upper quadrant pain",
            "diagnosis": "Rule out hepatobiliary infection",
            "medications": [],
            "lab_clinical_notes": "Expedite hematology and liver panel",
            "lab_tests": [
                {
                    "test_id": clinical_env["tests"]["cbc"].id,
                    "priority": "STAT",
                    "instructions": "Immediate WBC differential",
                },
                {
                    "test_id": clinical_env["tests"]["lft"].id,
                    "priority": "Routine",
                    "instructions": "Morning sample preferred",
                },
            ],
        },
    )
    assert r2.status_code == 200, r2.text
    d2 = r2.json()
    assert d2["visit_status"] == "Lab Tests"
    assert d2["prescription"] is None
    assert len(d2["lab_order"]["items"]) == 2
    priorities = {i["test_code"]: i["priority"] for i in d2["lab_order"]["items"]}
    assert priorities == {"CBC-CLIN": "STAT", "LFT-CLIN": "Routine"}

    # Verify zero prescriptions exist across both lab-only visits
    assert db.scalars(select(Prescription)).all() == []


def test_doctor_completes_consultation_without_orders_creates_no_empty_tasks(
    client, db, clinical_env
):
    visit_id = clinical_env["make_visit"]()
    headers = login(client, "clin.dr1")

    res = client.post(
        f"/api/v1/consultations/visits/{visit_id}/finalize",
        headers=headers,
        json={
            "chief_complaint": "Mild tension headache",
            "diagnosis": "Benign tension headache",
            "treatment_plan": "Hydration, rest, and ergonomic advice",
            "medications": [],
            "lab_tests": [],
            "next_stage_when_no_orders": "Printing",
        },
    )
    assert res.status_code == 200, res.text
    payload = res.json()
    assert payload["visit_status"] == "Printing"
    assert payload["prescription"] is None
    assert payload["lab_order"] is None
    assert db.scalars(select(Prescription)).all() == []
    assert db.scalars(select(LabOrder)).all() == []


def test_draft_retry_idempotency_and_unauthorized_order_rejection(
    client, db, clinical_env
):
    visit_id = clinical_env["make_visit"]()

    # Unauthorized roles cannot save or finalize clinical orders
    for bad_user in ("clin.recep", "clin.pharm", "clin.print"):
        bad_headers = login(client, bad_user)
        denied = client.post(
            f"/api/v1/consultations/visits/{visit_id}/finalize",
            headers=bad_headers,
            json={"medications": [], "lab_tests": []},
        )
        assert denied.status_code == 403

    # Unassigned doctor cannot order on doctor1's visit
    other_dr_headers = login(client, "clin.dr2")
    unassigned = client.post(
        f"/api/v1/consultations/visits/{visit_id}/finalize",
        headers=other_dr_headers,
        json={"medications": [], "lab_tests": []},
    )
    assert unassigned.status_code == 404

    # Server-side validation rejects blank dosage or duplicate lab tests
    dr1_headers = login(client, "clin.dr1")
    invalid_med = client.post(
        f"/api/v1/consultations/visits/{visit_id}/finalize",
        headers=dr1_headers,
        json={
            "medications": [
                {
                    "medicine_id": clinical_env["medicines"]["amox"].id,
                    "dosage": "   ",
                    "frequency": "Twice daily",
                    "quantity": "10",
                }
            ],
            "lab_tests": [],
        },
    )
    assert invalid_med.status_code == 422

    # Saving draft orders twice replaces draft items cleanly without duplicates
    draft_payload = {
        "chief_complaint": "Fever",
        "medications": [
            {
                "medicine_id": clinical_env["medicines"]["para"].id,
                "dosage": "1 tablet",
                "route": "Oral",
                "frequency": "Every 6 hours",
                "duration_days": 3,
                "quantity": "12",
            }
        ],
    }
    d1 = client.put(
        f"/api/v1/consultations/visits/{visit_id}/orders-draft",
        headers=dr1_headers,
        json=draft_payload,
    )
    assert d1.status_code == 200, d1.text

    # Second draft save (simulating refresh/edit before finalization)
    draft_payload["medications"].append(
        {
            "medicine_id": clinical_env["medicines"]["amox"].id,
            "dosage": "1 capsule",
            "route": "Oral",
            "frequency": "Three times daily",
            "duration_days": 5,
            "quantity": "15",
        }
    )
    d2 = client.put(
        f"/api/v1/consultations/visits/{visit_id}/orders-draft",
        headers=dr1_headers,
        json=draft_payload,
    )
    assert d2.status_code == 200, d2.text

    # Still exactly 1 draft prescription (with 2 items)
    rxs = db.scalars(select(Prescription)).all()
    assert len(rxs) == 1
    assert len(rxs[0].items) == 2


# ---------------------------------------------------------------------------
# 2. Integrated Multi-Med + Multi-Lab + Pharmacy + Lab + Printing Slip E2E
# ---------------------------------------------------------------------------


def test_full_clinical_workflow_pharmacy_partial_full_lab_and_isolated_print_slip(
    client, db, clinical_env
):
    # First create an earlier historical visit for the SAME patient to prove
    # historical preservation and strict per-visit printing slip isolation.
    visit_old = clinical_env["make_visit"]()
    dr_headers = login(client, "clin.dr1")
    old_fin = client.post(
        f"/api/v1/consultations/visits/{visit_old}/finalize",
        headers=dr_headers,
        json={
            "chief_complaint": "Old visit complaint",
            "diagnosis": "Old visit diagnosis",
            "medications": [
                {
                    "medicine_id": clinical_env["medicines"]["para"].id,
                    "dosage": "1 tablet",
                    "route": "Oral",
                    "frequency": "As needed",
                    "duration_days": 2,
                    "quantity": "4.000",
                    "instructions": "OLD VISIT INSTRUCTION",
                }
            ],
            "lab_tests": [
                {
                    "test_id": clinical_env["tests"]["lft"].id,
                    "priority": "Routine",
                    "instructions": "OLD VISIT LAB TEST",
                }
            ],
        },
    )
    assert old_fin.status_code == 200, old_fin.text

    # Also verify that merely moving a separate visit to "Lab Tests" without
    # doctor lab orders creates ZERO items in the laboratory queue for that visit.
    visit_empty_lab = clinical_env["make_visit"]()
    transition_visit(
        db,
        visit_empty_lab,
        "Lab Tests",
        "Doctor",
        clinical_env["users"]["doctor1"].id,
        "Stage transition without explicit test selection",
    )

    # Now create the primary consultation visit with BOTH multiple medications and multiple labs.
    visit_now = clinical_env["make_visit"](priority="Emergency")
    dr_headers = login(client, "clin.dr1")
    fin_res = client.post(
        f"/api/v1/consultations/visits/{visit_now}/finalize",
        headers=dr_headers,
        json={
            "chief_complaint": "High fever, cough, and myalgia",
            "history_of_present_illness": "3-day febrile illness",
            "examination_notes": "Pharyngeal erythema, temp 39.1C",
            "diagnosis": "Acute respiratory tract infection",
            "treatment_plan": "Antibiotic + antipyretic + urgent hematology workup",
            "follow_up_notes": "Return immediately if shortness of breath develops",
            "prescription_notes": "Monitor temperature every 6 hours",
            "medications": [
                {
                    "medicine_id": clinical_env["medicines"]["amox"].id,
                    "dosage": "1 capsule",
                    "dosage_unit": "capsule",
                    "route": "Oral",
                    "frequency": "Three times daily",
                    "duration_days": 7,
                    "quantity": "21.000",
                    "instructions": "Take after food",
                },
                {
                    "medicine_id": clinical_env["medicines"]["para"].id,
                    "dosage": "2 tablet",
                    "dosage_unit": "tablet",
                    "route": "Oral",
                    "frequency": "Every 6 hours",
                    "duration_days": 3,
                    "quantity": "12.000",
                    "instructions": "For fever above 38C",
                },
            ],
            "lab_clinical_notes": "Suspected acute bacterial infection",
            "lab_tests": [
                {
                    "test_id": clinical_env["tests"]["cbc"].id,
                    "priority": "STAT",
                    "instructions": "Urgent leukocyte & neutrophil count",
                },
                {
                    "test_id": clinical_env["tests"]["crp"].id,
                    "priority": "Urgent",
                    "instructions": "Baseline inflammatory marker",
                },
            ],
        },
    )
    assert fin_res.status_code == 200, fin_res.text
    fin_data = fin_res.json()
    assert fin_data["visit_status"] == "Lab Tests"
    rx_id = fin_data["prescription"]["id"]
    lab_order_id = fin_data["lab_order"]["order_id"]

    # Historical prescription on visit_old must remain intact!
    old_slip = client.get(f"/api/v1/visits/{visit_old}/slip")
    assert old_slip.status_code == 200
    assert len(old_slip.json()["prescriptions"]) == 1
    assert old_slip.json()["prescriptions"][0]["instructions"] == "OLD VISIT INSTRUCTION"

    # --- Laboratory Queue Verification ---
    lab_headers = login(client, "clin.lab.hem")
    lab_q_res = client.get("/api/v1/laboratory/orders")
    assert lab_q_res.status_code == 200, lab_q_res.text
    lab_queue = lab_q_res.json()

    # Empty stage-only visit must NOT appear in the laboratory queue
    queued_visits = {item["visit_id"] for item in lab_queue}
    assert visit_empty_lab not in queued_visits
    assert visit_now in queued_visits

    now_lab_items = [i for i in lab_queue if i["visit_id"] == visit_now]
    assert len(now_lab_items) == 2
    assert now_lab_items[0]["test_code"] == "CBC-CLIN"  # STAT prioritized ahead of Urgent
    assert now_lab_items[0]["priority"] == "STAT"
    assert now_lab_items[0]["instructions"] == "Urgent leukocyte & neutrophil count"
    assert now_lab_items[0]["ordered_by_name"] == "Dr. Amina Khan"
    assert now_lab_items[0]["patient_id"] == "PAT-CLIN-001"
    assert now_lab_items[1]["test_code"] == "CRP-CLIN"
    assert now_lab_items[1]["priority"] == "Urgent"

    # Collect specimen and enter results as Lab Assistant
    item_ids = [i["item_id"] for i in now_lab_items]
    col_res = client.post(
        "/api/v1/laboratory/samples",
        headers=lab_headers,
        json={"item_ids": item_ids},
    )
    assert col_res.status_code == 201, col_res.text

    for idx, item_id in enumerate(item_ids):
        res_put = client.put(
            f"/api/v1/laboratory/items/{item_id}/results",
            headers=lab_headers,
            json={
                "results": [
                    {
                        "analyte_code": f"ANL-{idx}",
                        "analyte_name": f"Analyte {idx}",
                        "result_value": "14.2",
                        "unit": "mg/L",
                        "reference_range": "0-10",
                        "abnormal_flag": True,
                    }
                ]
            },
        )
        assert res_put.status_code == 200, res_put.text

    # Finalize laboratory order as Pathologist
    path_headers = login(client, "clin.path")
    fin_lab = client.post(
        f"/api/v1/laboratory/orders/{lab_order_id}/finalize",
        headers=path_headers,
    )
    assert fin_lab.status_code == 201, fin_lab.text

    # Return visit from Lab Tests -> With Doctor -> Pharmacy
    ret_doc = client.patch(
        f"/api/v1/patients/visits/{visit_now}/status",
        headers=path_headers,
        json={"status": "With Doctor", "reason": "Lab reports finalized"},
    )
    assert ret_doc.status_code == 200, ret_doc.text

    dr_headers = login(client, "clin.dr1")
    to_pharm = client.patch(
        f"/api/v1/patients/visits/{visit_now}/status",
        headers=dr_headers,
        json={"status": "Pharmacy", "reason": "Proceed to pharmacy for medication dispensing"},
    )
    assert to_pharm.status_code == 200, to_pharm.text

    # --- Pharmacy Queue & Partial/Full Dispensing Verification ---
    # Unauthorized roles cannot access pharmacy dispensing
    login(client, "clin.recep")
    assert client.get("/api/v1/pharmacy/dispensing/queue").status_code == 403

    pharm_headers = login(client, "clin.pharm")
    # Attempting to complete the visit from Pharmacy while prescription is still Pending must fail (409)!
    premature_complete = client.patch(
        f"/api/v1/patients/visits/{visit_now}/status",
        headers=pharm_headers,
        json={"status": "Completed", "reason": "Trying early completion"},
    )
    assert premature_complete.status_code == 409
    assert "prescription" in premature_complete.json()["detail"].lower()
    # Pharmacy staff cannot modify doctor's clinical prescription items
    assert (
        client.post(
            f"/api/v1/pharmacy/prescriptions/{rx_id}/items",
            headers=pharm_headers,
            json={
                "medicine_id": clinical_env["medicines"]["amox"].id,
                "dosage": "1 capsule",
                "frequency": "Once daily",
                "quantity": "5",
            },
        ).status_code
        == 403
    )

    rx_queue_res = client.get(
        f"/api/v1/pharmacy/dispensing/queue?visit_id={visit_now}"
    )
    assert rx_queue_res.status_code == 200, rx_queue_res.text
    queued_rxs = rx_queue_res.json()
    assert len(queued_rxs) == 1
    q_rx = queued_rxs[0]
    assert q_rx["fulfillment_status"] == "Pending"
    assert q_rx["doctor_name"] == "Dr. Amina Khan"
    assert q_rx["patient_name"] == "Ayesha Siddiqui"
    assert len(q_rx["items"]) == 2

    amox_item = next(i for i in q_rx["items"] if i["medicine_code"] == "MED-AMOX-500")
    para_item = next(i for i in q_rx["items"] if i["medicine_code"] == "MED-PARA-500")
    assert amox_item["strength"] == "500 mg"
    assert amox_item["dosage"] == "1 capsule"
    assert amox_item["instructions"] == "Take after food"
    assert Decimal(amox_item["available_quantity"]) == Decimal("100.000")

    # Partial dispensing: dispense 10 of 21 Amoxicillin capsules only
    partial_res = client.post(
        "/api/v1/pharmacy/dispensing/",
        headers=pharm_headers,
        json={
            "prescription_id": rx_id,
            "items": [
                {"prescription_item_id": amox_item["id"], "quantity": "10.000"},
            ],
            "notes": "Initial partial supply",
        },
    )
    assert partial_res.status_code == 201, partial_res.text
    assert partial_res.json()["dispensed_by_name"] == "Usman Pharmacist"

    # Re-check queue: prescription must be Partially Dispensed (NOT Dispensed!)
    q_after_partial = client.get(
        f"/api/v1/pharmacy/dispensing/queue?visit_id={visit_now}"
    ).json()[0]
    assert q_after_partial["status"] == "Partially Dispensed"
    assert q_after_partial["fulfillment_status"] == "Partially Dispensed"
    amox_after = next(i for i in q_after_partial["items"] if i["id"] == amox_item["id"])
    assert Decimal(amox_after["dispensed_quantity"]) == Decimal("10.000")
    assert Decimal(amox_after["remaining_quantity"]) == Decimal("11.000")
    assert Decimal(amox_after["available_quantity"]) == Decimal("90.000")

    # Over-dispensing beyond remaining quantity must be rejected (409)
    over_res = client.post(
        "/api/v1/pharmacy/dispensing/",
        headers=pharm_headers,
        json={
            "prescription_id": rx_id,
            "items": [
                {"prescription_item_id": amox_item["id"], "quantity": "12.000"},
            ],
        },
    )
    assert over_res.status_code == 409

    # Visit still cannot be marked Completed while partial prescription remains
    blocked_complete = client.patch(
        f"/api/v1/patients/visits/{visit_now}/status",
        headers=pharm_headers,
        json={"status": "Completed", "reason": "Attempt while partial"},
    )
    assert blocked_complete.status_code == 409

    # Full dispensing of remaining quantities (11 Amoxicillin + 12 Paracetamol)
    full_res = client.post(
        "/api/v1/pharmacy/dispensing/",
        headers=pharm_headers,
        json={
            "prescription_id": rx_id,
            "items": [
                {"prescription_item_id": amox_item["id"], "quantity": "11.000"},
                {"prescription_item_id": para_item["id"], "quantity": "12.000"},
            ],
            "notes": "Remaining balance dispensed",
        },
    )
    assert full_res.status_code == 201, full_res.text

    q_dispensed = client.get(
        f"/api/v1/pharmacy/dispensing/queue?status=Dispensed&visit_id={visit_now}"
    ).json()
    assert len(q_dispensed) == 1
    assert q_dispensed[0]["status"] == "Completed"
    assert q_dispensed[0]["fulfillment_status"] == "Dispensed"

    # Route Visit from Pharmacy -> Printing
    to_print = client.patch(
        f"/api/v1/patients/visits/{visit_now}/status",
        headers=pharm_headers,
        json={"status": "Printing", "reason": "Medications dispensed, send to printing"},
    )
    assert to_print.status_code == 200, to_print.text

    # --- Printing Slip Verification & Single-Visit Isolation ---
    # Receptionist and Lab Assistant cannot access printable clinical slip
    login(client, "clin.recep")
    assert client.get(f"/api/v1/visits/{visit_now}/slip").status_code == 403
    login(client, "clin.lab.hem")
    assert client.get(f"/api/v1/visits/{visit_now}/slip").status_code == 403

    print_headers = login(client, "clin.print")
    # Printing Assistant cannot access visit_old (which is NOT in Printing stage -> 404 anti-enumeration)
    assert client.get(f"/api/v1/visits/{visit_old}/slip").status_code == 404

    slip_res = client.get(f"/api/v1/visits/{visit_now}/slip")
    assert slip_res.status_code == 200, slip_res.text
    slip = slip_res.json()

    assert slip["visit"]["visit_id"] == visit_now
    assert slip["visit"]["patient_business_id"] == "PAT-CLIN-001"
    assert slip["has_outstanding_work"] is False

    # Strictly contains ONLY visit_now's 2 medications and 2 lab tests (never visit_old's!)
    assert len(slip["prescriptions"]) == 2
    slip_med_instructions = {m["instructions"] for m in slip["prescriptions"]}
    assert "OLD VISIT INSTRUCTION" not in slip_med_instructions
    assert slip_med_instructions == {"Take after food", "For fever above 38C"}

    assert len(slip["lab_investigations"]) == 2
    slip_lab_codes = {l["test_code"] for l in slip["lab_investigations"]}
    assert slip_lab_codes == {"CBC-CLIN", "CRP-CLIN"}
    assert "LFT-CLIN" not in slip_lab_codes
    assert all(l["status"] == "Finalized" for l in slip["lab_investigations"])

    assert slip["doctor_notes"]["diagnosis"] == "Acute respiratory tract infection"
    assert slip["doctor_notes"]["follow_up_notes"] == "Return immediately if shortness of breath develops"
    assert slip["doctor_notes"]["prescription_notes"] == "Monitor temperature every 6 hours"

    # Now Printing Assistant can mark the visit Completed!
    done_res = client.patch(
        f"/api/v1/patients/visits/{visit_now}/status",
        headers=print_headers,
        json={"status": "Completed", "reason": "Visit slip printed and handed to patient"},
    )
    assert done_res.status_code == 200, done_res.text
    assert done_res.json()["status"] == "Completed"

    # Verify cryptographic audit hash chain remains unbroken
    assert audit.verify_chain(db).ok is True


def test_doctor_can_cancel_undispensed_prescription_with_audit_trail(
    client, db, clinical_env
):
    visit_id = clinical_env["make_visit"]()
    dr_headers = login(client, "clin.dr1")

    fin = client.post(
        f"/api/v1/consultations/visits/{visit_id}/finalize",
        headers=dr_headers,
        json={
            "chief_complaint": "Allergy check",
            "diagnosis": "Mild rash",
            "medications": [
                {
                    "medicine_id": clinical_env["medicines"]["amox"].id,
                    "dosage": "1 capsule",
                    "route": "Oral",
                    "frequency": "Twice daily",
                    "duration_days": 5,
                    "quantity": "10.000",
                }
            ],
            "lab_tests": [],
        },
    )
    assert fin.status_code == 200
    rx_id = fin.json()["prescription"]["id"]

    cancel_res = client.post(
        f"/api/v1/pharmacy/prescriptions/{rx_id}/cancel",
        headers=dr_headers,
        json={"reason": "Patient reported penicillin allergy"},
    )
    assert cancel_res.status_code == 200, cancel_res.text
    cancelled = cancel_res.json()
    assert cancelled["status"] == "Cancelled"
    assert cancelled["fulfillment_status"] == "Cancelled"
    assert cancelled["cancellation_reason"] == "Patient reported penicillin allergy"

    cancel_audit = db.scalars(
        select(AuditLog).where(
            AuditLog.action == audit.PHARMACY_PRESCRIPTION_CANCELLED
        )
    ).all()
    assert len(cancel_audit) == 1
    assert audit.verify_chain(db).ok is True
