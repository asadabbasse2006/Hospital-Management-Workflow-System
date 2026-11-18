"""Laboratory test catalog: tests, fees, turnaround times, departments."""

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.laboratory_models import LabTest
from app.db.models import Department
from app.modules.audit import service as audit
from app.modules.auth.schemas import UserPublic
from app.modules.laboratory import access
from app.modules.laboratory.schemas import LabTestCreate, LabTestUpdate


def list_tests(
    db: Session, user: UserPublic, *, include_inactive: bool = False
) -> list[LabTest]:
    statement = select(LabTest).order_by(LabTest.name.asc(), LabTest.id.asc())

    # Only catalog managers may see retired tests.
    if not (include_inactive and user.role in ("Admin", "Lab Assistant")):
        statement = statement.where(LabTest.is_active.is_(True))

    # Lab Assistants manage their own department's catalog.
    if include_inactive and user.role == "Lab Assistant":
        statement = statement.where(
            LabTest.department_id == access.require_department(user)
        )

    return list(db.scalars(statement))


def _require_active_department(db: Session, department_id: int) -> None:
    department = db.get(Department, department_id)
    if department is None or not department.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active department not found.",
        )


def _require_catalog_scope(user: UserPublic, department_id: int | None) -> None:
    """Lab Assistants may only manage tests of their own department."""
    if user.role == "Lab Assistant":
        if department_id != access.require_department(user):
            raise access.not_found("Laboratory test not found.")


def create_test(
    db: Session, user: UserPublic, data: LabTestCreate, *, request=None
) -> LabTest:
    _require_catalog_scope(user, data.department_id)
    _require_active_department(db, data.department_id)

    test = LabTest(**data.model_dump())
    try:
        db.add(test)
        db.flush()
        audit.record(
            db,
            action=audit.LAB_TEST_CREATED,
            actor=user,
            entity_type="lab_test",
            entity_id=test.id,
            request=request,
            details={
                "code": test.code,
                "department_id": test.department_id,
                "fee": str(test.fee),
            },
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise access.conflict(
            "A laboratory test with this code already exists."
        ) from None
    return test


def update_test(
    db: Session,
    user: UserPublic,
    test_id: int,
    data: LabTestUpdate,
    *,
    request=None,
) -> LabTest:
    test = db.scalar(
        select(LabTest).where(LabTest.id == test_id).with_for_update()
    )
    if test is None:
        raise access.not_found("Laboratory test not found.")
    _require_catalog_scope(user, test.department_id)

    changes = data.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="No changes were provided.",
        )

    if "department_id" in changes:
        if changes["department_id"] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="A test must belong to a department.",
            )
        _require_catalog_scope(user, changes["department_id"])
        _require_active_department(db, changes["department_id"])

    for field in ("name", "specimen_type", "fee", "is_active"):
        if field in changes and changes[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"{field} cannot be empty.",
            )

    details: dict = {"code": test.code, "fields": sorted(changes)}
    if "fee" in changes and changes["fee"] != test.fee:
        details["fee_from"] = str(test.fee)
        details["fee_to"] = str(changes["fee"])

    for field, value in changes.items():
        setattr(test, field, value)

    db.flush()
    audit.record(
        db,
        action=audit.LAB_TEST_UPDATED,
        actor=user,
        entity_type="lab_test",
        entity_id=test.id,
        request=request,
        details=details,
    )
    db.commit()
    return test
