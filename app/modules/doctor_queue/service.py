
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.modules.doctor_queue.schemas import (
    DoctorQueueItem,
    DoctorQueueSummary,
)
from app.modules.patients.service import get_visit_queue


def _waiting_minutes(created_at: datetime) -> int:
    """Calculate how long a visit has been waiting."""

    now = datetime.now(timezone.utc)

    # Handle naive timestamps defensively.
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)

    elapsed_seconds = (now - created_at).total_seconds()

    return max(0, int(elapsed_seconds // 60))


def get_doctor_queue(
    db: Session,
    doctor_user_id: int,
) -> list[DoctorQueueItem]:
    """Return only the authenticated Doctor's waiting patients."""

    rows = get_visit_queue(
        db=db,
        role_name="Doctor",
        user_id=doctor_user_id,
    )

    return [
        DoctorQueueItem(
            **row,
            waiting_minutes=_waiting_minutes(row["created_at"]),
        )
        for row in rows
    ]


def get_doctor_queue_summary(
    db: Session,
    doctor_user_id: int,
) -> DoctorQueueSummary:
    """Return waiting-patient counts for the authenticated Doctor."""

    queue = get_doctor_queue(
        db=db,
        doctor_user_id=doctor_user_id,
    )

    emergency_count = sum(
        1 for item in queue if item.priority == "Emergency"
    )

    normal_count = sum(
        1 for item in queue if item.priority == "Normal"
    )

    return DoctorQueueSummary(
        total_waiting=len(queue),
        emergency_waiting=emergency_count,
        normal_waiting=normal_count,
    )
