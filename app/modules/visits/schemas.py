from datetime import date, datetime

from pydantic import BaseModel, ConfigDict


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