
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator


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
