
"""add billing invoices items and payments

Revision ID: 3d409ab30c25
Revises: 3881307cfab6
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "3d409ab30c25"
down_revision: Union[str, Sequence[str], None] = "3881307cfab6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "invoices",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("invoice_number", sa.String(30), nullable=False),
        sa.Column("visit_id", sa.Integer(), nullable=False),
        sa.Column("patient_id", sa.Integer(), nullable=False),
        sa.Column("created_by_user_id", sa.Integer(), nullable=False),
        sa.Column("subtotal", sa.Numeric(12, 2), nullable=False),
        sa.Column(
            "discount_amount",
            sa.Numeric(12, 2),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column("total_amount", sa.Numeric(12, 2), nullable=False),
        sa.Column(
            "status",
            sa.String(30),
            server_default=sa.text("'Unpaid'"),
            nullable=False,
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('Unpaid', 'Partially Paid', 'Paid', 'Cancelled')",
            name=op.f("ck_invoices_valid_invoice_status"),
        ),
        sa.CheckConstraint(
            "discount_amount >= 0",
            name=op.f("ck_invoices_invoice_discount_nonnegative"),
        ),
        sa.CheckConstraint(
            "subtotal >= 0",
            name=op.f("ck_invoices_invoice_subtotal_nonnegative"),
        ),
        sa.CheckConstraint(
            "total_amount >= 0",
            name=op.f("ck_invoices_invoice_total_nonnegative"),
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_invoices_created_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["patient_id"],
            ["patients.id"],
            name=op.f("fk_invoices_patient_id_patients"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["visit_id"],
            ["visits.id"],
            name=op.f("fk_invoices_visit_id_visits"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_invoices")),
        sa.UniqueConstraint(
            "invoice_number",
            name=op.f("uq_invoices_invoice_number"),
        ),
        sa.UniqueConstraint("visit_id", name="uq_invoices_visit_id"),
    )

    op.create_index(
        "ix_invoices_patient_created",
        "invoices",
        ["patient_id", "created_at"],
    )
    op.create_index(
        "ix_invoices_status_created",
        "invoices",
        ["status", "created_at"],
    )

    op.create_table(
        "invoice_items",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("invoice_id", sa.Integer(), nullable=False),
        sa.Column("description", sa.String(255), nullable=False),
        sa.Column("quantity", sa.Numeric(10, 2), nullable=False),
        sa.Column("unit_price", sa.Numeric(12, 2), nullable=False),
        sa.Column("line_total", sa.Numeric(12, 2), nullable=False),
        sa.CheckConstraint(
            "quantity > 0",
            name=op.f("ck_invoice_items_invoice_item_quantity_positive"),
        ),
        sa.CheckConstraint(
            "unit_price >= 0",
            name=op.f("ck_invoice_items_invoice_item_unit_price_nonnegative"),
        ),
        sa.CheckConstraint(
            "line_total >= 0",
            name=op.f("ck_invoice_items_invoice_item_line_total_nonnegative"),
        ),
        sa.ForeignKeyConstraint(
            ["invoice_id"],
            ["invoices.id"],
            name=op.f("fk_invoice_items_invoice_id_invoices"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_invoice_items")),
    )

    op.create_index(
        "ix_invoice_items_invoice_id",
        "invoice_items",
        ["invoice_id"],
    )

    op.create_table(
        "payments",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("invoice_id", sa.Integer(), nullable=False),
        sa.Column("received_by_user_id", sa.Integer(), nullable=False),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("payment_method", sa.String(30), nullable=False),
        sa.Column("reference_number", sa.String(100), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "amount > 0",
            name=op.f("ck_payments_payment_amount_positive"),
        ),
        sa.CheckConstraint(
            "payment_method IN ('Cash', 'Card', 'Bank Transfer', 'Online')",
            name=op.f("ck_payments_valid_payment_method"),
        ),
        sa.ForeignKeyConstraint(
            ["invoice_id"],
            ["invoices.id"],
            name=op.f("fk_payments_invoice_id_invoices"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["received_by_user_id"],
            ["users.id"],
            name=op.f("fk_payments_received_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payments")),
    )

    op.create_index(
        "ix_payments_invoice_created",
        "payments",
        ["invoice_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_payments_invoice_created", table_name="payments")
    op.drop_table("payments")

    op.drop_index("ix_invoice_items_invoice_id", table_name="invoice_items")
    op.drop_table("invoice_items")

    op.drop_index("ix_invoices_status_created", table_name="invoices")
    op.drop_index("ix_invoices_patient_created", table_name="invoices")
    op.drop_table("invoices")
