from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.db.models import Medicine, MedicineCategory


# -------------------------
# Medicine Categories
# -------------------------


def get_category_by_id(
    db: Session,
    category_id: int,
) -> MedicineCategory | None:
    return db.scalar(
        select(MedicineCategory).where(
            MedicineCategory.id == category_id
        )
    )


def get_category_by_name(
    db: Session,
    name: str,
) -> MedicineCategory | None:
    normalized = " ".join(name.strip().split()).lower()
    if not normalized:
        return None
    return db.scalar(
        select(MedicineCategory).where(
            func.lower(func.trim(MedicineCategory.name)) == normalized
        )
    )


def list_categories(
    db: Session,
    include_inactive: bool = False,
    search: str | None = None,
) -> list[MedicineCategory]:
    statement = select(MedicineCategory)

    if not include_inactive:
        statement = statement.where(
            MedicineCategory.is_active.is_(True)
        )

    if search and search.strip():
        search_term = f"%{search.strip()}%"
        statement = statement.where(
            MedicineCategory.name.ilike(search_term)
            | MedicineCategory.description.ilike(search_term)
        )

    return list(
        db.scalars(statement.order_by(MedicineCategory.name.asc())).all()
    )


def create_category(
    db: Session,
    category: MedicineCategory,
) -> MedicineCategory:
    db.add(category)
    db.flush()
    return category


# -------------------------
# Medicines
# -------------------------


def get_medicine_by_id(
    db: Session,
    medicine_id: int,
) -> Medicine | None:
    return db.scalar(
        select(Medicine)
        .options(selectinload(Medicine.category))
        .where(Medicine.id == medicine_id)
    )


def get_medicine_by_code(
    db: Session,
    medicine_code: str,
) -> Medicine | None:
    return db.scalar(
        select(Medicine)
        .options(selectinload(Medicine.category))
        .where(Medicine.medicine_code == medicine_code)
    )


def list_medicines(
    db: Session,
    category_id: int | None = None,
    search: str | None = None,
    include_inactive: bool = False,
) -> list[Medicine]:
    statement = (
        select(Medicine)
        .join(MedicineCategory, MedicineCategory.id == Medicine.category_id)
        .options(selectinload(Medicine.category))
    )

    if not include_inactive:
        statement = statement.where(
            Medicine.is_active.is_(True)
        )

    if category_id is not None:
        statement = statement.where(
            Medicine.category_id == category_id
        )

    if search and search.strip():
        search_term = f"%{search.strip()}%"
        statement = statement.where(
            Medicine.generic_name.ilike(search_term)
            | Medicine.brand_name.ilike(search_term)
            | Medicine.medicine_code.ilike(search_term)
            | MedicineCategory.name.ilike(search_term)
        )

    statement = statement.order_by(Medicine.generic_name.asc())

    return list(db.scalars(statement).all())


def create_medicine(
    db: Session,
    medicine: Medicine,
) -> Medicine:
    db.add(medicine)
    db.flush()
    return medicine
