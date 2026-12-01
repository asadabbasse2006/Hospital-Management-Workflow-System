from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.appointments import service
from app.modules.appointments.schemas import (
    AppointmentCreate,
    AppointmentRead,
    AppointmentStatusUpdate,
    AppointmentUpdate,
)
from app.modules.auth.dependencies import (
    get_current_user,
    require_csrf,
    require_roles,
)
from app.modules.auth.schemas import UserPublic

router = APIRouter(
    prefix="/appointments",
    tags=["Appointments"],
    dependencies=[Depends(get_current_user)],
)

CSRFProtection = Annotated[None, Depends(require_csrf)]

AppointmentStaff = Annotated[
    UserPublic,
    Depends(require_roles("Admin", "Receptionist", "Doctor")),
]

AppointmentReceptionStaff = Annotated[
    UserPublic,
    Depends(require_roles("Admin", "Receptionist")),
]


@router.post(
    "",
    response_model=AppointmentRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_appointment(
    data: AppointmentCreate,
    current_user: AppointmentStaff,
    db: Session = Depends(get_db),
):
    return service.create_appointment(
        db,
        data,
        actor_role=current_user.role,
        actor_id=current_user.id,
    )


@router.get("", response_model=list[AppointmentRead])
def list_appointments(
    current_user: AppointmentStaff,
    db: Session = Depends(get_db),
    doctor_id: int | None = Query(default=None, gt=0),
    patient_id: int | None = Query(default=None, gt=0),
    patient_business_id: str | None = Query(default=None, max_length=30),
    status_filter: str | None = Query(default=None, alias="status"),
    start_datetime: datetime | None = Query(default=None),
    end_datetime: datetime | None = Query(default=None),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
):
    return service.list_appointments(
        db,
        doctor_id=doctor_id,
        patient_id=patient_id,
        patient_business_id=patient_business_id,
        status_filter=status_filter,
        start_datetime=start_datetime,
        end_datetime=end_datetime,
        offset=offset,
        limit=limit,
        actor_role=current_user.role,
        actor_id=current_user.id,
    )


@router.get("/{appointment_id}", response_model=AppointmentRead)
def get_appointment(
    appointment_id: int,
    current_user: AppointmentStaff,
    db: Session = Depends(get_db),
):
    return service.get_appointment(
        db,
        appointment_id,
        actor_role=current_user.role,
        actor_id=current_user.id,
    )


@router.patch(
    "/{appointment_id}",
    response_model=AppointmentRead,
    dependencies=[Depends(require_csrf)],
)
def update_appointment(
    appointment_id: int,
    data: AppointmentUpdate,
    current_user: AppointmentStaff,
    db: Session = Depends(get_db),
):
    return service.update_appointment(
        db,
        appointment_id,
        data,
        actor_role=current_user.role,
        actor_id=current_user.id,
    )


@router.patch(
    "/{appointment_id}/status",
    response_model=AppointmentRead,
    dependencies=[Depends(require_csrf)],
)
def transition_appointment_status(
    appointment_id: int,
    data: AppointmentStatusUpdate,
    current_user: AppointmentStaff,
    db: Session = Depends(get_db),
):
    return service.transition_appointment_status(
        db,
        appointment_id,
        data,
        actor_role=current_user.role,
        actor_id=current_user.id,
    )

@router.post(
    "/{appointment_id}/arrive",
    response_model=service.AppointmentArrivalRead,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_csrf)],
)
def arrive_appointment(
    appointment_id: int,
    current_user: AppointmentReceptionStaff,
    db: Session = Depends(get_db),
):
    return service.arrive_appointment(
        db,
        appointment_id,
        actor_user_id=current_user.id,
    )