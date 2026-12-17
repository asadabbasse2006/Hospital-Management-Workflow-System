"""Request and response models for the laboratory module."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Money = Decimal


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


# ---------------------------------------------------------------- catalog


class LabTestRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    category: str | None = None
    specimen_type: str
    description: str | None = None
    department_id: int | None = None
    fee: Decimal
    estimated_tat_minutes: int | None = None
    is_active: bool


class LabTestCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=150)
    category: str | None = Field(default=None, max_length=80)
    specimen_type: str = Field(min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=2000)
    department_id: int = Field(gt=0)
    fee: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    estimated_tat_minutes: int | None = Field(default=None, gt=0, le=525600)

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        value = value.strip().upper()
        if not value:
            raise ValueError("Code cannot be blank.")
        return value

    @field_validator("name", "specimen_type")
    @classmethod
    def not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("category", "description")
    @classmethod
    def blank_to_none(cls, value: str | None) -> str | None:
        return _clean(value)


class LabTestUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=150)
    category: str | None = Field(default=None, max_length=80)
    specimen_type: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=2000)
    department_id: int | None = Field(default=None, gt=0)
    fee: Decimal | None = Field(
        default=None, ge=0, max_digits=12, decimal_places=2
    )
    estimated_tat_minutes: int | None = Field(default=None, gt=0, le=525600)
    is_active: bool | None = None

    @field_validator("name", "specimen_type")
    @classmethod
    def not_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value


# ----------------------------------------------------------------- orders


LabPriority = Literal["Routine", "Urgent", "STAT"]


class LabOrderItemInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    test_id: int = Field(gt=0)
    priority: LabPriority = "Routine"
    instructions: str | None = Field(default=None, max_length=2000)

    @field_validator("instructions")
    @classmethod
    def clean_instructions(cls, value: str | None) -> str | None:
        return _clean(value)


class LabOrderCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    visit_id: str = Field(min_length=1, max_length=40)
    test_ids: list[int] | None = Field(default=None, min_length=1, max_length=50)
    items: list[LabOrderItemInput] | None = Field(
        default=None, min_length=1, max_length=50
    )
    clinical_notes: str | None = Field(default=None, max_length=5000)

    @field_validator("visit_id")
    @classmethod
    def strip_visit(cls, value: str) -> str:
        return value.strip()

    @staticmethod
    def unique_positive_ids(value: list[int]) -> list[int]:
        if any(v <= 0 for v in value):
            raise ValueError("Test ids must be positive.")
        if len(set(value)) != len(value):
            raise ValueError("A test can only be listed once per request.")
        return value

    @field_validator("test_ids")
    @classmethod
    def validate_test_ids(cls, value: list[int] | None) -> list[int] | None:
        if value is None:
            return None
        return cls.unique_positive_ids(value)

    @field_validator("clinical_notes")
    @classmethod
    def blank_notes(cls, value: str | None) -> str | None:
        return _clean(value)

    @model_validator(mode="after")
    def validate_selection(self) -> "LabOrderCreate":
        if not self.items and not self.test_ids:
            raise ValueError("Select at least one laboratory test.")
        if self.items and self.test_ids:
            raise ValueError("Provide either 'items' or 'test_ids', not both.")
        if self.items:
            cls_ids = [i.test_id for i in self.items]
            self.unique_positive_ids(cls_ids)
        return self

    def resolved_items(self) -> list[LabOrderItemInput]:
        if self.items:
            return self.items
        return [LabOrderItemInput(test_id=tid) for tid in (self.test_ids or [])]


class LabItemsAdd(BaseModel):
    model_config = ConfigDict(extra="forbid")

    test_ids: list[int] | None = Field(default=None, min_length=1, max_length=50)
    items: list[LabOrderItemInput] | None = Field(
        default=None, min_length=1, max_length=50
    )

    @field_validator("test_ids")
    @classmethod
    def validate_test_ids(cls, value: list[int] | None) -> list[int] | None:
        if value is None:
            return None
        return LabOrderCreate.unique_positive_ids(value)

    @model_validator(mode="after")
    def validate_selection(self) -> "LabItemsAdd":
        if not self.items and not self.test_ids:
            raise ValueError("Select at least one laboratory test.")
        if self.items and self.test_ids:
            raise ValueError("Provide either 'items' or 'test_ids', not both.")
        if self.items:
            LabOrderCreate.unique_positive_ids([i.test_id for i in self.items])
        return self

    def resolved_items(self) -> list[LabOrderItemInput]:
        if self.items:
            return self.items
        return [LabOrderItemInput(test_id=tid) for tid in (self.test_ids or [])]


class LabItemCancel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=3, max_length=500)
    patient_confirmed: bool

    @field_validator("reason")
    @classmethod
    def strip_reason(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise ValueError("Please give a reason.")
        return value

    @field_validator("patient_confirmed")
    @classmethod
    def must_confirm(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError(
                "The patient must confirm the cancellation (SRS FR-5.3)."
            )
        return value


class LabResultRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    analyte_code: str
    analyte_name: str
    result_value: str
    unit: str | None = None
    reference_range: str | None = None
    abnormal_flag: bool | None = None
    notes: str | None = None
    entered_at: datetime


class LabItemRead(BaseModel):
    item_id: int
    test_id: int
    test_code: str
    test_name: str
    specimen_type: str
    department_id: int | None = None
    status: str
    priority: str = "Routine"
    instructions: str | None = None
    fee: Decimal
    estimated_tat_minutes: int | None = None
    sample_code: str | None = None
    ordered_at: datetime
    specimen_collected_at: datetime | None = None
    result_entered_at: datetime | None = None
    finalized_at: datetime | None = None
    actual_tat_minutes: int | None = None
    cancellation_reason: str | None = None
    # Present only when the caller is allowed to see clinical values.
    results: list[LabResultRead] | None = None


class LabOrderRead(BaseModel):
    order_id: int
    order_code: str
    visit_id: str
    visit_priority: str = "Normal"
    patient_id: str
    patient_name: str
    ordered_by_user_id: int | None = None
    ordered_by_name: str | None = None
    clinical_notes: str | None = None
    created_at: datetime
    report_id: int | None = None
    report_code: str | None = None
    items: list[LabItemRead]


class LabQueueItem(BaseModel):
    item_id: int
    order_id: int
    order_code: str
    visit_id: str
    visit_priority: str = "Normal"
    patient_id: str
    patient_name: str
    ordered_by_user_id: int | None = None
    ordered_by_name: str | None = None
    test_id: int
    test_code: str
    test_name: str
    specimen_type: str
    department_id: int | None = None
    status: str
    priority: str = "Routine"
    instructions: str | None = None
    estimated_tat_minutes: int | None = None
    sample_code: str | None = None
    ordered_at: datetime
    specimen_collected_at: datetime | None = None
    result_entered_at: datetime | None = None


class VerificationQueueOrder(BaseModel):
    order_id: int
    order_code: str
    visit_id: str
    patient_id: str
    patient_name: str
    created_at: datetime
    items_total: int
    items_pending_verification: int
    items_outstanding: int
    ready_to_finalize: bool


# ---------------------------------------------------------------- samples


class SampleCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_ids: list[int] = Field(min_length=1, max_length=50)
    specimen_type: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("item_ids")
    @classmethod
    def unique_positive_ids(cls, value: list[int]) -> list[int]:
        return LabOrderCreate.unique_positive_ids(value)

    @field_validator("specimen_type", "notes")
    @classmethod
    def blank_to_none(cls, value: str | None) -> str | None:
        return _clean(value)


class SampleRead(BaseModel):
    sample_id: int
    sample_code: str
    visit_id: str
    patient_id: str
    patient_name: str
    specimen_type: str
    collected_at: datetime
    item_ids: list[int]


# ---------------------------------------------------------------- results


class LabResultItemCreate(BaseModel):
    """One analyte value entered by laboratory staff."""

    model_config = ConfigDict(extra="forbid")

    analyte_code: str = Field(min_length=1, max_length=80)
    analyte_name: str = Field(min_length=1, max_length=150)
    result_value: str = Field(min_length=1, max_length=255)
    unit: str | None = Field(default=None, max_length=50)
    reference_range: str | None = Field(default=None, max_length=150)
    abnormal_flag: bool | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("analyte_code", "analyte_name", "result_value")
    @classmethod
    def not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("unit", "reference_range", "notes")
    @classmethod
    def blank_to_none(cls, value: str | None) -> str | None:
        return _clean(value)


class LabResultsSubmit(BaseModel):
    """The complete result set for one ordered test (FR-7.1)."""

    model_config = ConfigDict(extra="forbid")

    results: list[LabResultItemCreate] = Field(min_length=1, max_length=100)

    @field_validator("results")
    @classmethod
    def unique_analytes(
        cls, value: list[LabResultItemCreate]
    ) -> list[LabResultItemCreate]:
        codes = [r.analyte_code.casefold() for r in value]
        if len(codes) != len(set(codes)):
            raise ValueError("Duplicate analyte codes in the submission.")
        return value


class LabReverificationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=3, max_length=500)

    @field_validator("reason")
    @classmethod
    def strip_reason(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise ValueError("Please give a reason.")
        return value


# ---------------------------------------------------------------- reports


class ReportCommentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    comment: str = Field(min_length=1, max_length=2000)

    @field_validator("comment")
    @classmethod
    def strip_comment(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Comment cannot be blank.")
        return value


class ReportCommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    author_user_id: int
    author_role: str
    comment: str
    created_at: datetime


class CorrectionRead(BaseModel):
    correction_id: int
    report_id: int
    report_code: str
    order_code: str
    status: str
    reason: str
    requested_by_user_id: int
    requested_at: datetime
    handled_by_user_id: int | None = None
    handled_at: datetime | None = None
    resolution_note: str | None = None


class ReportSummary(BaseModel):
    report_id: int
    report_code: str
    order_id: int
    order_code: str
    status: str
    finalized_at: datetime
    last_corrected_at: datetime | None = None
    test_count: int


class ReportRead(BaseModel):
    report_id: int
    report_code: str
    order_id: int
    order_code: str
    visit_id: str
    patient_id: str
    patient_name: str
    status: str
    finalized_at: datetime
    finalized_by_user_id: int
    last_corrected_at: datetime | None = None
    items: list[LabItemRead]
    comments: list[ReportCommentRead]
    open_correction: CorrectionRead | None = None


class CorrectionRequestCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=3, max_length=1000)

    @field_validator("reason")
    @classmethod
    def strip_reason(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise ValueError("Please describe what needs correcting.")
        return value


class ResultCorrection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    result_id: int = Field(gt=0)
    result_value: str = Field(min_length=1, max_length=255)
    unit: str | None = Field(default=None, max_length=50)
    reference_range: str | None = Field(default=None, max_length=150)
    abnormal_flag: bool | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("result_value")
    @classmethod
    def not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("unit", "reference_range", "notes")
    @classmethod
    def blank_to_none(cls, value: str | None) -> str | None:
        return _clean(value)


class CorrectionComplete(BaseModel):
    model_config = ConfigDict(extra="forbid")

    corrections: list[ResultCorrection] = Field(min_length=1, max_length=100)
    resolution_note: str | None = Field(default=None, max_length=1000)

    @field_validator("corrections")
    @classmethod
    def unique_results(
        cls, value: list[ResultCorrection]
    ) -> list[ResultCorrection]:
        ids = [c.result_id for c in value]
        if len(ids) != len(set(ids)):
            raise ValueError("A result can only be corrected once per request.")
        return value

    @field_validator("resolution_note")
    @classmethod
    def blank_to_none(cls, value: str | None) -> str | None:
        return _clean(value)


class CorrectionReject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resolution_note: str = Field(min_length=3, max_length=1000)

    @field_validator("resolution_note")
    @classmethod
    def strip_note(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise ValueError("Please give a reason for rejecting.")
        return value


class ResultRevisionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    result_id: int
    correction_id: int
    previous_value: str
    new_value: str
    previous_abnormal_flag: bool | None = None
    new_abnormal_flag: bool | None = None
    changed_by_user_id: int
    changed_at: datetime
