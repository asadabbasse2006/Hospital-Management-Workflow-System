
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class BillingBase(BaseModel):
    model_config = ConfigDict(
        str_strip_whitespace=True,
        extra="forbid",
    )


class InvoiceItemCreate(BillingBase):
    """An additional item supplied when creating an invoice."""

    description: str = Field(min_length=1, max_length=255)
    quantity: Decimal = Field(
        gt=0,
        max_digits=10,
        decimal_places=2,
    )
    unit_price: Decimal = Field(
        ge=0,
        max_digits=12,
        decimal_places=2,
    )


class InvoiceCreate(BillingBase):
    """Create an invoice for an existing Visit."""

    visit_business_id: str = Field(min_length=1, max_length=30)

    # None means use the assigned doctor's current consultation fee.
    # Zero is a valid explicit adjustment.
    consultation_fee_override: Decimal | None = Field(
        default=None,
        ge=0,
        max_digits=12,
        decimal_places=2,
    )

    items: list[InvoiceItemCreate] = Field(
        default_factory=list,
        max_length=100,
    )

    discount_amount: Decimal = Field(
        default=Decimal("0.00"),
        ge=0,
        max_digits=12,
        decimal_places=2,
    )

    notes: str | None = Field(default=None, max_length=5000)


class PaymentCreate(BillingBase):
    """Record a payment against an invoice."""

    amount: Decimal = Field(
        gt=0,
        max_digits=12,
        decimal_places=2,
    )

    payment_method: Literal[
        "Cash",
        "Card",
        "Bank Transfer",
        "Online",
    ]

    reference_number: str | None = Field(
        default=None,
        max_length=100,
    )

    notes: str | None = Field(default=None, max_length=5000)


class InvoiceItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    description: str
    quantity: Decimal
    unit_price: Decimal
    line_total: Decimal


class PaymentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    amount: Decimal
    payment_method: str
    reference_number: str | None
    notes: str | None
    received_by_user_id: int
    created_at: datetime


class InvoiceRead(BaseModel):
    """Invoice response including calculated payment information."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    invoice_number: str
    visit_id: int
    patient_id: int
    created_by_user_id: int

    subtotal: Decimal
    discount_amount: Decimal
    total_amount: Decimal

    amount_paid: Decimal
    outstanding_balance: Decimal

    status: str
    notes: str | None

    items: list[InvoiceItemRead]
    created_at: datetime
    updated_at: datetime


class InvoiceDetailRead(InvoiceRead):
    """Detailed invoice response including its payment history."""

    payments: list[PaymentRead]
