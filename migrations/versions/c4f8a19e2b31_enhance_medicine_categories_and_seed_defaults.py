"""enhance medicine categories and seed initial 15 hospital categories

Revision ID: c4f8a19e2b31
Revises: b7e3c91a4d22
Create Date: 2026-12-14 01:25:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c4f8a19e2b31"
down_revision: Union[str, Sequence[str], None] = "b7e3c91a4d22"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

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


def upgrade() -> None:
    op.add_column(
        "medicine_categories",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )

    # Normalize surrounding whitespace on any pre-existing category names before indexing.
    op.execute(
        sa.text(
            "UPDATE medicine_categories "
            "SET name = btrim(name) "
            "WHERE name <> btrim(name)"
        )
    )

    op.create_index(
        "uq_medicine_categories_lower_name",
        "medicine_categories",
        [sa.text("lower(btrim(name))")],
        unique=True,
    )

    # Idempotently seed the 15 initial categories while preserving existing records.
    bind = op.get_bind()
    insert_stmt = sa.text(
        """
        INSERT INTO medicine_categories (name, description, is_active)
        SELECT CAST(:name AS VARCHAR(100)), CAST(:description AS TEXT), true
        WHERE NOT EXISTS (
            SELECT 1
            FROM medicine_categories
            WHERE lower(btrim(name)) = lower(btrim(CAST(:name AS TEXT)))
        )
        """
    )
    for name, description in INITIAL_MEDICINE_CATEGORIES:
        bind.execute(insert_stmt, {"name": name, "description": description})


def downgrade() -> None:
    # Do not delete categories on downgrade because existing medicines may reference them.
    op.drop_index(
        "uq_medicine_categories_lower_name",
        table_name="medicine_categories",
    )
    op.drop_column("medicine_categories", "updated_at")
