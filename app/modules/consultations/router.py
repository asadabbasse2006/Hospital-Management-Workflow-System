from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import (
    get_current_user,
    require_csrf,
    require_roles,
)
from app.modules.auth.schemas import UserPublic
from app.modules.consultations.schemas import (
    ConsultationCreate,
    ConsultationFinalizeRequest,
    ConsultationFinalizeResponse,
    ConsultationOrdersDraftRequest,
    ConsultationOrdersDraftResponse,
    ConsultationRead,
    ConsultationUpdate,
)
from app.modules.consultations.service import (
    complete_consultation,
    create_consultation_draft,
    finalize_consultation_with_orders,
    get_visit_consultation,
    save_consultation_orders_draft,
    update_consultation_draft,
)


router = APIRouter(
    prefix="/consultations",
    tags=["Consultations"],
    dependencies=[Depends(get_current_user)],
)

DoctorUser = Annotated[
    UserPublic,
    Depends(require_roles("Doctor")),
]


@router.post(
    "/visits/{visit_business_id}",
    response_model=ConsultationRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_draft(
    visit_business_id: str,
    data: ConsultationCreate,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return create_consultation_draft(
        db=db,
        visit_business_id=visit_business_id,
        data=data,
        doctor_user_id=current_user.id,
    )


@router.get(
    "/visits/{visit_business_id}",
    response_model=ConsultationRead,
)
def read_consultation(
    visit_business_id: str,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return get_visit_consultation(
        db=db,
        visit_business_id=visit_business_id,
        doctor_user_id=current_user.id,
    )


@router.patch(
    "/visits/{visit_business_id}",
    response_model=ConsultationRead,
    dependencies=[Depends(require_csrf)],
)
def update_draft(
    visit_business_id: str,
    data: ConsultationUpdate,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return update_consultation_draft(
        db=db,
        visit_business_id=visit_business_id,
        data=data,
        doctor_user_id=current_user.id,
    )


@router.put(
    "/visits/{visit_business_id}/orders-draft",
    response_model=ConsultationOrdersDraftResponse,
    dependencies=[Depends(require_csrf)],
)
def save_orders_draft(
    visit_business_id: str,
    data: ConsultationOrdersDraftRequest,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return save_consultation_orders_draft(
        db=db,
        visit_business_id=visit_business_id,
        data=data,
        current_user=current_user,
    )


@router.post(
    "/visits/{visit_business_id}/finalize",
    response_model=ConsultationFinalizeResponse,
    dependencies=[Depends(require_csrf)],
)
def finalize_consultation(
    visit_business_id: str,
    data: ConsultationFinalizeRequest,
    request: Request,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return finalize_consultation_with_orders(
        db=db,
        visit_business_id=visit_business_id,
        data=data,
        current_user=current_user,
        request=request,
    )


@router.post(
    "/visits/{visit_business_id}/complete",
    response_model=ConsultationRead,
    dependencies=[Depends(require_csrf)],
)
def finish_consultation(
    visit_business_id: str,
    current_user: DoctorUser,
    db: Session = Depends(get_db),
):
    return complete_consultation(
        db=db,
        visit_business_id=visit_business_id,
        doctor_user_id=current_user.id,
    )
