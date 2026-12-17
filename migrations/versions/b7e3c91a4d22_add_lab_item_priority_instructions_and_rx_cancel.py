"""add lab item priority instructions and prescription cancellation metadata

Revision ID: b7e3c91a4d22
Revises: 9c4a2e1d7f10
Create Date: 2026-12-08 01:18:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b7e3c91a4d22"
down_revision: Union[str, Sequence[str], None] = "9c4a2e1d7f10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "lab_order_items",
        sa.Column(
            "priority",
            sa.String(length=20),
            server_default=sa.text("'Routine'"),
            nullable=False,
        ),
    )
    op.add_column(
        "lab_order_items",
        sa.Column("instructions", sa.Text(), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_lab_order_items_valid_lab_item_priority"),
        "lab_order_items",
        "priority IN ('Routine', 'Urgent', 'STAT')",
    )

    op.add_column(
        "prescriptions",
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "prescriptions",
        sa.Column("cancelled_by_user_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "prescriptions",
        sa.Column("cancellation_reason", sa.String(length=500), nullable=True),
    )
    op.create_foreign_key(
        op.f("fk_prescriptions_cancelled_by_user_id_users"),
        "prescriptions",
        "users",
        ["cancelled_by_user_id"],
        ["id"],
        ondelete="RESTRICT",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("fk_prescriptions_cancelled_by_user_id_users"),
        "prescriptions",
        type_="foreignkey",
    )
    op.drop_column("prescriptions", "cancellation_reason")
    op.drop_column("prescriptions", "cancelled_by_user_id")
    op.drop_column("prescriptions", "cancelled_at")

    op.drop_constraint(
        op.f("ck_lab_order_items_valid_lab_item_priority"),
        "lab_order_items",
        type_="check",
    )
    op.drop_column("lab_order_items", "instructions")
    op.drop_column("lab_order_items", "priority")
