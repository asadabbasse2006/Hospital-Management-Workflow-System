from datetime import datetime, timedelta

from app.db.models import Appointment, DoctorProfile, Patient, Role, User, Visit
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Appointment, DoctorProfile, Patient, Role, User


def create_appointment(
    db: Session,
    *,
    patient_id: int,
    doctor_id: int,
    appointment_datetime: datetime,
    status: str,
    notes: str | None = None,
) -> Appointment:
    appointment = Appointment(
        patient_id=patient_id,
        doctor_id=doctor_id,
        appointment_datetime=appointment_datetime,
        status=status,
        notes=notes,
    )
    db.add(appointment)
    return appointment


def get_appointment(
    db: Session,
    appointment_id: int,
) -> tuple[Appointment, Patient, User] | None:
    statement = (
        select(Appointment, Patient, User)
        .join(Patient, Patient.id == Appointment.patient_id)
        .join(User, User.id == Appointment.doctor_id)
        .where(Appointment.id == appointment_id)
    )
    return db.execute(statement).one_or_none()


def list_appointments(
    db: Session,
    *,
    doctor_id: int | None = None,
    patient_id: int | None = None,
    status: str | None = None,
    start_datetime: datetime | None = None,
    end_datetime: datetime | None = None,
    offset: int = 0,
    limit: int = 50,
) -> list[tuple[Appointment, Patient, User]]:
    statement = (
        select(Appointment, Patient, User)
        .join(Patient, Patient.id == Appointment.patient_id)
        .join(User, User.id == Appointment.doctor_id)
    )

    if doctor_id is not None:
        statement = statement.where(Appointment.doctor_id == doctor_id)

    if patient_id is not None:
        statement = statement.where(Appointment.patient_id == patient_id)

    if status is not None:
        statement = statement.where(Appointment.status == status)

    if start_datetime is not None:
        statement = statement.where(
            Appointment.appointment_datetime >= start_datetime
        )

    if end_datetime is not None:
        statement = statement.where(
            Appointment.appointment_datetime <= end_datetime
        )

    statement = (
        statement.order_by(
            Appointment.appointment_datetime.asc(),
            Appointment.id.asc(),
        )
        .offset(offset)
        .limit(limit)
    )

    return list(db.execute(statement).all())


def find_conflicting_appointment(
    db: Session,
    *,
    doctor_id: int,
    appointment_datetime: datetime,
    exclude_appointment_id: int | None = None,
    slot_minutes: int = 15,
) -> Appointment | None:
    """Find existing Pending or Booked appointments for the doctor within slot_minutes."""
    slot_delta = timedelta(minutes=slot_minutes)
    start_window = appointment_datetime - slot_delta + timedelta(seconds=1)
    end_window = appointment_datetime + slot_delta - timedelta(seconds=1)

    statement = select(Appointment).where(
        Appointment.doctor_id == doctor_id,
        Appointment.status.in_(["Pending", "Booked"]),
        Appointment.appointment_datetime >= start_window,
        Appointment.appointment_datetime <= end_window,
    )

    if exclude_appointment_id is not None:
        statement = statement.where(Appointment.id != exclude_appointment_id)

    return db.execute(statement).scalars().first()


def get_patient_by_id(db: Session, patient_id: int) -> Patient | None:
    return db.get(Patient, patient_id)


def get_patient_by_business_id(
    db: Session, patient_business_id: str
) -> Patient | None:
    statement = select(Patient).where(
        Patient.patient_id == patient_business_id.strip()
    )
    return db.execute(statement).scalar_one_or_none()


def get_active_doctor(
    db: Session, doctor_id: int
) -> tuple[User, DoctorProfile] | None:
    statement = (
        select(User, DoctorProfile)
        .join(Role, Role.id == User.role_id)
        .join(DoctorProfile, DoctorProfile.user_id == User.id)
        .where(
            User.id == doctor_id,
            Role.name == "Doctor",
            User.is_active.is_(True),
        )
    )
    return db.execute(statement).one_or_none()

def lock_doctor(db: Session, doctor_id: int) -> None:
    """Serialize appointment scheduling operations for one doctor."""
    statement = (
        select(User.id)
        .where(User.id == doctor_id)
        .with_for_update()
    )
    db.execute(statement).scalar_one()


def lock_doctors(db: Session, doctor_ids: list[int]) -> None:
    """Lock multiple doctor rows in a consistent order."""
    for doctor_id in sorted(set(doctor_ids)):
        lock_doctor(db, doctor_id)


def get_appointment_for_update(
    db: Session,
    appointment_id: int,
) -> tuple[Appointment, Patient, User] | None:
    """Load and lock the appointment row before modifying it."""
    statement = (
        select(Appointment, Patient, User)
        .join(Patient, Patient.id == Appointment.patient_id)
        .join(User, User.id == Appointment.doctor_id)
        .where(Appointment.id == appointment_id)
        .with_for_update(of=Appointment)
    )
    return db.execute(statement).one_or_none()


def get_visit_by_appointment_id(
    db: Session,
    appointment_id: int,
) -> Visit | None:
    statement = select(Visit).where(Visit.appointment_id == appointment_id)
    return db.execute(statement).scalar_one_or_none()
