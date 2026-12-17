from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import (
    get_current_user,
    require_csrf,
    require_roles,
)
from app.modules.auth.schemas import UserPublic
from app.modules.pharmacy.dispensing import service
from app.modules.pharmacy.dispensing.schemas import (
    DispensingCreate,
    DispensingRead,
)
from app.modules.pharmacy.prescriptions.schemas import PrescriptionRead


router = APIRouter(
    prefix="/pharmacy/dispensing",
    tags=["Pharmacy Dispensing"],
    dependencies=[Depends(get_current_user)],
)


PharmacyStaff = Annotated[
    UserPublic,
    Depends(require_roles("Admin", "Pharmacy Assistant")),
]


@router.get(
    "/queue",
    response_model=list[PrescriptionRead],
)
def read_prescription_queue(
    _current_user: PharmacyStaff,
    status_filter: str | None = Query(default=None, alias="status"),
    visit_id: str | None = Query(default=None, max_length=40),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    return service.list_prescription_queue(
        db,
        status_filter=status_filter,
        visit_business_id=visit_id,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/",
    response_model=DispensingRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_dispensing(
    payload: DispensingCreate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return service.create_dispensing(
        db,
        payload,
        current_user,
    )


@router.get(
    "/",
    response_model=list[DispensingRead],
)
def list_dispensings(
    current_user: PharmacyStaff,
    prescription_id: int | None = Query(default=None, gt=0),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    return service.list_dispensings(
        db,
        prescription_id=prescription_id,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{dispensing_id}",
    response_model=DispensingRead,
)
def get_dispensing(
    dispensing_id: int,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return service.get_dispensing(
        db,
        dispensing_id,
    )
