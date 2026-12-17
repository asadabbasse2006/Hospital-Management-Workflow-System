"""Idempotently seed the 15 standard HWMS Medicine Categories.

Safe to run multiple times: existing categories and linked medicines are
preserved without duplication. Never prints database passwords or secrets.

Usage:
    python -m scripts.seed_medicine_categories
"""

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import inspect
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.db.session import SessionLocal, engine
from app.modules.pharmacy.medicines.service import (
    INITIAL_MEDICINE_CATEGORIES,
    seed_initial_medicine_categories,
)


def main() -> int:
    db_name = make_url(settings.database_url).database or "<unknown>"
    print(f"Target database: {db_name} (APP_ENV={settings.app_env})")

    inspector = inspect(engine)
    if "medicine_categories" not in inspector.get_table_names():
        raise SystemExit(
            "Table 'medicine_categories' does not exist. Run Alembic migrations first."
        )

    with SessionLocal() as db:
        categories = seed_initial_medicine_categories(db, commit=True)
        active_count = sum(1 for c in categories if c.is_active)
        print(
            f"Seed complete for '{db_name}': {len(categories)} total categories "
            f"({active_count} active; {len(INITIAL_MEDICINE_CATEGORIES)} standard defaults ensured)."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
