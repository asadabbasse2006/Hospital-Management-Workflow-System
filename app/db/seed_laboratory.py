"""Development seed for the laboratory test catalog.

Safe to re-run: existing tests are kept; ones still missing a department or
fee (for example after migrating legacy data) are completed.
"""

from decimal import Decimal

from sqlalchemy import select

from app.db.laboratory_models import LabTest
from app.db.models import Department
from app.db.session import SessionLocal

INITIAL_TESTS = [
    {
        "code": "CBC",
        "name": "Complete Blood Count",
        "category": "Hematology",
        "specimen_type": "EDTA blood",
        "description": "Development catalog entry.",
        "department": "Hematology Lab",
        "fee": Decimal("800.00"),
        "estimated_tat_minutes": 60,
    },
    {
        "code": "GLUCOSE",
        "name": "Blood Glucose",
        "category": "Biochemistry",
        "specimen_type": "Blood",
        "description": "Development catalog entry.",
        "department": "Biochemistry Lab",
        "fee": Decimal("300.00"),
        "estimated_tat_minutes": 30,
    },
    {
        "code": "URINALYSIS",
        "name": "Urinalysis",
        "category": "Clinical Pathology",
        "specimen_type": "Urine",
        "description": "Development catalog entry.",
        "department": "Clinical Pathology Lab",
        "fee": Decimal("400.00"),
        "estimated_tat_minutes": 45,
    },
]


def _department(db, name: str) -> Department:
    department = db.scalar(select(Department).where(Department.name == name))
    if department is None:
        department = Department(name=name, is_active=True)
        db.add(department)
        db.flush()
        print(f"Added department: {name}")
    return department


def seed_laboratory_tests() -> None:
    with SessionLocal() as db:
        try:
            for item in INITIAL_TESTS:
                data = dict(item)
                department = _department(db, data.pop("department"))
                existing = db.scalar(
                    select(LabTest).where(LabTest.code == data["code"])
                )

                if existing is None:
                    db.add(LabTest(department_id=department.id, **data))
                    print(f"Added: {data['code']}")
                    continue

                if existing.department_id is None:
                    existing.department_id = department.id
                    print(f"Assigned department: {data['code']}")
                if existing.fee == 0:
                    existing.fee = data["fee"]
                if existing.estimated_tat_minutes is None:
                    existing.estimated_tat_minutes = data["estimated_tat_minutes"]

            db.commit()
            print("Laboratory catalog seeding completed.")

        except Exception:
            db.rollback()
            raise


if __name__ == "__main__":
    seed_laboratory_tests()
