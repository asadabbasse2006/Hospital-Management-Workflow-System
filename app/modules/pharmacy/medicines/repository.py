
from sqlalchemy import select
from sqlalchemy.orm import Session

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
    return db.scalar(
        select(MedicineCategory).where(
            MedicineCategory.name == name
        )
    )


def list_categories(
    db: Session,
    include_inactive: bool = False,
) -> list[MedicineCategory]:
    statement = select(MedicineCategory)

    if not include_inactive:
        statement = statement.where(
            MedicineCategory.is_active.is_(True)
        )

    return list(
        db.scalars(statement.order_by(MedicineCategory.name)).all()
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
        select(Medicine).where(Medicine.id == medicine_id)
    )


def get_medicine_by_code(
    db: Session,
    medicine_code: str,
) -> Medicine | None:
    return db.scalar(
        select(Medicine).where(
            Medicine.medicine_code == medicine_code
        )
    )


def list_medicines(
    db: Session,
    category_id: int | None = None,
    search: str | None = None,
    include_inactive: bool = False,
) -> list[Medicine]:
    statement = select(Medicine)

    if not include_inactive:
        statement = statement.where(
            Medicine.is_active.is_(True)
        )

    if category_id is not None:
        statement = statement.where(
            Medicine.category_id == category_id
        )

    if search:
        search_term = f"%{search.strip()}%"
        statement = statement.where(
            Medicine.generic_name.ilike(search_term)
            | Medicine.brand_name.ilike(search_term)
            | Medicine.medicine_code.ilike(search_term)
        )

    statement = statement.order_by(Medicine.generic_name)

    return list(db.scalars(statement).all())


def create_medicine(
    db: Session,
    medicine: Medicine,
) -> Medicine:
    db.add(medicine)
    db.flush()
    return medicine
