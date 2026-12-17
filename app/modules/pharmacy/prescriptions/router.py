from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import (
    get_current_user,
    require_csrf,
    require_roles,
)
from app.modules.auth.schemas import UserPublic
from app.modules.pharmacy.prescriptions import service
from app.modules.pharmacy.prescriptions.schemas import (
    FormularyMedicineRead,
    PrescriptionCancelRequest,
    PrescriptionCreate,
    PrescriptionItemCreate,
    PrescriptionItemRead,
    PrescriptionNotesUpdate,
    PrescriptionRead,
)


router = APIRouter(
    prefix="/pharmacy/prescriptions",
    tags=["Pharmacy Prescriptions"],
    dependencies=[Depends(get_current_user)],
)

DoctorUser = Annotated[UserPublic, Depends(require_roles("Doctor"))]
FormularyReader = Annotated[
    UserPublic,
    Depends(require_roles("Doctor", "Pharmacy Assistant", "Admin")),
]


@router.get(
    "/formulary",
    response_model=list[FormularyMedicineRead],
)
def list_formulary(
    _current_user: FormularyReader,
    db: Session = Depends(get_db),
    search: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=100, ge=1, le=200),
):
    return service.list_formulary_medicines(
        db,
        search=search,
        limit=limit,
    )


@router.get(
    "/visits/{visit_business_id}",
    response_model=PrescriptionRead,
)
def get_visit_prescription(
    visit_business_id: str,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.get_visit_prescription_for_doctor(
        db,
        visit_business_id,
        current_user.id,
    )


@router.post(
    "/",
    response_model=PrescriptionRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_prescription(
    data: PrescriptionCreate,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.create_prescription_draft(db, data, current_user.id)


@router.get("/", response_model=list[PrescriptionRead])
def list_prescriptions(
    current_user: DoctorUser,
    db: Session = Depends(get_db),
    prescription_status: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    return service.list_doctor_prescriptions(
        db,
        current_user.id,
        status=prescription_status,
        limit=limit,
        offset=offset,
    )


@router.get("/{prescription_id}", response_model=PrescriptionRead)
def get_prescription(
    prescription_id: int,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.get_prescription(db, prescription_id, current_user.id)


@router.patch(
    "/{prescription_id}",
    response_model=PrescriptionRead,
    dependencies=[Depends(require_csrf)],
)
def update_prescription(
    prescription_id: int,
    data: PrescriptionNotesUpdate,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.update_prescription_draft(
        db, prescription_id, data, current_user.id
    )


@router.post(
    "/{prescription_id}/items",
    response_model=PrescriptionItemRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def add_prescription_item(
    prescription_id: int,
    data: PrescriptionItemCreate,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.add_prescription_item(
        db, prescription_id, data, current_user.id
    )


@router.delete(
    "/{prescription_id}/items/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def remove_prescription_item(
    prescription_id: int,
    item_id: int,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    service.remove_prescription_item(
        db, prescription_id, item_id, current_user.id
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{prescription_id}/issue",
    response_model=PrescriptionRead,
    dependencies=[Depends(require_csrf)],
)
def issue_prescription(
    prescription_id: int,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.issue_prescription(db, prescription_id, current_user.id)


@router.post(
    "/{prescription_id}/cancel",
    response_model=PrescriptionRead,
    dependencies=[Depends(require_csrf)],
)
def cancel_prescription(
    prescription_id: int,
    data: PrescriptionCancelRequest,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return service.cancel_prescription(
        db, prescription_id, data, current_user.id
    )
