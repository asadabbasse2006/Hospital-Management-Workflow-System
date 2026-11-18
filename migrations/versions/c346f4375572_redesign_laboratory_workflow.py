"""redesign laboratory workflow

Revision ID: c346f4375572
Revises: 8ba520bc9311
Create Date: 2026-11-15 17:58:06.555419
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from sqlalchemy.dialects import postgresql

revision: str = 'c346f4375572'
down_revision: Union[str, Sequence[str], None] = '8ba520bc9311'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('samples',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('sample_code', sa.String(length=30), nullable=False),
    sa.Column('visit_pk', sa.Integer(), nullable=False),
    sa.Column('specimen_type', sa.String(length=80), nullable=False),
    sa.Column('collected_by_user_id', sa.Integer(), nullable=False),
    sa.Column('collected_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('notes', sa.String(length=500), nullable=True),
    sa.ForeignKeyConstraint(['collected_by_user_id'], ['users.id'], name=op.f('fk_samples_collected_by_user_id_users'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['visit_pk'], ['visits.id'], name=op.f('fk_samples_visit_pk_visits'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_samples')),
    sa.UniqueConstraint('sample_code', name=op.f('uq_samples_sample_code'))
    )
    op.create_index(op.f('ix_samples_visit_pk'), 'samples', ['visit_pk'], unique=False)
    op.create_table('lab_order_items',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('order_id', sa.Integer(), nullable=False),
    sa.Column('test_id', sa.Integer(), nullable=False),
    sa.Column('department_id', sa.Integer(), nullable=True),
    sa.Column('status', sa.String(length=30), server_default=sa.text("'Ordered'"), nullable=False),
    sa.Column('fee', sa.Numeric(precision=12, scale=2), server_default=sa.text('0'), nullable=False),
    sa.Column('estimated_tat_minutes', sa.Integer(), nullable=True),
    sa.Column('ordered_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('specimen_collected_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('result_entered_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('finalized_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('cancelled_by_user_id', sa.Integer(), nullable=True),
    sa.Column('cancellation_reason', sa.String(length=500), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("status IN ('Ordered', 'Specimen Collected', 'Pending Verification', 'Reverification Requested', 'Finalized', 'Cancelled')", name=op.f('ck_lab_order_items_valid_lab_item_status')),
    sa.CheckConstraint('fee >= 0', name=op.f('ck_lab_order_items_non_negative_fee')),
    sa.ForeignKeyConstraint(['cancelled_by_user_id'], ['users.id'], name=op.f('fk_lab_order_items_cancelled_by_user_id_users'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['department_id'], ['departments.id'], name=op.f('fk_lab_order_items_department_id_departments'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['order_id'], ['lab_orders.id'], name=op.f('fk_lab_order_items_order_id_lab_orders'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['test_id'], ['lab_tests.id'], name=op.f('fk_lab_order_items_test_id_lab_tests'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_lab_order_items'))
    )
    op.create_index('ix_lab_order_items_dept_status', 'lab_order_items', ['department_id', 'status'], unique=False)
    op.create_index(op.f('ix_lab_order_items_order_id'), 'lab_order_items', ['order_id'], unique=False)
    op.create_index(op.f('ix_lab_order_items_test_id'), 'lab_order_items', ['test_id'], unique=False)
    op.create_index('uq_lab_order_items_active_test', 'lab_order_items', ['order_id', 'test_id'], unique=True, postgresql_where=sa.text("status <> 'Cancelled'"))
    op.create_table('lab_reports',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('report_code', sa.String(length=30), nullable=False),
    sa.Column('order_id', sa.Integer(), nullable=False),
    sa.Column('status', sa.String(length=30), server_default=sa.text("'Finalized'"), nullable=False),
    sa.Column('finalized_by_user_id', sa.Integer(), nullable=False),
    sa.Column('finalized_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('last_corrected_by_user_id', sa.Integer(), nullable=True),
    sa.Column('last_corrected_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("status IN ('Finalized', 'Correction Requested')", name=op.f('ck_lab_reports_valid_lab_report_status')),
    sa.ForeignKeyConstraint(['finalized_by_user_id'], ['users.id'], name=op.f('fk_lab_reports_finalized_by_user_id_users'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['last_corrected_by_user_id'], ['users.id'], name=op.f('fk_lab_reports_last_corrected_by_user_id_users'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['order_id'], ['lab_orders.id'], name=op.f('fk_lab_reports_order_id_lab_orders'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_lab_reports')),
    sa.UniqueConstraint('order_id', name=op.f('uq_lab_reports_order_id')),
    sa.UniqueConstraint('report_code', name=op.f('uq_lab_reports_report_code'))
    )
    op.create_table('lab_correction_requests',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('report_id', sa.Integer(), nullable=False),
    sa.Column('requested_by_user_id', sa.Integer(), nullable=False),
    sa.Column('reason', sa.String(length=1000), nullable=False),
    sa.Column('status', sa.String(length=20), server_default=sa.text("'Requested'"), nullable=False),
    sa.Column('requested_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('handled_by_user_id', sa.Integer(), nullable=True),
    sa.Column('handled_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('resolution_note', sa.String(length=1000), nullable=True),
    sa.CheckConstraint("status IN ('Requested', 'Completed', 'Rejected')", name=op.f('ck_lab_correction_requests_valid_lab_correction_status')),
    sa.ForeignKeyConstraint(['handled_by_user_id'], ['users.id'], name=op.f('fk_lab_correction_requests_handled_by_user_id_users'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['report_id'], ['lab_reports.id'], name=op.f('fk_lab_correction_requests_report_id_lab_reports'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['requested_by_user_id'], ['users.id'], name=op.f('fk_lab_correction_requests_requested_by_user_id_users'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_lab_correction_requests'))
    )
    op.create_index(op.f('ix_lab_correction_requests_report_id'), 'lab_correction_requests', ['report_id'], unique=False)
    op.create_index('uq_lab_correction_open_per_report', 'lab_correction_requests', ['report_id'], unique=True, postgresql_where=sa.text("status = 'Requested'"))
    op.create_table('lab_report_comments',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('report_id', sa.Integer(), nullable=False),
    sa.Column('author_user_id', sa.Integer(), nullable=False),
    sa.Column('author_role', sa.String(length=50), nullable=False),
    sa.Column('comment', sa.Text(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['author_user_id'], ['users.id'], name=op.f('fk_lab_report_comments_author_user_id_users'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['report_id'], ['lab_reports.id'], name=op.f('fk_lab_report_comments_report_id_lab_reports'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_lab_report_comments'))
    )
    op.create_index(op.f('ix_lab_report_comments_report_id'), 'lab_report_comments', ['report_id'], unique=False)
    op.create_table('sample_tests',
    sa.Column('sample_id', sa.Integer(), nullable=False),
    sa.Column('order_item_id', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['order_item_id'], ['lab_order_items.id'], name=op.f('fk_sample_tests_order_item_id_lab_order_items'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['sample_id'], ['samples.id'], name=op.f('fk_sample_tests_sample_id_samples'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('sample_id', 'order_item_id', name=op.f('pk_sample_tests')),
    sa.UniqueConstraint('order_item_id', name=op.f('uq_sample_tests_order_item_id'))
    )
    op.create_table('lab_result_revisions',
    sa.Column('id', sa.BigInteger(), nullable=False),
    sa.Column('result_id', sa.Integer(), nullable=False),
    sa.Column('correction_id', sa.Integer(), nullable=False),
    sa.Column('previous_value', sa.Text(), nullable=False),
    sa.Column('new_value', sa.Text(), nullable=False),
    sa.Column('previous_abnormal_flag', sa.Boolean(), nullable=True),
    sa.Column('new_abnormal_flag', sa.Boolean(), nullable=True),
    sa.Column('changed_by_user_id', sa.Integer(), nullable=False),
    sa.Column('changed_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['changed_by_user_id'], ['users.id'], name=op.f('fk_lab_result_revisions_changed_by_user_id_users'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['correction_id'], ['lab_correction_requests.id'], name=op.f('fk_lab_result_revisions_correction_id_lab_correction_requests'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['result_id'], ['lab_results.id'], name=op.f('fk_lab_result_revisions_result_id_lab_results'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_lab_result_revisions'))
    )
    op.create_index(op.f('ix_lab_result_revisions_correction_id'), 'lab_result_revisions', ['correction_id'], unique=False)
    op.create_index(op.f('ix_lab_result_revisions_result_id'), 'lab_result_revisions', ['result_id'], unique=False)
    op.add_column('lab_order_history', sa.Column('item_id', sa.Integer(), nullable=True))
    op.create_index(op.f('ix_lab_order_history_item_id'), 'lab_order_history', ['item_id'], unique=False)
    op.create_foreign_key(op.f('fk_lab_order_history_item_id_lab_order_items'), 'lab_order_history', 'lab_order_items', ['item_id'], ['id'], ondelete='RESTRICT')
    op.add_column('lab_tests', sa.Column('department_id', sa.Integer(), nullable=True))
    op.add_column('lab_tests', sa.Column('fee', sa.Numeric(precision=12, scale=2), server_default=sa.text('0'), nullable=False))
    op.add_column('lab_tests', sa.Column('estimated_tat_minutes', sa.Integer(), nullable=True))
    op.create_index(op.f('ix_lab_tests_department_id'), 'lab_tests', ['department_id'], unique=False)
    op.create_foreign_key(op.f('fk_lab_tests_department_id_departments'), 'lab_tests', 'departments', ['department_id'], ['id'], ondelete='RESTRICT')
    op.add_column('lab_orders', sa.Column('order_code', sa.String(length=30), nullable=True))
    op.add_column('lab_results', sa.Column('order_item_id', sa.Integer(), nullable=True))

    # ------------------------------------------------------------------
    # Data conversion: every legacy order (one test each) becomes one new
    # order with one item. Item/sample/report ids reuse the legacy order id
    # so results and history can be re-pointed without a mapping table.
    # ------------------------------------------------------------------
    op.execute(
        """
        UPDATE lab_orders
        SET order_code = 'LO-LEGACY-' || lpad(id::text, 5, '0')
        """
    )

    op.execute(
        """
        INSERT INTO lab_order_items (
            id, order_id, test_id, department_id, status, fee,
            estimated_tat_minutes, ordered_at, specimen_collected_at,
            result_entered_at, finalized_at, cancelled_at,
            cancelled_by_user_id, cancellation_reason, created_at, updated_at
        )
        SELECT
            o.id, o.id, o.test_id, t.department_id,
            CASE o.status
                WHEN 'In Progress' THEN 'Specimen Collected'
                WHEN 'Released' THEN 'Finalized'
                ELSE o.status
            END,
            0, NULL, o.created_at, o.specimen_collected_at,
            CASE WHEN o.status IN ('Pending Verification', 'Released') THEN
                (SELECT max(r.entered_at) FROM lab_results r
                 WHERE r.order_id = o.id)
            END,
            CASE WHEN o.status = 'Released' THEN
                COALESCE(
                    (SELECT max(h.changed_at) FROM lab_order_history h
                     WHERE h.order_id = o.id AND h.action = 'RESULTS_RELEASED'),
                    o.updated_at)
            END,
            o.cancelled_at, o.cancelled_by_user_id, o.cancellation_reason,
            o.created_at, o.updated_at
        FROM lab_orders o
        JOIN lab_tests t ON t.id = o.test_id
        """
    )

    op.execute(
        """
        INSERT INTO samples (
            id, sample_code, visit_pk, specimen_type,
            collected_by_user_id, collected_at
        )
        SELECT
            o.id, 'SMP-LEGACY-' || lpad(o.id::text, 5, '0'), o.visit_pk,
            t.specimen_type,
            COALESCE(o.specimen_collected_by_user_id, o.ordered_by_user_id),
            o.specimen_collected_at
        FROM lab_orders o
        JOIN lab_tests t ON t.id = o.test_id
        WHERE o.specimen_collected_at IS NOT NULL
        """
    )
    op.execute(
        """
        INSERT INTO sample_tests (sample_id, order_item_id)
        SELECT id, id FROM samples WHERE sample_code LIKE 'SMP-LEGACY-%'
        """
    )

    op.execute(
        """
        INSERT INTO lab_reports (
            id, report_code, order_id, status, finalized_by_user_id,
            finalized_at
        )
        SELECT
            o.id, 'RPT-LEGACY-' || lpad(o.id::text, 5, '0'), o.id,
            'Finalized',
            COALESCE(
                (SELECT h.changed_by_user_id FROM lab_order_history h
                 WHERE h.order_id = o.id AND h.action = 'RESULTS_RELEASED'
                 ORDER BY h.id DESC LIMIT 1),
                o.ordered_by_user_id),
            i.finalized_at
        FROM lab_orders o
        JOIN lab_order_items i ON i.id = o.id
        WHERE o.status = 'Released'
        """
    )

    op.execute("UPDATE lab_results SET order_item_id = order_id")
    op.execute("UPDATE lab_order_history SET item_id = order_id")

    # Explicit ids were inserted: move the serial sequences past them.
    for table in ("lab_order_items", "samples", "lab_reports"):
        op.execute(
            f"""
            SELECT setval(
                pg_get_serial_sequence('{table}', 'id'),
                COALESCE((SELECT max(id) FROM {table}), 0) + 1,
                false
            )
            """
        )

    op.alter_column("lab_orders", "order_code", nullable=False)
    op.alter_column("lab_results", "order_item_id", nullable=False)

    op.drop_index(op.f('ix_lab_orders_status_created'), table_name='lab_orders')
    op.drop_index(op.f('ix_lab_orders_test_id'), table_name='lab_orders')
    op.drop_index(op.f('ix_lab_orders_visit_status'), table_name='lab_orders')
    op.create_index('ix_lab_orders_visit_created', 'lab_orders', ['visit_pk', 'created_at'], unique=False)
    op.create_unique_constraint(op.f('uq_lab_orders_order_code'), 'lab_orders', ['order_code'])
    op.drop_constraint(op.f('fk_lab_orders_test_id_lab_tests'), 'lab_orders', type_='foreignkey')
    op.drop_constraint(op.f('fk_lab_orders_cancelled_by_user_id_users'), 'lab_orders', type_='foreignkey')
    op.drop_constraint(op.f('fk_lab_orders_specimen_collected_by_user_id_users'), 'lab_orders', type_='foreignkey')
    op.drop_column('lab_orders', 'started_at')
    op.drop_column('lab_orders', 'specimen_collected_at')
    op.drop_column('lab_orders', 'cancelled_at')
    op.drop_column('lab_orders', 'specimen_collected_by_user_id')
    op.drop_column('lab_orders', 'test_id')
    op.drop_column('lab_orders', 'cancellation_reason')
    op.drop_column('lab_orders', 'status')
    op.drop_column('lab_orders', 'cancelled_by_user_id')
    op.drop_index(op.f('ix_lab_results_order_id'), table_name='lab_results')
    op.drop_constraint(op.f('uq_lab_results_order_analyte'), 'lab_results', type_='unique')
    op.create_index(op.f('ix_lab_results_order_item_id'), 'lab_results', ['order_item_id'], unique=False)
    op.create_unique_constraint('uq_lab_results_item_analyte', 'lab_results', ['order_item_id', 'analyte_code'])
    op.drop_constraint(op.f('fk_lab_results_order_id_lab_orders'), 'lab_results', type_='foreignkey')
    op.create_foreign_key(op.f('fk_lab_results_order_item_id_lab_order_items'), 'lab_results', 'lab_order_items', ['order_item_id'], ['id'], ondelete='RESTRICT')
    op.drop_column('lab_results', 'order_id')
    op.create_check_constraint(
        op.f('ck_lab_tests_non_negative_fee'), 'lab_tests', 'fee >= 0'
    )
    op.create_check_constraint(
        op.f('ck_lab_tests_positive_tat'),
        'lab_tests',
        'estimated_tat_minutes IS NULL OR estimated_tat_minutes > 0',
    )


def downgrade() -> None:
    # The redesign allows several tests per order, shared samples and reports,
    # which cannot be mapped back onto the old one-test-per-order tables.
    raise NotImplementedError(
        "Irreversible migration: restore the database from a backup taken "
        "before upgrading to revision c346f4375572."
    )
