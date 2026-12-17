from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class FormularyMedicineRead(BaseModel):
    """Clinical medication catalog view safe for Doctors and Pharmacy staff."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    medicine_code: str
    generic_name: str
    brand_name: str | None = None
    strength: str | None = None
    dosage_form: str
    unit_of_measure: str


# ---------------------------------------------------------------------
# Prescription item schemas
# ---------------------------------------------------------------------


class PrescriptionItemCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    medicine_id: int = Field(gt=0)

    dosage: str = Field(min_length=1, max_length=100)
    dosage_unit: str | None = Field(default=None, max_length=30)
    route: str | None = Field(default=None, max_length=50)
    frequency: str = Field(min_length=1, max_length=100)

    duration_days: int | None = Field(default=None, gt=0)

    quantity: Decimal = Field(
        gt=0,
        max_digits=12,
        decimal_places=3,
    )

    instructions: str | None = Field(default=None, max_length=2000)

    @field_validator("dosage", "frequency")
    @classmethod
    def validate_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("dosage_unit", "route", "instructions")
    @classmethod
    def clean_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None

        value = value.strip()
        return value or None


class PrescriptionItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    prescription_id: int
    medicine_id: int
    medicine_code: str | None = None
    medicine_name: str | None = None
    generic_name: str | None = None
    brand_name: str | None = None
    strength: str | None = None
    dosage_form: str | None = None

    unit_of_measure: str
    dosage: str
    route: str | None
    frequency: str
    duration_days: int | None

    quantity: Decimal
    dispensed_quantity: Decimal
    remaining_quantity: Decimal | None = None
    available_quantity: Decimal | None = None

    instructions: str | None
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------
# Prescription schemas
# ---------------------------------------------------------------------


class PrescriptionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    consultation_id: int = Field(gt=0)
    notes: str | None = None

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None

        value = value.strip()
        return value or None


class PrescriptionNotesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    notes: str | None = None

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None

        value = value.strip()
        return value or None


class PrescriptionCancelRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=3, max_length=500)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Provide a cancellation reason (at least 3 characters).")
        return cleaned


class PrescriptionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    prescription_number: str
    consultation_id: int
    issued_by_user_id: int | None

    status: str
    fulfillment_status: str | None = None
    visit_id: str | None = None
    visit_status: str | None = None
    visit_priority: str | None = None
    patient_business_id: str | None = None
    patient_name: str | None = None
    doctor_id: int | None = None
    doctor_name: str | None = None

    notes: str | None
    issued_at: datetime | None
    cancelled_at: datetime | None = None
    cancellation_reason: str | None = None

    created_at: datetime
    updated_at: datetime

    items: list[PrescriptionItemRead] = Field(default_factory=list)
