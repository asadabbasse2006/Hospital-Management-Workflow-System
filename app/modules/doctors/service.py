
from fastapi import HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.db.models import DoctorProfile
from app.modules.doctors import repository
from app.modules.doctors.schemas import DoctorFeeUpdate, DoctorRead


def _to_doctor_read(
    profile: DoctorProfile,
    user,
    department_name: str | None,
) -> DoctorRead:
    return DoctorRead(
        id=profile.id,
        user_id=user.id,
        full_name=user.full_name,
        username=user.username,
        department_id=user.department_id,
        department=department_name,
        consultation_fee=profile.consultation_fee,
        is_active=user.is_active,
        created_at=user.created_at,
    )


def list_doctors(
    db: Session,
    *,
    is_active: bool | None = None,
    search: str | None = None,
    offset: int = 0,
    limit: int = 50,
) -> list[DoctorRead]:
    rows = repository.list_doctors(
        db,
        is_active=is_active,
        search=search,
        offset=offset,
        limit=limit,
    )

    return [
        _to_doctor_read(profile, user, department_name)
        for profile, user, department_name in rows
    ]


def get_doctor(
    db: Session,
    doctor_profile_id: int,
) -> DoctorRead:
    row = repository.get_doctor(db, doctor_profile_id)

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Doctor profile not found.",
        )

    profile, user, department_name = row

    return _to_doctor_read(profile, user, department_name)


def update_doctor_fee(
    db: Session,
    doctor_profile_id: int,
    data: DoctorFeeUpdate,
) -> DoctorRead:
    profile = repository.get_doctor_profile_for_update(
        db,
        doctor_profile_id,
    )

    if profile is None:
        raise HTTPException(
            status_code=404,
            detail="Doctor profile not found.",
        )

    try:
        profile.consultation_fee = data.consultation_fee
        db.flush()

        row = repository.get_doctor(db, doctor_profile_id)

        if row is None:
            raise HTTPException(
                status_code=404,
                detail="Doctor profile not found.",
            )

        profile, user, department_name = row
        result = _to_doctor_read(profile, user, department_name)

        db.commit()
        return result

    except HTTPException:
        db.rollback()
        raise

    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to update the Doctor's consultation fee.",
        ) from None
