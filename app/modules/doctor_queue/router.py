
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import (
    get_current_user,
    require_roles,
)
from app.modules.auth.schemas import UserPublic
from app.modules.doctor_queue import service
from app.modules.doctor_queue.schemas import (
    DoctorActiveVisitItem,
    DoctorQueueItem,
    DoctorQueueSummary,
)


router = APIRouter(
    prefix="/doctor-queue",
    tags=["Doctor Queue"],
    dependencies=[Depends(get_current_user)],
)


DoctorUser = Annotated[
    UserPublic,
    Depends(require_roles("Doctor")),
]


@router.get(
    "",
    response_model=list[DoctorQueueItem],
)
def read_doctor_queue(
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.get_doctor_queue(
        db=db,
        doctor_user_id=current_user.id,
    )


@router.get(
    "/summary",
    response_model=DoctorQueueSummary,
)
def read_doctor_queue_summary(
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.get_doctor_queue_summary(
        db=db,
        doctor_user_id=current_user.id,
    )
@router.get(
    "/active-visits",
    response_model=list[DoctorActiveVisitItem],
)
def read_doctor_active_visits(
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.get_doctor_active_visits(
        db=db,
        doctor_user_id=current_user.id,
    )