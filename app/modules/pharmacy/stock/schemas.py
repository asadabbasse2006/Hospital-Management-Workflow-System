from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator, EmailStr, field_validator


class SupplierCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    contact_person: str | None = Field(default=None, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    email: EmailStr | None = None
    address: str | None = None


class SupplierUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    contact_person: str | None = Field(default=None, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    email: EmailStr | None = None
    address: str | None = None
    is_active: bool | None = None


class SupplierRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    contact_person: str | None
    phone: str | None
    email: str | None
    address: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime



class PurchaseOrderItemCreate(BaseModel):
    medicine_id: int = Field(gt=0)
    quantity_ordered: Decimal = Field(gt=0, max_digits=12, decimal_places=3)
    unit_cost: Decimal = Field(ge=0, max_digits=12, decimal_places=2)


class PurchaseOrderCreate(BaseModel):
    supplier_id: int = Field(gt=0)
    expected_delivery_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)
    items: list[PurchaseOrderItemCreate] = Field(min_length=1)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value):
        if value is not None:
            value = value.strip()
            return value or None
        return value

    @model_validator(mode="after")
    def validate_unique_medicines(self):
        medicine_ids = [item.medicine_id for item in self.items]

        if len(medicine_ids) != len(set(medicine_ids)):
            raise ValueError(
                "A medicine can only appear once in a purchase order."
            )

        return self


class PurchaseOrderItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    medicine_id: int
    quantity_ordered: Decimal
    quantity_received: Decimal
    unit_cost: Decimal


class PurchaseOrderRead(BaseModel):
    id: int
    order_number: str
    supplier_id: int
    created_by_user_id: int
    status: str
    expected_delivery_date: date | None
    notes: str | None
    created_at: datetime
    updated_at: datetime
    items: list[PurchaseOrderItemRead]



class StockReceiptCreate(BaseModel):
    batch_number: str = Field(min_length=1, max_length=100)
    expiry_date: date
    received_quantity: Decimal = Field(
        gt=0,
        max_digits=12,
        decimal_places=3,
    )
    purchase_cost: Decimal | None = Field(
        default=None,
        ge=0,
        max_digits=12,
        decimal_places=2,
    )
    notes: str | None = Field(
        default=None,
        max_length=1000,
    )

    @field_validator("batch_number")
    @classmethod
    def clean_batch_number(cls, value):
        value = value.strip()

        if not value:
            raise ValueError("Batch number cannot be empty.")

        return value

    @field_validator("expiry_date")
    @classmethod
    def validate_expiry_date(cls, value):
        if value <= date.today():
            raise ValueError(
                "Cannot receive an expired batch."
            )

        return value

    @field_validator("notes")
    @classmethod
    def clean_receipt_notes(cls, value):
        if value is not None:
            value = value.strip()
            return value or None

        return value


class StockBatchRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    medicine_id: int
    purchase_order_item_id: int | None
    batch_number: str
    expiry_date: date
    received_quantity: Decimal
    available_quantity: Decimal
    purchase_cost: Decimal
    received_by_user_id: int
    received_at: datetime
    created_at: datetime

class StockBalanceRead(BaseModel):
    medicine_id: int
    medicine_code: str
    generic_name: str
    brand_name: str | None
    strength: str | None
    unit_of_measure: str
    reorder_level: int
    usable_stock: Decimal
    expired_stock: Decimal
    near_expiry_stock: Decimal
    available_batch_count: int
    is_low_stock: bool
    

class StockAdjustmentCreate(BaseModel):
    @field_validator("quantity_change")
    @classmethod
    def validate_quantity_change(cls, value):
        if value == 0:
            raise ValueError("Adjustment quantity cannot be zero.")
        return value

    quantity_change: Decimal = Field(
    max_digits=12,
    decimal_places=3,
    json_schema_extra={"not": {"const": 0}},
)
    reference_number: str | None = Field(
        default=None,
        max_length=100,
    )
    notes: str = Field(
        min_length=3,
        max_length=1000,
    )

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Adjustment reason is required.")
        return value

    @field_validator("reference_number")
    @classmethod
    def clean_reference(cls, value):
        if value is not None:
            value = value.strip()
            return value or None
        return value
