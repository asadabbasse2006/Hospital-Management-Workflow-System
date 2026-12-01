from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import (
    Patient,
    User,
    Visit,
    VisitStatusHistory,
)


def list_visits(
    db: Session,
    *,
    statuses: list[str] | None = None,
    doctor_id: int | None = None,
    priority: str | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    offset: int = 0,
    limit: int = 50,
):
    statement = (
        select(Visit, Patient, User.full_name)
        .join(Patient, Patient.id == Visit.patient_id)
        .join(User, User.id == Visit.doctor_id)
        .order_by(Visit.created_at.desc(), Visit.id.desc())
        .offset(offset)
        .limit(limit)
    )

    if statuses is not None:
        statement = statement.where(Visit.status.in_(statuses))

    if doctor_id is not None:
        statement = statement.where(Visit.doctor_id == doctor_id)

    if priority is not None:
        statement = statement.where(Visit.priority == priority)

    if start_date is not None:
        statement = statement.where(Visit.created_at >= start_date)

    if end_date is not None:
        statement = statement.where(Visit.created_at <= end_date)

    return db.execute(statement).all()


def get_visit_by_business_id(
    db: Session,
    visit_business_id: str,
):
    statement = (
        select(Visit, Patient, User.full_name)
        .join(Patient, Patient.id == Visit.patient_id)
        .join(User, User.id == Visit.doctor_id)
        .where(
            Visit.visit_id == visit_business_id.strip().upper()
        )
    )

    return db.execute(statement).one_or_none()


def get_visit_history(
    db: Session,
    visit_pk: int,
):
    statement = (
        select(
            VisitStatusHistory,
            User.full_name,
        )
        .join(
            User,
            User.id == VisitStatusHistory.changed_by_user_id,
        )
        .where(VisitStatusHistory.visit_pk == visit_pk)
        .order_by(
            VisitStatusHistory.changed_at.asc(),
            VisitStatusHistory.id.asc(),
        )
    )

    return db.execute(statement).all()