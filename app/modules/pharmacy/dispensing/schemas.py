
from datetime import datetime
from decimal import Decimal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
)


class DispensingItemCreate(BaseModel):
    prescription_item_id: int = Field(gt=0)

    quantity: Decimal = Field(
        gt=0,
        max_digits=12,
        decimal_places=3,
    )


class DispensingCreate(BaseModel):
    prescription_id: int = Field(gt=0)

    items: list[DispensingItemCreate] = Field(
        min_length=1,
    )

    notes: str | None = Field(
        default=None,
        max_length=2000,
    )

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None

        value = value.strip()
        return value or None

    @field_validator("items")
    @classmethod
    def validate_unique_items(
        cls,
        items: list[DispensingItemCreate],
    ) -> list[DispensingItemCreate]:
        item_ids = [
            item.prescription_item_id
            for item in items
        ]

        if len(item_ids) != len(set(item_ids)):
            raise ValueError(
                "A prescription item can only appear once "
                "in a dispensing request."
            )

        return items


class DispensingItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    dispensing_id: int
    prescription_item_id: int
    stock_batch_id: int
    quantity: Decimal
    unit_of_measure: str
    created_at: datetime


class DispensingRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    dispensing_number: str
    prescription_id: int
    dispensed_by_user_id: int
    notes: str | None
    dispensed_at: datetime
    created_at: datetime
    items: list[DispensingItemRead] = Field(
        default_factory=list,
    )
