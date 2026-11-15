from datetime import datetime

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.modules.visits import repository
from app.modules.visits.schemas import (
    VisitHistoryRead,
    VisitRead,
)


ROLE_STATUSES = {
    "Lab Assistant": ["Lab Tests"],
    "Pathologist": ["Lab Tests"],
    "Pharmacy Assistant": ["Pharmacy"],
    "Printing Assistant": ["Printing"],
}


def _allowed_visit_statuses(role_name: str) -> list[str] | None:
    if role_name in {"Admin", "Receptionist", "Doctor"}:
        return None

    statuses = ROLE_STATUSES.get(role_name)

    if not statuses:
        raise HTTPException(
            status_code=403,
            detail="You do not have permission to view Visits.",
        )

    return statuses


def _check_visit_access(
    visit,
    *,
    role_name: str,
    user_id: int,
) -> None:
    if role_name in {"Admin", "Receptionist"}:
        return

    if role_name == "Doctor":
        if visit.doctor_id != user_id:
            raise HTTPException(
                status_code=404,
                detail="Visit not found.",
            )
        return

    allowed_statuses = ROLE_STATUSES.get(role_name, [])

    if visit.status not in allowed_statuses:
        raise HTTPException(
            status_code=404,
            detail="Visit not found.",
        )


def _to_visit_read(row) -> VisitRead:
    visit, patient, doctor_name = row

    return VisitRead(
        id=visit.id,
        visit_id=visit.visit_id,
        patient_id=patient.id,
        patient_business_id=patient.patient_id,
        patient_name=patient.patient_name,
        doctor_id=visit.doctor_id,
        doctor_name=doctor_name,
        status=visit.status,
        priority=visit.priority,
        created_at=visit.created_at,
        updated_at=visit.updated_at,
        closed_at=visit.closed_at,
    )


def list_visits(
    db: Session,
    *,
    role_name: str,
    user_id: int,
    status: str | None = None,
    priority: str | None = None,
    doctor_id: int | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    offset: int = 0,
    limit: int = 50,
) -> list[VisitRead]:

    if (
        start_date is not None
        and end_date is not None
        and start_date > end_date
    ):
        raise HTTPException(
            status_code=422,
            detail="start_date must be earlier than or equal to end_date.",
        )

    allowed_statuses = _allowed_visit_statuses(role_name)

    if status is not None:
        if allowed_statuses is not None and status not in allowed_statuses:
            raise HTTPException(
                status_code=403,
                detail="You cannot view Visits in this workflow stage.",
            )
        statuses = [status]
    else:
        statuses = allowed_statuses

    if role_name == "Doctor":
        if doctor_id is not None and doctor_id != user_id:
            raise HTTPException(
                status_code=403,
                detail="You can only view your own assigned Visits.",
            )
        doctor_id = user_id

    rows = repository.list_visits(
        db,
        statuses=statuses,
        doctor_id=doctor_id,
        priority=priority,
        start_date=start_date,
        end_date=end_date,
        offset=offset,
        limit=limit,
    )

    return [_to_visit_read(row) for row in rows]


def get_visit(
    db: Session,
    visit_business_id: str,
    *,
    role_name: str,
    user_id: int,
) -> VisitRead:

    row = repository.get_visit_by_business_id(
        db,
        visit_business_id,
    )

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Visit not found.",
        )

    visit, _, _ = row

    _check_visit_access(
        visit,
        role_name=role_name,
        user_id=user_id,
    )

    return _to_visit_read(row)


def get_visit_history(
    db: Session,
    visit_business_id: str,
    *,
    role_name: str,
    user_id: int,
) -> list[VisitHistoryRead]:

    row = repository.get_visit_by_business_id(
        db,
        visit_business_id,
    )

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Visit not found.",
        )

    visit, _, _ = row

    _check_visit_access(
        visit,
        role_name=role_name,
        user_id=user_id,
    )

    rows = repository.get_visit_history(db, visit.id)

    return [
        VisitHistoryRead(
            id=history.id,
            from_status=history.from_status,
            to_status=history.to_status,
            reason=history.reason,
            changed_by_user_id=history.changed_by_user_id,
            changed_by_name=changed_by_name,
            changed_at=history.changed_at,
        )
        for history, changed_by_name in rows
    ]