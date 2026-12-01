
"""add appointment arrival and visit link

Revision ID: 635376fa8f0d
Revises: 9bbf5eb48f70
Create Date: 2026-11-14 00:10:02.172562
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "635376fa8f0d"
down_revision: Union[str, Sequence[str], None] = "9bbf5eb48f70"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Allow the new Arrived appointment state.
    op.drop_constraint(
        "valid_appointment_status",
        "appointments",
        type_="check",
    )

    op.create_check_constraint(
        "valid_appointment_status",
        "appointments",
        "status IN ('Pending', 'Booked', 'Arrived', 'Completed')",
    )

    # Link a Visit to its originating appointment.
    # NULL remains valid for walk-in visits.
    op.add_column(
        "visits",
        sa.Column("appointment_id", sa.Integer(), nullable=True),
    )

    op.create_foreign_key(
        "fk_visits_appointment_id_appointments",
        "visits",
        "appointments",
        ["appointment_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    # One appointment can create at most one Visit.
    op.create_unique_constraint(
        "uq_visits_appointment_id",
        "visits",
        ["appointment_id"],
    )


def downgrade() -> None:
    op.drop_constraint(
        "uq_visits_appointment_id",
        "visits",
        type_="unique",
    )

    op.drop_constraint(
        "fk_visits_appointment_id_appointments",
        "visits",
        type_="foreignkey",
    )

    op.drop_column("visits", "appointment_id")

    op.drop_constraint(
        "valid_appointment_status",
        "appointments",
        type_="check",
    )

    op.create_check_constraint(
        "valid_appointment_status",
        "appointments",
        "status IN ('Pending', 'Booked', 'Completed')",
    )
