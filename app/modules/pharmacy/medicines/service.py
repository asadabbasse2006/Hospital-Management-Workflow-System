from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import Medicine, MedicineCategory, User
from app.modules.audit import service as audit
from app.modules.pharmacy.medicines import repository
from app.modules.pharmacy.medicines.schemas import (
    MedicineCategoryCreate,
    MedicineCategoryUpdate,
    MedicineCreate,
    MedicineUpdate,
)

INITIAL_MEDICINE_CATEGORIES: tuple[tuple[str, str], ...] = (
    ("Analgesics", "Pain relief and fever medicines."),
    ("Antibiotics", "Medicines used to treat bacterial infections."),
    ("Antihistamines", "Allergy-related medicines."),
    ("Antidiabetics", "Diabetes management medicines."),
    ("Antihypertensives", "Blood pressure management medicines."),
    ("Cardiovascular", "Heart and circulatory system medicines."),
    ("Gastrointestinal", "Digestive system medicines."),
    ("Respiratory", "Respiratory system medicines."),
    ("Antifungals", "Fungal infection treatments."),
    ("Antivirals", "Viral infection treatments."),
    ("Dermatological", "Skin-related medicines."),
    ("Vitamins & Supplements", "Vitamins and nutritional supplements."),
    ("Electrolytes", "Electrolyte replacement products."),
    ("Antiseptics & Disinfectants", "Infection prevention products."),
    ("Other", "Medicines that do not fit existing categories."),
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
    *,
    require_active: bool = True,
) -> MedicineCategory:
    category = repository.get_category_by_id(db, category_id)

    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Medicine category not found.",
        )

    if require_active and not category.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot assign a medicine to an inactive category.",
        )

    return category


def _record_category_audit(
    db: Session,
    *,
    action: str,
    actor_user_id: int | None,
    category: MedicineCategory,
    details: dict,
) -> None:
    if actor_user_id is None:
        return
    actor = db.get(User, actor_user_id)
    if actor is None:
        return
    audit.record(
        db,
        action=action,
        actor=actor,
        entity_type="medicine_category",
        entity_id=str(category.id),
        details=details,
    )


# -------------------------
# Medicine Category Seeding
# -------------------------


def seed_initial_medicine_categories(
    db: Session,
    *,
    commit: bool = True,
) -> list[MedicineCategory]:
    """Idempotently seed the 15 standard hospital medicine categories."""
    existing_rows = db.scalars(select(MedicineCategory)).all()
    existing_by_lower = {
        " ".join(row.name.strip().split()).lower(): row
        for row in existing_rows
    }

    for name, description in INITIAL_MEDICINE_CATEGORIES:
        normalized = " ".join(name.strip().split()).lower()
        if normalized not in existing_by_lower:
            cat = MedicineCategory(
                name=name,
                description=description,
                is_active=True,
            )
            db.add(cat)
            existing_by_lower[normalized] = cat

    db.flush()
    if commit:
        db.commit()

    return repository.list_categories(db, include_inactive=True)


# -------------------------
# Medicine Category Services
# -------------------------


def create_category(
    db: Session,
    data: MedicineCategoryCreate,
    *,
    actor_user_id: int | None = None,
) -> MedicineCategory:
    name = " ".join(data.name.strip().split())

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
    _record_category_audit(
        db,
        action=audit.PHARMACY_CATEGORY_CREATED,
        actor_user_id=actor_user_id,
        category=category,
        details={"name": category.name, "is_active": True},
    )
    return _save_record(db, category)


def list_categories(
    db: Session,
    include_inactive: bool = False,
    search: str | None = None,
) -> list[MedicineCategory]:
    return repository.list_categories(
        db,
        include_inactive=include_inactive,
        search=search,
    )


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
    *,
    actor_user_id: int | None = None,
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
        updates["name"] = " ".join(updates["name"].strip().split())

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

    category.updated_at = datetime.now(timezone.utc)
    db.flush()

    _record_category_audit(
        db,
        action=audit.PHARMACY_CATEGORY_UPDATED,
        actor_user_id=actor_user_id,
        category=category,
        details={
            "updated_fields": sorted(updates.keys()),
            "is_active": category.is_active,
        },
    )
    return _save_record(db, category)


def deactivate_category(
    db: Session,
    category_id: int,
    *,
    actor_user_id: int | None = None,
) -> MedicineCategory:
    """Soft-deactivate a category safely without removing historical links."""
    category = get_category(db, category_id)
    category.is_active = False
    category.updated_at = datetime.now(timezone.utc)
    db.flush()

    _record_category_audit(
        db,
        action=audit.PHARMACY_CATEGORY_DEACTIVATED,
        actor_user_id=actor_user_id,
        category=category,
        details={"name": category.name, "is_active": False},
    )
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

    _validate_category(db, data.category_id, require_active=True)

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
    saved = _save_record(db, medicine)
    return repository.get_medicine_by_id(db, saved.id) or saved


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
        changing_category = updates["category_id"] != medicine.category_id
        _validate_category(
            db,
            updates["category_id"],
            require_active=changing_category,
        )

    for field in ("generic_name", "dosage_form", "unit_of_measure"):
        if field in updates:
            updates[field] = updates[field].strip()

    for field, value in updates.items():
        setattr(medicine, field, value)

    saved = _save_record(db, medicine)
    return repository.get_medicine_by_id(db, saved.id) or saved
