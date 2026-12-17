from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class VisitPatientRead(BaseModel):
    patient_id: str
    patient_name: str
    cnic: str | None
    phone: str | None
    gender: str | None
    date_of_birth: date | None = None
    address: str | None

    model_config = ConfigDict(from_attributes=True)


class VisitRead(BaseModel):
    id: int
    visit_id: str
    patient_id: int
    patient_business_id: str
    patient_name: str
    doctor_id: int
    doctor_name: str
    status: str
    priority: str
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None

    model_config = ConfigDict(from_attributes=True)


class VisitHistoryRead(BaseModel):
    id: int
    from_status: str
    to_status: str
    reason: str | None
    changed_by_user_id: int
    changed_by_name: str
    changed_at: datetime

    model_config = ConfigDict(from_attributes=True)


class VisitSlipDoctorNotes(BaseModel):
    chief_complaint: str | None = None
    diagnosis: str | None = None
    treatment_plan: str | None = None
    follow_up_notes: str | None = None
    prescription_notes: str | None = None
    consultation_status: str | None = None
    completed_at: datetime | None = None


class VisitSlipMedicationItem(BaseModel):
    item_id: int
    prescription_id: int
    prescription_number: str
    medication_name: str
    strength: str | None = None
    dosage: str
    unit_of_measure: str
    route: str | None = None
    frequency: str
    duration_days: int | None = None
    quantity: Decimal
    dispensed_quantity: Decimal
    instructions: str | None = None
    status: str
    fulfillment_status: str
    prescribing_doctor: str | None = None
    issued_at: datetime | None = None


class VisitSlipLabItem(BaseModel):
    item_id: int
    order_id: int
    order_code: str
    test_code: str
    test_name: str
    priority: str
    instructions: str | None = None
    ordered_at: datetime
    status: str
    ordering_doctor: str | None = None


class VisitSlipRead(BaseModel):
    visit: VisitRead
    history: list[VisitHistoryRead] = Field(default_factory=list)
    doctor_notes: VisitSlipDoctorNotes | None = None
    prescriptions: list[VisitSlipMedicationItem] = Field(default_factory=list)
    lab_investigations: list[VisitSlipLabItem] = Field(default_factory=list)
    has_outstanding_work: bool = False
    outstanding_summary: str | None = None
