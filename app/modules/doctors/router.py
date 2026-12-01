
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import require_csrf, require_roles
from app.modules.auth.schemas import UserPublic as AuthUserPublic
from app.modules.doctors import service
from app.modules.doctors.schemas import DoctorFeeUpdate, DoctorRead


router = APIRouter(prefix="/doctors", tags=["Doctor Management"])


AdminUser = Annotated[
    AuthUserPublic,
    Depends(require_roles("Admin")),
]

CSRFProtection = Annotated[
    None,
    Depends(require_csrf),
]


@router.get("", response_model=list[DoctorRead])
def list_doctors(
    _user: Annotated[
    AuthUserPublic,
    Depends(require_roles("Admin", "Receptionist")),
],
    db: Session = Depends(get_db),
    is_active: bool | None = Query(default=None),
    search: str | None = Query(default=None, max_length=100),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
):
    return service.list_doctors(
        db,
        is_active=is_active,
        search=search,
        offset=offset,
        limit=limit,
    )


@router.get("/{doctor_id}", response_model=DoctorRead)
def get_doctor(
    doctor_id: int,
    _admin: AdminUser,
    db: Session = Depends(get_db),
):
    return service.get_doctor(db, doctor_id)


@router.patch("/{doctor_id}/fee", response_model=DoctorRead)
def update_doctor_fee(
    doctor_id: int,
    data: DoctorFeeUpdate,
    _csrf: CSRFProtection,
    _admin: AdminUser,
    db: Session = Depends(get_db),
):
    return service.update_doctor_fee(
        db,
        doctor_id,
        data,
    )
