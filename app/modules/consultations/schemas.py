from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.laboratory.schemas import LabOrderItemInput, LabOrderRead
from app.modules.pharmacy.prescriptions.schemas import (
    PrescriptionItemCreate,
    PrescriptionRead,
)


class ConsultationFields(BaseModel):
    """Clinical information shared by create and update requests."""

    model_config = ConfigDict(
        str_strip_whitespace=True,
        extra="forbid",
    )

    chief_complaint: str | None = Field(default=None, max_length=10000)
    history_of_present_illness: str | None = Field(
        default=None, max_length=10000
    )
    examination_notes: str | None = Field(
        default=None, max_length=10000
    )
    diagnosis: str | None = Field(default=None, max_length=10000)
    treatment_plan: str | None = Field(default=None, max_length=10000)
    follow_up_notes: str | None = Field(
        default=None, max_length=10000
    )


class ConsultationCreate(ConsultationFields):
    """Create a draft Consultation for a Visit."""

    pass


class ConsultationUpdate(ConsultationFields):
    """Update one or more fields in an existing draft."""

    @model_validator(mode="after")
    def require_at_least_one_field(self):
        if not self.model_fields_set:
            raise ValueError(
                "Provide at least one clinical field to update."
            )
        return self


class ConsultationOrdersDraftRequest(ConsultationFields):
    """Save clinical draft fields together with draft medication items."""

    prescription_notes: str | None = Field(default=None, max_length=5000)
    medications: list[PrescriptionItemCreate] = Field(
        default_factory=list,
        max_length=50,
    )


class ConsultationFinalizeRequest(ConsultationFields):
    """Finalize clinical notes and submit optional medication and/or lab orders atomically."""

    prescription_notes: str | None = Field(default=None, max_length=5000)
    medications: list[PrescriptionItemCreate] = Field(
        default_factory=list,
        max_length=50,
    )
    lab_clinical_notes: str | None = Field(default=None, max_length=5000)
    lab_tests: list[LabOrderItemInput] = Field(
        default_factory=list,
        max_length=50,
    )
    next_stage_when_no_orders: Literal["Printing", "Completed"] = "Printing"

    @field_validator("lab_tests")
    @classmethod
    def unique_lab_tests(
        cls, value: list[LabOrderItemInput]
    ) -> list[LabOrderItemInput]:
        test_ids = [item.test_id for item in value]
        if len(test_ids) != len(set(test_ids)):
            raise ValueError("A laboratory test can only be listed once per order.")
        return value


class ConsultationRead(BaseModel):
    """Consultation response returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    visit_id: int
    doctor_id: int

    chief_complaint: str | None
    history_of_present_illness: str | None
    examination_notes: str | None
    diagnosis: str | None
    treatment_plan: str | None
    follow_up_notes: str | None

    status: str
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None


class ConsultationOrdersDraftResponse(BaseModel):
    consultation: ConsultationRead
    prescription: PrescriptionRead | None = None


class ConsultationFinalizeResponse(BaseModel):
    consultation: ConsultationRead
    visit_status: str
    prescription: PrescriptionRead | None = None
    lab_order: LabOrderRead | None = None
