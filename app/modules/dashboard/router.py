
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import (
    get_current_user,
    require_roles,
)
from app.modules.auth.schemas import UserPublic
from app.modules.dashboard import schemas, service


router = APIRouter(
    prefix="/dashboard",
    tags=["Dashboard"],
    dependencies=[Depends(get_current_user)],
)

DB = Annotated[Session, Depends(get_db)]

Admin = Annotated[
    UserPublic,
    Depends(require_roles("Admin")),
]

Receptionist = Annotated[
    UserPublic,
    Depends(require_roles("Receptionist")),
]

Doctor = Annotated[
    UserPublic,
    Depends(require_roles("Doctor")),
]

PharmacyAssistant = Annotated[
    UserPublic,
    Depends(require_roles("Pharmacy Assistant")),
]

LaboratoryStaff = Annotated[
    UserPublic,
    Depends(require_roles("Lab Assistant", "Pathologist")),
]


@router.get("/admin", response_model=schemas.AdminDashboard)
def admin_dashboard(
    user: Admin,
    db: DB,
):
    return service.get_admin_dashboard(db)


@router.get("/receptionist", response_model=schemas.ReceptionistDashboard)
def receptionist_dashboard(
    user: Receptionist,
    db: DB,
):
    return service.get_receptionist_dashboard(db)


@router.get("/doctor", response_model=schemas.DoctorDashboard)
def doctor_dashboard(
    user: Doctor,
    db: DB,
):
    return service.get_doctor_dashboard(db, user)


@router.get("/pharmacy", response_model=schemas.PharmacyDashboard)
def pharmacy_dashboard(
    user: PharmacyAssistant,
    db: DB,
):
    return service.get_pharmacy_dashboard(db)


@router.get("/laboratory", response_model=schemas.LaboratoryDashboard)
def laboratory_dashboard(
    user: LaboratoryStaff,
    db: DB,
):
    return service.get_laboratory_dashboard(db, user)
