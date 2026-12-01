from app.modules.patients.schemas import VisitRead
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

AppointmentStatus = Literal["Pending", "Booked", "Arrived", "Completed"]


class AppointmentCreate(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    patient_id: int | None = Field(default=None, gt=0)
    patient_business_id: str | None = Field(
        default=None,
        min_length=1,
        max_length=30,
    )
    doctor_id: int = Field(gt=0)
    appointment_datetime: datetime
    status: Literal["Pending", "Booked"] = "Pending"
    notes: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def validate_patient_identifier(self):
        has_patient_id = self.patient_id is not None
        has_business_id = self.patient_business_id is not None

        if has_patient_id == has_business_id:
            raise ValueError(
                "Provide exactly one of patient_id or patient_business_id."
            )

        return self


class AppointmentUpdate(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    doctor_id: int | None = Field(default=None, gt=0)
    appointment_datetime: datetime | None = None
    notes: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def validate_update_fields(self):
        meaningful_update = (
            self.doctor_id is not None
            or self.appointment_datetime is not None
            or "notes" in self.model_fields_set
        )

        if not meaningful_update:
            raise ValueError("At least one valid update field must be provided.")

        return self


class AppointmentStatusUpdate(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    status: AppointmentStatus


class AppointmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    patient_id: int
    patient_business_id: str
    patient_name: str
    patient_phone: str | None
    doctor_id: int
    doctor_name: str
    appointment_datetime: datetime
    status: str
    notes: str | None
    created_at: datetime

class AppointmentArrivalRead(BaseModel):
    appointment: AppointmentRead
    visit: VisitRead