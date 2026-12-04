
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class DoctorQueueItem(BaseModel):
    """A patient waiting in the authenticated Doctor's queue."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    visit_id: str
    patient_business_id: str
    patient_name: str
    doctor_id: int
    status: str
    priority: str
    created_at: datetime
    waiting_minutes: int


class DoctorQueueSummary(BaseModel):
    """Summary of patients waiting for a Doctor."""

    total_waiting: int
    emergency_waiting: int
    normal_waiting: int


class DoctorActiveVisitItem(BaseModel):
    """An active visit assigned to the authenticated Doctor."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    visit_id: str
    patient_business_id: str
    patient_name: str
    doctor_id: int
    status: str
    priority: str
    created_at: datetime