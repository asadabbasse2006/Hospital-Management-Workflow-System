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
from app.modules.pharmacy.medicines.schemas import (
    MedicineCategoryCreate,
    MedicineCategoryRead,
    MedicineCategoryUpdate,
    MedicineCreate,
    MedicineRead,
    MedicineUpdate,
)
from app.modules.pharmacy.medicines.service import (
    create_category,
    create_medicine,
    deactivate_category,
    get_category,
    get_medicine,
    list_categories,
    list_medicines,
    update_category,
    update_medicine,
)


router = APIRouter(
    prefix="/pharmacy/medicines",
    tags=["Pharmacy - Medicines"],
    dependencies=[Depends(get_current_user)],
)


PharmacyStaff = Annotated[
    UserPublic,
    Depends(require_roles("Admin", "Pharmacy Assistant")),
]


# -------------------------
# Medicine Category Routes
# -------------------------


@router.post(
    "/categories",
    response_model=MedicineCategoryRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_new_category(
    data: MedicineCategoryCreate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return create_category(
        db=db,
        data=data,
        actor_user_id=current_user.id,
    )


@router.get(
    "/categories",
    response_model=list[MedicineCategoryRead],
)
def read_categories(
    current_user: PharmacyStaff,
    include_inactive: bool = Query(default=False),
    search: str | None = Query(default=None, min_length=1, max_length=100),
    db: Session = Depends(get_db),
):
    return list_categories(
        db=db,
        include_inactive=include_inactive,
        search=search,
    )


@router.get(
    "/categories/{category_id}",
    response_model=MedicineCategoryRead,
)
def read_category(
    category_id: int,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return get_category(
        db=db,
        category_id=category_id,
    )


@router.put(
    "/categories/{category_id}",
    response_model=MedicineCategoryRead,
    dependencies=[Depends(require_csrf)],
)
@router.patch(
    "/categories/{category_id}",
    response_model=MedicineCategoryRead,
    dependencies=[Depends(require_csrf)],
)
def update_existing_category(
    category_id: int,
    data: MedicineCategoryUpdate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return update_category(
        db=db,
        category_id=category_id,
        data=data,
        actor_user_id=current_user.id,
    )


@router.delete(
    "/categories/{category_id}",
    response_model=MedicineCategoryRead,
    dependencies=[Depends(require_csrf)],
)
def deactivate_existing_category(
    category_id: int,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return deactivate_category(
        db=db,
        category_id=category_id,
        actor_user_id=current_user.id,
    )


# -------------------------
# Medicine Routes
# -------------------------


@router.post(
    "",
    response_model=MedicineRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_new_medicine(
    data: MedicineCreate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return create_medicine(
        db=db,
        data=data,
    )


@router.get(
    "",
    response_model=list[MedicineRead],
)
def read_medicines(
    current_user: PharmacyStaff,
    category_id: int | None = Query(default=None, gt=0),
    search: str | None = Query(default=None, min_length=1, max_length=200),
    include_inactive: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    return list_medicines(
        db=db,
        category_id=category_id,
        search=search,
        include_inactive=include_inactive,
    )


@router.get(
    "/{medicine_id}",
    response_model=MedicineRead,
)
def read_medicine(
    medicine_id: int,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return get_medicine(
        db=db,
        medicine_id=medicine_id,
    )


@router.patch(
    "/{medicine_id}",
    response_model=MedicineRead,
    dependencies=[Depends(require_csrf)],
)
def update_existing_medicine(
    medicine_id: int,
    data: MedicineUpdate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return update_medicine(
        db=db,
        medicine_id=medicine_id,
        data=data,
    )
