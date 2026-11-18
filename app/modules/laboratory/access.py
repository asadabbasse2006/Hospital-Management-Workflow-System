"""Who may see or touch which laboratory records.

Rules (SRS BR-9, BR-10, FR-16.2, FR-16.3):
- Lab Assistants work only inside their own department.
- Lab clinical content (results) is visible only to the ordering Doctor and
  to Pathologists. Lab Assistants see only the raw values they are still
  working on, and nobody else (Admin included) sees results.
- A Doctor reaches only visits assigned to them.

Records outside a caller's scope answer 404, not 403, so their existence is
not disclosed.
"""

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.laboratory_models import LabOrder, LabOrderItem
from app.db.models import Visit
from app.modules.auth.schemas import UserPublic

NOT_FOUND_ORDER = "Laboratory order not found."
NOT_FOUND_ITEM = "Laboratory test item not found."


def not_found(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=detail)


def conflict(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


def require_department(user: UserPublic) -> int:
    if user.department_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account is not assigned to a laboratory department.",
        )
    return user.department_id


def item_in_scope(user: UserPublic, item: LabOrderItem) -> bool:
    """Department scoping applies to Lab Assistants only."""
    if user.role == "Lab Assistant":
        return (
            user.department_id is not None
            and item.department_id == user.department_id
        )
    return True


def can_view_results(user: UserPublic, item: LabOrderItem) -> bool:
    if user.role == "Pathologist":
        return True
    if user.role == "Doctor":
        return item.status == "Finalized"
    if user.role == "Lab Assistant":
        return item.status != "Finalized" and item_in_scope(user, item)
    return False


def get_owned_visit(
    db: Session, visit_business_id: str, doctor_id: int, *, lock: bool = False
) -> Visit:
    statement = select(Visit).where(
        Visit.visit_id == visit_business_id,
        Visit.doctor_id == doctor_id,
    )
    if lock:
        statement = statement.with_for_update()
    visit = db.scalar(statement)
    if visit is None:
        raise not_found("Visit not found.")
    return visit


def get_order_for_doctor(
    db: Session, order_id: int, doctor_id: int, *, lock: bool = False
) -> tuple[LabOrder, Visit]:
    statement = (
        select(LabOrder, Visit)
        .join(Visit, Visit.id == LabOrder.visit_pk)
        .where(LabOrder.id == order_id, Visit.doctor_id == doctor_id)
    )
    if lock:
        statement = statement.with_for_update(of=LabOrder)
    row = db.execute(statement).one_or_none()
    if row is None:
        raise not_found(NOT_FOUND_ORDER)
    return row[0], row[1]


def lock_item(db: Session, item_id: int) -> LabOrderItem:
    item = db.scalar(
        select(LabOrderItem).where(LabOrderItem.id == item_id).with_for_update()
    )
    if item is None:
        raise not_found(NOT_FOUND_ITEM)
    return item
