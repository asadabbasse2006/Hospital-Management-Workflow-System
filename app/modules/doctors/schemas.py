from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class DoctorRead(BaseModel):
    """Public Doctor profile with linked staff information."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    full_name: str
    username: str
    department_id: int | None
    department: str | None
    consultation_fee: Decimal
    is_active: bool
    created_at: datetime


class DoctorFeeUpdate(BaseModel):
    """Update a Doctor's consultation fee."""

    model_config = ConfigDict(extra="forbid")

    consultation_fee: Decimal = Field(
        ge=0,
        max_digits=10,
        decimal_places=2,
    )