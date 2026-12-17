from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import get_current_user
from app.modules.auth.schemas import UserPublic
from app.modules.visits import service
from app.modules.visits.schemas import (
    VisitHistoryRead,
    VisitRead,
    VisitSlipRead,
)


VisitStatus = Literal[
    "Visits",
    "Lab Tests",
    "With Doctor",
    "Pharmacy",
    "Printing",
    "Receptionist",
    "Completed",
]

router = APIRouter(
    prefix="/visits",
    tags=["Visit Management"],
    dependencies=[Depends(get_current_user)],
)


@router.get(
    "",
    response_model=list[VisitRead],
)
def read_visits(
    current_user: UserPublic = Depends(get_current_user),
    status: VisitStatus | None = None,
    priority: Literal["Normal", "Emergency"] | None = None,
    doctor_id: int | None = Query(default=None, gt=0),
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
):
    return service.list_visits(
        db,
        role_name=current_user.role,
        user_id=current_user.id,
        status=status,
        priority=priority,
        doctor_id=doctor_id,
        start_date=start_date,
        end_date=end_date,
        offset=offset,
        limit=limit,
    )


@router.get(
    "/{visit_business_id}",
    response_model=VisitRead,
)
def read_visit(
    visit_business_id: str,
    current_user: UserPublic = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return service.get_visit(
        db,
        visit_business_id,
        role_name=current_user.role,
        user_id=current_user.id,
    )


@router.get(
    "/{visit_business_id}/history",
    response_model=list[VisitHistoryRead],
)
def read_visit_history(
    visit_business_id: str,
    current_user: UserPublic = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return service.get_visit_history(
        db,
        visit_business_id,
        role_name=current_user.role,
        user_id=current_user.id,
    )


@router.get(
    "/{visit_business_id}/slip",
    response_model=VisitSlipRead,
)
def read_visit_slip(
    visit_business_id: str,
    current_user: UserPublic = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return service.get_visit_slip(
        db,
        visit_business_id,
        role_name=current_user.role,
        user_id=current_user.id,
    )