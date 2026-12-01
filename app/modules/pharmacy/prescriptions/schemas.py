
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator


# ---------------------------------------------------------------------
# Prescription item schemas
# ---------------------------------------------------------------------

class PrescriptionItemCreate(BaseModel):
    medicine_id: int = Field(gt=0)

    dosage: str = Field(min_length=1, max_length=100)
    route: str | None = Field(default=None, max_length=50)
    frequency: str = Field(min_length=1, max_length=100)

    duration_days: int | None = Field(default=None, gt=0)

    quantity: Decimal = Field(
        gt=0,
        max_digits=12,
        decimal_places=3,
    )

    instructions: str | None = None

    @field_validator("dosage", "frequency")
    @classmethod
    def validate_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("route", "instructions")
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

    unit_of_measure: str
    dosage: str
    route: str | None
    frequency: str
    duration_days: int | None

    quantity: Decimal
    dispensed_quantity: Decimal

    instructions: str | None
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------
# Prescription schemas
# ---------------------------------------------------------------------

class PrescriptionCreate(BaseModel):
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
    notes: str | None = None

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None

        value = value.strip()
        return value or None


class PrescriptionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    prescription_number: str
    consultation_id: int
    issued_by_user_id: int | None

    status: str
    notes: str | None
    issued_at: datetime | None

    created_at: datetime
    updated_at: datetime

    items: list[PrescriptionItemRead] = Field(default_factory=list)
