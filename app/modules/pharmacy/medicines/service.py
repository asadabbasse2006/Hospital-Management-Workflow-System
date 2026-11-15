
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.db.models import Medicine, MedicineCategory
from app.modules.pharmacy.medicines import repository
from app.modules.pharmacy.medicines.schemas import (
    MedicineCategoryCreate,
    MedicineCategoryUpdate,
    MedicineCreate,
    MedicineUpdate,
)


# -------------------------
# Helper Functions
# -------------------------

def _save_record(db: Session, record):
    try:
        db.commit()
        db.refresh(record)
        return record
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A record with the supplied unique value already exists.",
        )


def _validate_category(
    db: Session,
    category_id: int,
) -> MedicineCategory:
    category = repository.get_category_by_id(db, category_id)

    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Medicine category not found.",
        )

    if not category.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot assign a medicine to an inactive category.",
        )

    return category


# -------------------------
# Medicine Category Services
# -------------------------

def create_category(
    db: Session,
    data: MedicineCategoryCreate,
) -> MedicineCategory:
    name = data.name.strip()

    if repository.get_category_by_name(db, name):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Medicine category already exists.",
        )

    category = MedicineCategory(
        name=name,
        description=data.description,
    )

    repository.create_category(db, category)
    return _save_record(db, category)


def list_categories(
    db: Session,
    include_inactive: bool = False,
) -> list[MedicineCategory]:
    return repository.list_categories(db, include_inactive)


def get_category(
    db: Session,
    category_id: int,
) -> MedicineCategory:
    category = repository.get_category_by_id(db, category_id)

    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Medicine category not found.",
        )

    return category


def update_category(
    db: Session,
    category_id: int,
    data: MedicineCategoryUpdate,
) -> MedicineCategory:
    category = get_category(db, category_id)
    updates = data.model_dump(exclude_unset=True)

    for field, value in updates.items():
        if value is None and field != "description":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"{field} cannot be null.",
            )

    if "name" in updates and updates["name"] is not None:
        updates["name"] = updates["name"].strip()

        existing = repository.get_category_by_name(
            db, updates["name"]
        )

        if existing and existing.id != category.id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Medicine category name already exists.",
            )

    for field, value in updates.items():
        setattr(category, field, value)

    return _save_record(db, category)


# -------------------------
# Medicine Services
# -------------------------

def create_medicine(
    db: Session,
    data: MedicineCreate,
) -> Medicine:
    medicine_code = data.medicine_code.strip()

    if repository.get_medicine_by_code(db, medicine_code):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Medicine code already exists.",
        )

    _validate_category(db, data.category_id)

    medicine = Medicine(
        medicine_code=medicine_code,
        generic_name=data.generic_name.strip(),
        brand_name=data.brand_name,
        category_id=data.category_id,
        strength=data.strength,
        dosage_form=data.dosage_form.strip(),
        manufacturer=data.manufacturer,
        unit_of_measure=data.unit_of_measure.strip(),
        selling_price=data.selling_price,
        reorder_level=data.reorder_level,
        requires_prescription=data.requires_prescription,
    )

    repository.create_medicine(db, medicine)
    return _save_record(db, medicine)


def list_medicines(
    db: Session,
    category_id: int | None = None,
    search: str | None = None,
    include_inactive: bool = False,
) -> list[Medicine]:
    if category_id is not None:
        category = repository.get_category_by_id(db, category_id)

        if category is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Medicine category not found.",
            )

    return repository.list_medicines(
        db=db,
        category_id=category_id,
        search=search,
        include_inactive=include_inactive,
    )


def get_medicine(
    db: Session,
    medicine_id: int,
) -> Medicine:
    medicine = repository.get_medicine_by_id(db, medicine_id)

    if medicine is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Medicine not found.",
        )

    return medicine


def update_medicine(
    db: Session,
    medicine_id: int,
    data: MedicineUpdate,
) -> Medicine:
    medicine = get_medicine(db, medicine_id)
    updates = data.model_dump(exclude_unset=True)

    nullable_fields = {
        "brand_name",
        "strength",
        "manufacturer",
    }

    for field, value in updates.items():
        if value is None and field not in nullable_fields:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"{field} cannot be null.",
            )

    if "medicine_code" in updates:
        updates["medicine_code"] = updates["medicine_code"].strip()

        existing = repository.get_medicine_by_code(
            db, updates["medicine_code"]
        )

        if existing and existing.id != medicine.id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Medicine code already exists.",
            )

    if "category_id" in updates:
        _validate_category(db, updates["category_id"])

    for field in ("generic_name", "dosage_form", "unit_of_measure"):
        if field in updates:
            updates[field] = updates[field].strip()

    for field, value in updates.items():
        setattr(medicine, field, value)

    return _save_record(db, medicine)
