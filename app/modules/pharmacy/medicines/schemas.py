from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator


# -------------------------
# Medicine Category Schemas
# -------------------------


class MedicineCategoryCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Category name must be at least 2 non-whitespace characters.")
        return cleaned

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class MedicineCategoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def validate_optional_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Category name must be at least 2 non-whitespace characters.")
        return cleaned

    @field_validator("description")
    @classmethod
    def validate_optional_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class MedicineCategoryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime | None = None


# -------------------------
# Medicine Schemas
# -------------------------


class MedicineCreate(BaseModel):
    medicine_code: str = Field(min_length=2, max_length=50)
    generic_name: str = Field(min_length=2, max_length=200)
    brand_name: str | None = Field(default=None, max_length=200)

    category_id: int = Field(gt=0)

    strength: str | None = Field(default=None, max_length=100)
    dosage_form: str = Field(min_length=2, max_length=50)
    manufacturer: str | None = Field(default=None, max_length=200)

    unit_of_measure: str = Field(min_length=1, max_length=50)

    selling_price: Decimal = Field(
        default=Decimal("0.00"),
        ge=Decimal("0.00"),
        max_digits=10,
        decimal_places=2,
    )

    reorder_level: int = Field(default=0, ge=0)

    requires_prescription: bool = True


class MedicineUpdate(BaseModel):
    medicine_code: str | None = Field(
        default=None, min_length=2, max_length=50
    )
    generic_name: str | None = Field(
        default=None, min_length=2, max_length=200
    )
    brand_name: str | None = Field(default=None, max_length=200)

    category_id: int | None = Field(default=None, gt=0)

    strength: str | None = Field(default=None, max_length=100)
    dosage_form: str | None = Field(
        default=None, min_length=2, max_length=50
    )
    manufacturer: str | None = Field(default=None, max_length=200)

    unit_of_measure: str | None = Field(
        default=None, min_length=1, max_length=50
    )

    selling_price: Decimal | None = Field(
        default=None,
        ge=Decimal("0.00"),
        max_digits=10,
        decimal_places=2,
    )

    reorder_level: int | None = Field(default=None, ge=0)

    requires_prescription: bool | None = None
    is_active: bool | None = None


class MedicineRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    medicine_code: str
    generic_name: str
    brand_name: str | None
    category_id: int
    category_name: str | None = None
    strength: str | None
    dosage_form: str
    manufacturer: str | None
    unit_of_measure: str
    selling_price: Decimal
    reorder_level: int
    requires_prescription: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime
