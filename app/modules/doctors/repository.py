
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import (
    Department,
    DoctorProfile,
    Role,
    User,
)


def list_doctors(
    db: Session,
    *,
    is_active: bool | None = None,
    search: str | None = None,
    offset: int = 0,
    limit: int = 50,
) -> list[tuple[DoctorProfile, User, str | None]]:
    """Return Doctor profiles with their user and department information."""

    statement = (
        select(DoctorProfile, User, Department.name)
        .join(User, User.id == DoctorProfile.user_id)
        .join(Role, Role.id == User.role_id)
        .outerjoin(Department, Department.id == User.department_id)
        .where(Role.name == "Doctor")
        .order_by(User.full_name, User.id)
        .offset(offset)
        .limit(limit)
    )

    if is_active is not None:
        statement = statement.where(User.is_active.is_(is_active))

    if search:
        term = f"%{search.strip()}%"
        statement = statement.where(
            User.full_name.ilike(term)
            | User.username.ilike(term)
        )

    return list(db.execute(statement).all())


def get_doctor(
    db: Session,
    doctor_profile_id: int,
) -> tuple[DoctorProfile, User, str | None] | None:
    """Return a Doctor profile by its profile ID."""

    statement = (
        select(DoctorProfile, User, Department.name)
        .join(User, User.id == DoctorProfile.user_id)
        .join(Role, Role.id == User.role_id)
        .outerjoin(Department, Department.id == User.department_id)
        .where(
            DoctorProfile.id == doctor_profile_id,
            Role.name == "Doctor",
        )
    )

    return db.execute(statement).one_or_none()


def get_doctor_profile_for_update(
    db: Session,
    doctor_profile_id: int,
) -> DoctorProfile | None:
    """Lock a Doctor profile row before updating it."""

    statement = (
        select(DoctorProfile)
        .where(DoctorProfile.id == doctor_profile_id)
        .with_for_update()
    )

    return db.scalar(statement)
