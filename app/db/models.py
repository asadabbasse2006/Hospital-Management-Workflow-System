from datetime import datetime, date
from decimal import Decimal

from sqlalchemy import (
    UniqueConstraint,
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Role(Base):
    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)


class Department(Base):
    __tablename__ = "departments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    username: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)

    role_id: Mapped[int] = mapped_column(
        ForeignKey("roles.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    department_id: Mapped[int | None] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"), nullable=True
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    # Login hardening: temporary lockout after repeated failed attempts.
    failed_login_attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0")
    )
    locked_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class DoctorProfile(Base):
    __tablename__ = "doctor_profiles"

    __table_args__ = (
        CheckConstraint(
            "consultation_fee >= 0",
            name="consultation_fee_nonnegative",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        unique=True,
        nullable=False,
    )
    consultation_fee: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False
    )


class Patient(Base):
    __tablename__ = "patients"

    __table_args__ = (
        CheckConstraint(
            """
            COALESCE(NULLIF(trim(cnic), ''), '') <> ''
            OR COALESCE(NULLIF(trim(phone), ''), '') <> ''
            """,
            name="patient_has_cnic_or_phone",
        ),
        CheckConstraint(
            "cnic IS NULL OR trim(cnic) <> ''",
            name="cnic_not_blank",
        ),
        CheckConstraint(
            "phone IS NULL OR trim(phone) <> ''",
            name="phone_not_blank",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    # Assigned by the application using id_sequences.
    patient_id: Mapped[str] = mapped_column(
        String(20), unique=True, nullable=False
    )

    patient_name: Mapped[str] = mapped_column(String(150), nullable=False)
    cnic: Mapped[str | None] = mapped_column(
        String(30), unique=True, nullable=True
    )
    father_or_husband_name: Mapped[str | None] = mapped_column(
        String(150), nullable=True
    )
    location: Mapped[str | None] = mapped_column(String(150), nullable=True)
    phone: Mapped[str | None] = mapped_column(
        String(30), unique=True, nullable=True
    )
    date_of_birth: Mapped[datetime | None] = mapped_column(Date, nullable=True)
    gender: Mapped[str | None] = mapped_column(String(30), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class Appointment(Base):
    __tablename__ = "appointments"

    __table_args__ = (
        CheckConstraint(
            "status IN ('Pending', 'Booked', 'Arrived', 'Completed')",
            name="valid_appointment_status",
        ),
        Index(
            "ix_appointments_doctor_status_datetime",
            "doctor_id",
            "status",
            "appointment_datetime",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    patient_id: Mapped[int] = mapped_column(
        ForeignKey("patients.id", ondelete="RESTRICT"), nullable=False
    )
    doctor_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    appointment_datetime: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'Pending'")
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Visit(Base):
    __tablename__ = "visits"

    __table_args__ = (
        CheckConstraint(
            """
            status IN (
                'Visits', 'Lab Tests', 'With Doctor',
                'Pharmacy', 'Printing', 'Receptionist', 'Completed'
            )
            """,
            name="valid_visit_status",
        ),
        CheckConstraint(
            "priority IN ('Normal', 'Emergency')",
            name="valid_visit_priority",
        ),
        Index(
            "ix_visits_doctor_status_priority_created",
            "doctor_id",
            "status",
            "priority",
            "created_at",
        ),
        Index(
            "ix_visits_patient_created",
            "patient_id",
            "created_at",
        ),
        UniqueConstraint(
            "appointment_id",
            name="uq_visits_appointment_id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    # Assigned by the application using id_sequences.
    visit_id: Mapped[str] = mapped_column(
        String(30), unique=True, nullable=False
    )

    patient_id: Mapped[int] = mapped_column(
        ForeignKey("patients.id", ondelete="RESTRICT"), nullable=False
    )

    appointment_id: Mapped[int | None] = mapped_column(
        ForeignKey(
            "appointments.id",
            ondelete="RESTRICT",
            name="fk_visits_appointment_id_appointments",
        ),
        nullable=True,
    )

    doctor_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    parent_visit_id: Mapped[int | None] = mapped_column(
        ForeignKey("visits.id", ondelete="RESTRICT"), nullable=True
    )

    status: Mapped[str] = mapped_column(
        String(30), nullable=False, server_default=text("'Receptionist'")
    )
    priority: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'Normal'")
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
    closed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class IdSequence(Base):
    __tablename__ = "id_sequences"

    name: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[int] = mapped_column(
        BigInteger, nullable=False, server_default=text("0")
    )


class Consultation(Base):
    __tablename__ = "consultations"

    __table_args__ = (
        UniqueConstraint(
            "visit_id",
            name="uq_consultations_visit_id",
        ),
        CheckConstraint(
            "status IN ('Draft', 'Completed')",
            name="valid_consultation_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    visit_id: Mapped[int] = mapped_column(
        ForeignKey("visits.id", ondelete="RESTRICT"),
        nullable=False,
    )

    doctor_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    chief_complaint: Mapped[str | None] = mapped_column(Text, nullable=True)

    history_of_present_illness: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    examination_notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    diagnosis: Mapped[str | None] = mapped_column(Text, nullable=True)

    treatment_plan: Mapped[str | None] = mapped_column(Text, nullable=True)

    follow_up_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        server_default=text("'Draft'"),
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )


class UserSession(Base):
    __tablename__ = "user_sessions"

    __table_args__ = (
        Index(
            "ix_user_sessions_user_expires_at",
            "user_id",
            "expires_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )

    # Store only the SHA-256 digest of the session cookie token.
    token_hash: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        nullable=False,
    )

    # A random CSRF token is tied to this server-side session.
    csrf_token: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )

    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    # Inactivity tracking (idle timeout) and client context for auditing.
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    # "web" (cookie + CSRF) today; "mobile" is reserved for the Android app.
    client_type: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        server_default=text("'web'"),
    )
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(255), nullable=True)


class VisitStatusHistory(Base):
    __tablename__ = "visit_status_history"

    id = mapped_column(Integer, primary_key=True, index=True)

    visit_pk = mapped_column(
        ForeignKey("visits.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    changed_by_user_id = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    from_status = mapped_column(String(30), nullable=False)
    to_status = mapped_column(String(30), nullable=False)
    reason = mapped_column(String(500), nullable=True)

    changed_at = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class Invoice(Base):
    __tablename__ = "invoices"

    __table_args__ = (
        UniqueConstraint(
            "visit_id",
            name="uq_invoices_visit_id",
        ),
        CheckConstraint(
            "subtotal >= 0",
            name="invoice_subtotal_nonnegative",
        ),
        CheckConstraint(
            "discount_amount >= 0",
            name="invoice_discount_nonnegative",
        ),
        CheckConstraint(
            "total_amount >= 0",
            name="invoice_total_nonnegative",
        ),
        CheckConstraint(
            "status IN ('Unpaid', 'Partially Paid', 'Paid', 'Cancelled')",
            name="valid_invoice_status",
        ),
        Index(
            "ix_invoices_patient_created",
            "patient_id",
            "created_at",
        ),
        Index(
            "ix_invoices_status_created",
            "status",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    invoice_number: Mapped[str] = mapped_column(
        String(30),
        unique=True,
        nullable=False,
    )

    visit_id: Mapped[int] = mapped_column(
        ForeignKey("visits.id", ondelete="RESTRICT"),
        nullable=False,
    )

    patient_id: Mapped[int] = mapped_column(
        ForeignKey("patients.id", ondelete="RESTRICT"),
        nullable=False,
    )

    created_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    subtotal: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    discount_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
        server_default=text("0"),
    )

    total_amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        server_default=text("'Unpaid'"),
    )

    notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class InvoiceItem(Base):
    __tablename__ = "invoice_items"

    __table_args__ = (
        CheckConstraint(
            "quantity > 0",
            name="invoice_item_quantity_positive",
        ),
        CheckConstraint(
            "unit_price >= 0",
            name="invoice_item_unit_price_nonnegative",
        ),
        CheckConstraint(
            "line_total >= 0",
            name="invoice_item_line_total_nonnegative",
        ),
        Index(
            "ix_invoice_items_invoice_id",
            "invoice_id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id", ondelete="RESTRICT"),
        nullable=False,
    )

    description: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )

    quantity: Mapped[Decimal] = mapped_column(
        Numeric(10, 2),
        nullable=False,
    )

    unit_price: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    line_total: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )


class Payment(Base):
    __tablename__ = "payments"

    __table_args__ = (
        CheckConstraint(
            "amount > 0",
            name="payment_amount_positive",
        ),
        CheckConstraint(
            "payment_method IN ('Cash', 'Card', 'Bank Transfer', 'Online')",
            name="valid_payment_method",
        ),
        Index(
            "ix_payments_invoice_created",
            "invoice_id",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    invoice_id: Mapped[int] = mapped_column(
        ForeignKey("invoices.id", ondelete="RESTRICT"),
        nullable=False,
    )

    received_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    amount: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    payment_method: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )

    reference_number: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class MedicineCategory(Base):
    __tablename__ = "medicine_categories"

    __table_args__ = (
        Index(
            "uq_medicine_categories_lower_name",
            func.lower(func.trim(text("name"))),
            unique=True,
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    name: Mapped[str] = mapped_column(
        String(100),
        unique=True,
        nullable=False,
    )

    description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("true"),
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    medicines: Mapped[list["Medicine"]] = relationship(
        "Medicine",
        back_populates="category",
    )


class Medicine(Base):
    __tablename__ = "medicines"

    __table_args__ = (
        CheckConstraint(
            "selling_price >= 0",
            name="medicine_selling_price_nonnegative",
        ),
        CheckConstraint(
            "reorder_level >= 0",
            name="medicine_reorder_level_nonnegative",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    medicine_code: Mapped[str] = mapped_column(
        String(50),
        unique=True,
        nullable=False,
    )

    generic_name: Mapped[str] = mapped_column(
        String(200),
        nullable=False,
    )

    brand_name: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
    )

    category_id: Mapped[int] = mapped_column(
        ForeignKey("medicine_categories.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    strength: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    dosage_form: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
    )

    manufacturer: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
    )

    unit_of_measure: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
    )

    selling_price: Mapped[Decimal] = mapped_column(
        Numeric(10, 2),
        nullable=False,
        server_default=text("0"),
    )

    reorder_level: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("0"),
    )

    requires_prescription: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("true"),
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("true"),
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    category: Mapped["MedicineCategory | None"] = relationship(
        "MedicineCategory",
        back_populates="medicines",
    )

    @property
    def category_name(self) -> str | None:
        return self.category.name if self.category is not None else None


class Supplier(Base):
    __tablename__ = "suppliers"

    __table_args__ = (
        CheckConstraint(
            "name = trim(name) AND name <> ''",
            name="supplier_name_not_blank",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    name: Mapped[str] = mapped_column(
        String(200),
        unique=True,
        nullable=False,
    )

    contact_person: Mapped[str | None] = mapped_column(
        String(150),
        nullable=True,
    )

    phone: Mapped[str | None] = mapped_column(
        String(30),
        nullable=True,
    )

    email: Mapped[str | None] = mapped_column(
        String(150),
        nullable=True,
    )

    address: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("true"),
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    __table_args__ = (
        CheckConstraint(
            """
            status IN (
                'Draft', 'Ordered', 'Partially Received',
                'Received', 'Cancelled'
            )
            """,
            name="valid_purchase_order_status",
        ),
        Index(
            "ix_purchase_orders_supplier_created",
            "supplier_id",
            "created_at",
        ),
        Index(
            "ix_purchase_orders_status_created",
            "status",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    order_number: Mapped[str] = mapped_column(
        String(40),
        unique=True,
        nullable=False,
    )

    supplier_id: Mapped[int] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        nullable=False,
    )

    created_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        server_default=text("'Draft'"),
    )

    expected_delivery_date: Mapped[date | None] = mapped_column(
        Date,
        nullable=True,
    )

    notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

class PurchaseOrderItem(Base):
    __tablename__ = "purchase_order_items"

    __table_args__ = (
        CheckConstraint(
            "quantity_ordered > 0",
            name="purchase_order_quantity_positive",
        ),
        CheckConstraint(
            "quantity_received >= 0",
            name="purchase_order_received_nonnegative",
        ),
        UniqueConstraint(
            "purchase_order_id",
            "medicine_id",
            name="uq_purchase_order_items_order_medicine",
        ),
        CheckConstraint(
            "quantity_received <= quantity_ordered",
            name="purchase_order_received_not_exceed_ordered",
        ),
        CheckConstraint(
            "unit_cost >= 0",
            name="purchase_order_unit_cost_nonnegative",
        ),
        Index(
            "ix_purchase_order_items_order_id",
            "purchase_order_id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    purchase_order_id: Mapped[int] = mapped_column(
        ForeignKey("purchase_orders.id", ondelete="RESTRICT"),
        nullable=False,
    )

    medicine_id: Mapped[int] = mapped_column(
        ForeignKey("medicines.id", ondelete="RESTRICT"),
        nullable=False,
    )

    quantity_ordered: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
    )

    quantity_received: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
        server_default=text("0"),
    )

    unit_cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

class StockBatch(Base):
    __tablename__ = "stock_batches"

    __table_args__ = (
        UniqueConstraint(
            "medicine_id",
            "batch_number",
            name="uq_stock_batches_medicine_batch",
        ),
        CheckConstraint(
            "received_quantity > 0",
            name="stock_batch_received_positive",
        ),
        CheckConstraint(
            "available_quantity >= 0",
            name="stock_batch_available_nonnegative",
        ),
        CheckConstraint(
            "purchase_cost >= 0",
            name="stock_batch_purchase_cost_nonnegative",
        ),
        CheckConstraint(
            "batch_number = trim(batch_number) AND batch_number <> ''",
            name="stock_batch_number_not_blank",
        ),
        Index(
            "ix_stock_batches_medicine_expiry",
            "medicine_id",
            "expiry_date",
        ),
        Index(
            "ix_stock_batches_expiry",
            "expiry_date",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    medicine_id: Mapped[int] = mapped_column(
        ForeignKey("medicines.id", ondelete="RESTRICT"),
        nullable=False,
    )

    purchase_order_item_id: Mapped[int | None] = mapped_column(
        ForeignKey("purchase_order_items.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )

    batch_number: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )

    expiry_date: Mapped[date] = mapped_column(
        Date,
        nullable=False,
    )

    received_quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
    )

    available_quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
    )

    purchase_cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    received_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

class StockMovement(Base):
    __tablename__ = "stock_movements"

    __table_args__ = (
        CheckConstraint(
            """
            movement_type IN (
                'Receipt', 'Dispense', 'Adjustment',
                'Return', 'Wastage', 'Expired'
            )
            """,
            name="valid_stock_movement_type",
        ),
        CheckConstraint(
            "quantity_change <> 0",
            name="stock_movement_quantity_nonzero",
        ),
        Index(
            "ix_stock_movements_batch_created",
            "stock_batch_id",
            "created_at",
        ),
        Index(
            "ix_stock_movements_created",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    stock_batch_id: Mapped[int] = mapped_column(
        ForeignKey("stock_batches.id", ondelete="RESTRICT"),
        nullable=False,
    )

    movement_type: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )

    # Positive quantity = stock added.
    # Negative quantity = stock deducted.
    quantity_change: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
    )

    performed_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    reference_number: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class Prescription(Base):
    __tablename__ = "prescriptions"

    __table_args__ = (
        CheckConstraint(
            "status IN ('Draft', 'Issued', 'Partially Dispensed', "
            "'Completed', 'Cancelled')",
            name="valid_prescription_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    prescription_number: Mapped[str] = mapped_column(
        String(30), nullable=False, unique=True, index=True
    )

    # One prescription per consultation.
    consultation_id: Mapped[int] = mapped_column(
        ForeignKey("consultations.id", ondelete="RESTRICT"),
        nullable=False,
        unique=True,
    )

    issued_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )

    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        server_default=text("'Draft'"),
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    issued_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    cancelled_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )

    cancellation_reason: Mapped[str | None] = mapped_column(
        String(500), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    items: Mapped[list["PrescriptionItem"]] = relationship(
        back_populates="prescription",
        lazy="selectin",
    )


class PrescriptionItem(Base):
    __tablename__ = "prescription_items"

    __table_args__ = (
        CheckConstraint(
            "quantity > 0",
            name="positive_prescription_quantity",
        ),
        CheckConstraint(
            "dispensed_quantity >= 0",
            name="nonnegative_dispensed_quantity",
        ),
        CheckConstraint(
            "dispensed_quantity <= quantity",
            name="dispensed_not_exceed_prescribed",
        ),
        CheckConstraint(
            "duration_days IS NULL OR duration_days > 0",
            name="positive_prescription_duration",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)

    prescription_id: Mapped[int] = mapped_column(
        ForeignKey("prescriptions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    medicine_id: Mapped[int] = mapped_column(
        ForeignKey("medicines.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    # Snapshot of the medicine's unit at prescription time.
    unit_of_measure: Mapped[str] = mapped_column(
        String(30), nullable=False
    )

    dosage: Mapped[str] = mapped_column(
        String(100), nullable=False
    )

    route: Mapped[str | None] = mapped_column(
        String(50), nullable=True
    )

    frequency: Mapped[str] = mapped_column(
        String(100), nullable=False
    )

    duration_days: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )

    quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3), nullable=False
    )

    dispensed_quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
        server_default=text("0"),
    )

    instructions: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    prescription: Mapped["Prescription"] = relationship(
        back_populates="items",
    )


class Dispensing(Base):
    """A pharmacy dispensing transaction for an issued prescription."""

    __tablename__ = "dispensings"

    id: Mapped[int] = mapped_column(primary_key=True)

    dispensing_number: Mapped[str] = mapped_column(
        String(30),
        unique=True,
        nullable=False,
        index=True,
    )

    prescription_id: Mapped[int] = mapped_column(
        ForeignKey("prescriptions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    dispensed_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    dispensed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=func.now(),
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    items: Mapped[list["DispensingItem"]] = relationship(
        back_populates="dispensing",
        lazy="selectin",
    )


class DispensingItem(Base):
    """Records the quantity taken from a specific stock batch."""

    __tablename__ = "dispensing_items"

    id: Mapped[int] = mapped_column(primary_key=True)

    dispensing_id: Mapped[int] = mapped_column(
        ForeignKey("dispensings.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    prescription_item_id: Mapped[int] = mapped_column(
        ForeignKey("prescription_items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    stock_batch_id: Mapped[int] = mapped_column(
        ForeignKey("stock_batches.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
    )

    unit_of_measure: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    dispensing: Mapped["Dispensing"] = relationship(
        back_populates="items",
    )

    __table_args__ = (
        CheckConstraint(
            "quantity > 0",
            name="dispensing_item_quantity_positive",
        ),
        UniqueConstraint(
            "dispensing_id",
            "prescription_item_id",
            "stock_batch_id",
            name="uq_dispensing_item_batch",
        ),
    )


class UserSecuritySettings(Base):
    """Per-user verified email and two-factor authentication settings."""

    __tablename__ = "user_security_settings"

    __table_args__ = (
        CheckConstraint(
            "two_factor_method IN ('email', 'totp')",
            name="valid_two_factor_method",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    email: Mapped[str | None] = mapped_column(
        String(255),
        unique=True,
        nullable=True,
    )
    email_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    pending_email: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
    )
    is_2fa_enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("false"),
    )
    two_factor_method: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        server_default=text("'email'"),
    )
    two_factor_enabled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class AuthOtpChallenge(Base):
    """Short-lived hashed OTP challenges for 2FA login and email verification."""

    __tablename__ = "auth_otp_challenges"

    __table_args__ = (
        CheckConstraint(
            "purpose IN ('login_2fa', 'verify_email', 'password_reset')",
            name="valid_auth_otp_purpose",
        ),
        CheckConstraint(
            "attempt_count >= 0",
            name="auth_otp_attempt_count_nonnegative",
        ),
        CheckConstraint(
            "max_attempts >= 1",
            name="auth_otp_max_attempts_positive",
        ),
        CheckConstraint(
            "resend_count >= 0",
            name="auth_otp_resend_count_nonnegative",
        ),
        Index(
            "ix_auth_otp_challenges_user_purpose_expires",
            "user_id",
            "purpose",
            "expires_at",
        ),
        Index(
            "ix_auth_otp_challenges_expires_at",
            "expires_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    challenge_id: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        nullable=False,
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    purpose: Mapped[str] = mapped_column(String(30), nullable=False)
    target_email: Mapped[str] = mapped_column(String(255), nullable=False)
    otp_salt: Mapped[str] = mapped_column(String(64), nullable=False)
    otp_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    attempt_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("0"),
    )
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False)
    resend_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        server_default=text("0"),
    )
    last_sent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    consumed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    invalidated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


