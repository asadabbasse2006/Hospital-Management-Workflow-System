"""allow stock adjustments beyond received quantity

Revision ID: 61bab1192f38
Revises: 3b1a77a9e5a5
Create Date: 2026-11-20 14:24:05.368256
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa



revision: str = '61bab1192f38'
down_revision: Union[str, Sequence[str], None] = '3b1a77a9e5a5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_constraint(
        op.f("ck_stock_batches_stock_batch_available_not_exceed_received"),
        "stock_batches",
        type_="check",
    )


def downgrade() -> None:
    op.create_check_constraint(
        op.f("ck_stock_batches_stock_batch_available_not_exceed_received"),
        "stock_batches",
        "available_quantity <= received_quantity",
    )

