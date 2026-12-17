"""Laboratory domain model.

Structure (SRS BR-16, BR-19, BR-21, BR-22, BR-24):

    LabTest (catalog: fee, estimated TAT, department)
    LabOrder (one per doctor submission) --< LabOrderItem (one per test)
    Sample (one physical specimen) >--< LabOrderItem  via SampleTest
    LabOrderItem --< LabResult (analytes)
    LabOrder --1 LabReport (created only when the Pathologist finalizes)
    LabReport --< LabReportComment, LabCorrectionRequest
    LabResult --< LabResultRevision (previous values after a correction)

Fee, estimated TAT and department are copied onto each item when ordered, so
later catalog changes never rewrite history.
"""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

ITEM_STATUSES = (
    "Ordered",
    "Specimen Collected",
    "Pending Verification",
    "Reverification Requested",
    "Finalized",
    "Cancelled",
)

ITEM_PRIORITIES = (
    "Routine",
    "Urgent",
    "STAT",
)


class LabTest(Base):
    __tablename__ = "lab_tests"
    __table_args__ = (
        CheckConstraint("fee >= 0", name="non_negative_fee"),
        CheckConstraint(
            "estimated_tat_minutes IS NULL OR estimated_tat_minutes > 0",
            name="positive_tat",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(
        String(40), nullable=False, unique=True, index=True
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False, index=True)
    category: Mapped[str | None] = mapped_column(String(80), nullable=True)
    specimen_type: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Laboratory department that performs the test (scopes Lab Assistant queues).
    department_id: Mapped[int | None] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    fee: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, server_default=text("0")
    )
    estimated_tat_minutes: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class LabOrder(Base):
    """Header for one doctor submission; the tests live in LabOrderItem."""

    __tablename__ = "lab_orders"
    __table_args__ = (Index("ix_lab_orders_visit_created", "visit_pk", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_code: Mapped[str] = mapped_column(
        String(30), nullable=False, unique=True
    )
    visit_pk: Mapped[int] = mapped_column(
        ForeignKey("visits.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    ordered_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    clinical_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class LabOrderItem(Base):
    """One ordered test. Produces exactly one result set (BR-24)."""

    __tablename__ = "lab_order_items"
    __table_args__ = (
        CheckConstraint(
            "status IN ('Ordered', 'Specimen Collected', "
            "'Pending Verification', 'Reverification Requested', "
            "'Finalized', 'Cancelled')",
            name="valid_lab_item_status",
        ),
        CheckConstraint(
            "priority IN ('Routine', 'Urgent', 'STAT')",
            name="valid_lab_item_priority",
        ),
        CheckConstraint("fee >= 0", name="non_negative_fee"),
        # A test may appear once per order unless the earlier line was cancelled.
        Index(
            "uq_lab_order_items_active_test",
            "order_id",
            "test_id",
            unique=True,
            postgresql_where=text("status <> 'Cancelled'"),
        ),
        Index("ix_lab_order_items_dept_status", "department_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(
        ForeignKey("lab_orders.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    test_id: Mapped[int] = mapped_column(
        ForeignKey("lab_tests.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    department_id: Mapped[int | None] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"), nullable=True
    )
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, server_default=text("'Ordered'")
    )
    priority: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'Routine'")
    )
    instructions: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )

    # Snapshots taken when ordered (BR-22).
    fee: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, server_default=text("0")
    )
    estimated_tat_minutes: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )

    # Stage timestamps for actual turnaround time (FR-7.2).
    ordered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    specimen_collected_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    result_entered_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    finalized_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    cancelled_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    cancellation_reason: Mapped[str | None] = mapped_column(
        String(500), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class Sample(Base):
    """One physical specimen, possibly serving several ordered tests (BR-19)."""

    __tablename__ = "samples"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sample_code: Mapped[str] = mapped_column(
        String(30), nullable=False, unique=True
    )
    visit_pk: Mapped[int] = mapped_column(
        ForeignKey("visits.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    specimen_type: Mapped[str] = mapped_column(String(80), nullable=False)
    collected_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    collected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    notes: Mapped[str | None] = mapped_column(String(500), nullable=True)


class SampleTest(Base):
    """Sample-to-test association. An item has at most one sample."""

    __tablename__ = "sample_tests"

    sample_id: Mapped[int] = mapped_column(
        ForeignKey("samples.id", ondelete="RESTRICT"), primary_key=True
    )
    order_item_id: Mapped[int] = mapped_column(
        ForeignKey("lab_order_items.id", ondelete="RESTRICT"),
        primary_key=True,
        unique=True,
    )


class LabResult(Base):
    """One analyte value belonging to an ordered test."""

    __tablename__ = "lab_results"
    __table_args__ = (
        UniqueConstraint(
            "order_item_id",
            "analyte_code",
            name="uq_lab_results_item_analyte",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_item_id: Mapped[int] = mapped_column(
        ForeignKey("lab_order_items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    analyte_code: Mapped[str] = mapped_column(String(80), nullable=False)
    analyte_name: Mapped[str] = mapped_column(String(150), nullable=False)
    result_value: Mapped[str] = mapped_column(Text, nullable=False)
    unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    reference_range: Mapped[str | None] = mapped_column(
        String(150), nullable=True
    )
    abnormal_flag: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    entered_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    entered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class LabReport(Base):
    """Created only when the Pathologist finalizes a complete order."""

    __tablename__ = "lab_reports"
    __table_args__ = (
        CheckConstraint(
            "status IN ('Finalized', 'Correction Requested')",
            name="valid_lab_report_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    report_code: Mapped[str] = mapped_column(
        String(30), nullable=False, unique=True
    )
    order_id: Mapped[int] = mapped_column(
        ForeignKey("lab_orders.id", ondelete="RESTRICT"),
        nullable=False,
        unique=True,
    )
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, server_default=text("'Finalized'")
    )
    finalized_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    finalized_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    last_corrected_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    last_corrected_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class LabReportComment(Base):
    __tablename__ = "lab_report_comments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("lab_reports.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    author_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    author_role: Mapped[str] = mapped_column(String(50), nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class LabCorrectionRequest(Base):
    __tablename__ = "lab_correction_requests"
    __table_args__ = (
        CheckConstraint(
            "status IN ('Requested', 'Completed', 'Rejected')",
            name="valid_lab_correction_status",
        ),
        # At most one open request per report.
        Index(
            "uq_lab_correction_open_per_report",
            "report_id",
            unique=True,
            postgresql_where=text("status = 'Requested'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("lab_reports.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    requested_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    reason: Mapped[str] = mapped_column(String(1000), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'Requested'")
    )
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    handled_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    handled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    resolution_note: Mapped[str | None] = mapped_column(
        String(1000), nullable=True
    )


class LabResultRevision(Base):
    """Previous value of a result overwritten by a correction.

    Clinical content: exposed only to the Pathologist, never written to the
    general audit log (which Admins can read). Retention is controlled by the
    LAB_RETAIN_CORRECTION_HISTORY setting.
    """

    __tablename__ = "lab_result_revisions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    result_id: Mapped[int] = mapped_column(
        ForeignKey("lab_results.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    correction_id: Mapped[int] = mapped_column(
        ForeignKey("lab_correction_requests.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    previous_value: Mapped[str] = mapped_column(Text, nullable=False)
    new_value: Mapped[str] = mapped_column(Text, nullable=False)
    previous_abnormal_flag: Mapped[bool | None] = mapped_column(
        Boolean, nullable=True
    )
    new_abnormal_flag: Mapped[bool | None] = mapped_column(
        Boolean, nullable=True
    )
    changed_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class LabOrderHistory(Base):
    __tablename__ = "lab_order_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    order_id: Mapped[int] = mapped_column(
        ForeignKey("lab_orders.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    item_id: Mapped[int | None] = mapped_column(
        ForeignKey("lab_order_items.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    changed_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(30), nullable=True)
    to_status: Mapped[str | None] = mapped_column(String(30), nullable=True)
    reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
