from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.db.models import Appointment, Patient, User
from app.modules.patients.schemas import VisitRead
from app.modules.patients.service import _new_visit
from app.modules.appointments.schemas import AppointmentArrivalRead
from app.modules.audit import service as audit

from app.db.models import Appointment, Patient, User
from app.modules.appointments import repository
from app.modules.appointments.schemas import (
    AppointmentCreate,
    AppointmentRead,
    AppointmentStatusUpdate,
    AppointmentUpdate,
)

HOSPITAL_TIMEZONE = ZoneInfo("Asia/Karachi")


def _to_read(
    appointment: Appointment,
    patient: Patient,
    doctor: User,
) -> AppointmentRead:
    return AppointmentRead(
        id=appointment.id,
        patient_id=patient.id,
        patient_business_id=patient.patient_id,
        patient_name=patient.patient_name,
        patient_phone=patient.phone,
        doctor_id=doctor.id,
        doctor_name=doctor.full_name,
        appointment_datetime=appointment.appointment_datetime,
        status=appointment.status,
        notes=appointment.notes,
        created_at=appointment.created_at,
    )


def _normalize_datetime(dt: datetime) -> datetime:
    """Ensure the datetime is timezone-aware."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=HOSPITAL_TIMEZONE)
    return dt


def _validate_future_datetime(dt: datetime) -> datetime:
    normalized = _normalize_datetime(dt)
    now = datetime.now(timezone.utc)
    if normalized.astimezone(timezone.utc) <= now:
        raise HTTPException(
            status_code=422,
            detail="Appointment datetime must be in the future.",
        )
    return normalized


def _resolve_patient(
    db: Session,
    patient_id: int | None,
    patient_business_id: str | None,
) -> Patient:
    patient = None
    if patient_business_id:
        patient = repository.get_patient_by_business_id(db, patient_business_id)
    elif patient_id:
        patient = repository.get_patient_by_id(db, patient_id)

    if patient is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Patient not found.",
        )
    return patient


def _require_active_doctor(db: Session, doctor_id: int) -> User:
    doctor_row = repository.get_active_doctor(db, doctor_id)
    if doctor_row is None:
        raise HTTPException(
            status_code=422,
            detail="Select an active doctor with a configured doctor profile.",
        )
    return doctor_row[0]


def _check_doctor_conflict(
    db: Session,
    *,
    doctor_id: int,
    appointment_datetime: datetime,
    exclude_appointment_id: int | None = None,
) -> None:
    conflict = repository.find_conflicting_appointment(
        db,
        doctor_id=doctor_id,
        appointment_datetime=appointment_datetime,
        exclude_appointment_id=exclude_appointment_id,
    )
    if conflict is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Doctor already has an appointment scheduled at this time.",
        )


def create_appointment(
    db: Session,
    data: AppointmentCreate,
    *,
    actor_role: str,
    actor_id: int,
) -> AppointmentRead:
    if actor_role == "Doctor" and data.doctor_id != actor_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Doctors can only schedule appointments for themselves.",
        )

    if actor_role == "Doctor" and data.status == "Booked":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Doctors cannot create booked appointments directly.",
        )

    patient = _resolve_patient(db, data.patient_id, data.patient_business_id)
    doctor = _require_active_doctor(db, data.doctor_id)
    repository.lock_doctor(db, doctor.id)
    appointment_dt = _validate_future_datetime(data.appointment_datetime)
    _check_doctor_conflict(
        db,
        doctor_id=doctor.id,
        appointment_datetime=appointment_dt,
    )

    appointment = repository.create_appointment(
        db,
        patient_id=patient.id,
        doctor_id=doctor.id,
        appointment_datetime=appointment_dt,
        status=data.status,
        notes=data.notes,
    )

    try:
        db.flush()

        actor = db.get(User, actor_id)

        audit.record(
            db,
            action=audit.APPOINTMENT_CREATED,
            actor=actor,
            entity_type="appointment",
            entity_id=str(appointment.id),
            details={
                "appointment_id": appointment.id,
                "patient_id": patient.patient_id,
                "doctor_id": doctor.id,
                "status": appointment.status,
            },
        )

        result = _to_read(appointment, patient, doctor)
        db.commit()
        return result
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Appointment could not be created due to a conflict.",
        ) from None
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to create the appointment.",
        ) from None


def get_appointment(
    db: Session,
    appointment_id: int,
    *,
    actor_role: str,
    actor_id: int,
) -> AppointmentRead:
    row = repository.get_appointment(db, appointment_id)
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Appointment not found.",
        )

    appointment, patient, doctor = row

    if actor_role == "Doctor" and appointment.doctor_id != actor_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Appointment not found.",
        )

    return _to_read(appointment, patient, doctor)


def list_appointments(
    db: Session,
    *,
    doctor_id: int | None = None,
    patient_id: int | None = None,
    patient_business_id: str | None = None,
    status_filter: str | None = None,
    start_datetime: datetime | None = None,
    end_datetime: datetime | None = None,
    offset: int = 0,
    limit: int = 50,
    actor_role: str,
    actor_id: int,
) -> list[AppointmentRead]:
    effective_doctor_id = doctor_id
    if actor_role == "Doctor":
        if doctor_id is not None and doctor_id != actor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Doctors can only view their own appointments.",
            )
        effective_doctor_id = actor_id

    effective_patient_id = patient_id

    allowed_statuses = {"Pending", "Booked", "Completed"}

    if status_filter is not None and status_filter not in allowed_statuses:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid appointment status filter.",
        )

    if patient_business_id:
        patient = repository.get_patient_by_business_id(db, patient_business_id)
        if patient is None:
            return []
        effective_patient_id = patient.id

    if start_datetime:
        start_datetime = _normalize_datetime(start_datetime)
    if end_datetime:
        end_datetime = _normalize_datetime(end_datetime)

    if (
        start_datetime is not None
        and end_datetime is not None
        and start_datetime > end_datetime
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Start datetime must be before or equal to end datetime.",
        )

    rows = repository.list_appointments(
        db,
        doctor_id=effective_doctor_id,
        patient_id=effective_patient_id,
        status=status_filter,
        start_datetime=start_datetime,
        end_datetime=end_datetime,
        offset=offset,
        limit=limit,
    )

    return [_to_read(app, pat, doc) for app, pat, doc in rows]


def update_appointment(
    db: Session,
    appointment_id: int,
    data: AppointmentUpdate,
    *,
    actor_role: str,
    actor_id: int,
) -> AppointmentRead:
    row = repository.get_appointment_for_update(db, appointment_id)
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Appointment not found.",
        )

    appointment, patient, doctor = row

    if actor_role == "Doctor" and appointment.doctor_id != actor_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Appointment not found.",
        )

    if appointment.status == "Completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Completed appointments cannot be modified.",
        )

    new_doctor = doctor
    if data.doctor_id is not None and data.doctor_id != appointment.doctor_id:
        if actor_role == "Doctor":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Doctors cannot reassign appointments to other doctors.",
            )
        new_doctor = _require_active_doctor(db, data.doctor_id)
        appointment.doctor_id = new_doctor.id

    new_doctor_id = (
        data.doctor_id
        if data.doctor_id is not None
        else appointment.doctor_id
    )

    repository.lock_doctors(
        db,
        [appointment.doctor_id, new_doctor_id],
    )

    new_dt = appointment.appointment_datetime
    if data.appointment_datetime is not None:
        new_dt = _validate_future_datetime(data.appointment_datetime)
        appointment.appointment_datetime = new_dt

    if (
        data.doctor_id is not None
        or data.appointment_datetime is not None
    ):
        _check_doctor_conflict(
            db,
            doctor_id=appointment.doctor_id,
            appointment_datetime=new_dt,
            exclude_appointment_id=appointment.id,
        )

    if "notes" in data.model_fields_set:
        appointment.notes = data.notes

    try:
        db.flush()

        actor = db.get(User, actor_id)

        audit.record(
            db,
            action=audit.APPOINTMENT_UPDATED,
            actor=actor,
            entity_type="appointment",
            entity_id=str(appointment.id),
            details={
                "updated_fields": sorted(data.model_fields_set),
            },
        )

        result = _to_read(appointment, patient, new_doctor)
        db.commit()
        return result
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Appointment update caused a conflict.",
        ) from None
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to update the appointment.",
        ) from None


def transition_appointment_status(
    db: Session,
    appointment_id: int,
    data: AppointmentStatusUpdate,
    *,
    actor_role: str,
    actor_id: int,
) -> AppointmentRead:
    row = repository.get_appointment_for_update(db, appointment_id)
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Appointment not found.",
        )

    appointment, patient, doctor = row

    if actor_role == "Doctor" and appointment.doctor_id != actor_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Appointment not found.",
        )

    if appointment.status == "Completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Completed appointments cannot be modified.",
        )

    target_status = data.status

    if appointment.status == target_status:
        return _to_read(appointment, patient, doctor)

    # Allowed transitions:
    # Pending -> Booked (Receptionist, Admin)
    # Pending -> Completed (Receptionist, Admin, Doctor)
    # Booked -> Completed (Receptionist, Admin, Doctor)
    # Booking confirmation only. Arrival has its own endpoint;
    # clinical completion belongs to the consultations workflow.
    allowed_transitions = {
        "Pending": {"Booked"},
    }

    if target_status not in allowed_transitions.get(appointment.status, set()):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot transition appointment from '{appointment.status}' to '{target_status}'.",
        )

    if target_status == "Booked" and actor_role == "Doctor":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Doctors cannot confirm/book appointments directly.",
        )

    old_status = appointment.status
    appointment.status = target_status

    try:
        db.flush()

        actor = db.get(User, actor_id)

        audit.record(
            db,
            action=audit.APPOINTMENT_STATUS_CHANGED,
            actor=actor,
            entity_type="appointment",
            entity_id=str(appointment.id),
            details={
                "from_status": old_status,
                "to_status": target_status,
            },
        )

        result = _to_read(appointment, patient, doctor)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to transition appointment status.",
        ) from None

def arrive_appointment(
    db: Session,
    appointment_id: int,
    *,
    actor_user_id: int,
) -> AppointmentArrivalRead:
    """Mark an appointment as arrived and create its linked Visit atomically."""
    row = repository.get_appointment_for_update(db, appointment_id)

    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Appointment not found.",
        )

    appointment, patient, doctor = row

    # A repeated arrival request must return the original Visit.
    if appointment.status == "Arrived":
        existing_visit = repository.get_visit_by_appointment_id(
            db, appointment.id
        )
        if existing_visit is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Appointment is marked arrived but has no linked Visit.",
            )

        return AppointmentArrivalRead(
            appointment=_to_read(appointment, patient, doctor),
            visit=VisitRead.model_validate(existing_visit),
        )

    if appointment.status == "Completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Completed appointments cannot be marked as arrived.",
        )

    if appointment.status not in {"Pending", "Booked"}:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot mark appointment with status '{appointment.status}' as arrived.",
        )

    try:
        visit = _new_visit(
            db=db,
            patient=patient,
            doctor_id=appointment.doctor_id,
            priority="Normal",
            actor_user_id=actor_user_id,
            appointment_id=appointment.id,
        )

        old_status = appointment.status
        appointment.status = "Arrived"
        db.flush()

        actor = db.get(User, actor_user_id)

        audit.record(
            db,
            action=audit.APPOINTMENT_ARRIVED,
            actor=actor,
            entity_type="appointment",
            entity_id=str(appointment.id),
            details={
                "from_status": old_status,
                "to_status": "Arrived",
                "visit_id": visit.visit_id,
            },
        )

        result = AppointmentArrivalRead(
            appointment=_to_read(appointment, patient, doctor),
            visit=VisitRead.model_validate(visit),
        )

        db.commit()
        return result

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Arrival could not be completed because of a database conflict. Please retry.",
        ) from None
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to register the appointment arrival.",
        ) from None