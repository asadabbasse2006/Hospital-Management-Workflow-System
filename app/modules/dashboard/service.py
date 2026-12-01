
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import (
    Appointment,
    Consultation,
    Department,
    Invoice,
    Medicine,
    Payment,
    Patient,
    PurchaseOrder,
    Role,
    User,
    Visit,
)
from app.db.laboratory_models import (
    LabCorrectionRequest,
    LabOrderItem,
    LabReport,
)
from app.modules.auth.schemas import UserPublic
from app.modules.pharmacy.dispensing.models import Dispensing
from app.modules.pharmacy.stock.service import get_stock_balances


def _today():
    """Use the application server's current calendar date."""
    return date.today()


def _count(db: Session, statement) -> int:
    return db.scalar(statement) or 0


# ---------------------------------------------------------
# Admin dashboard
# ---------------------------------------------------------

def get_admin_dashboard(db: Session) -> dict:
    today = _today()

    payment_totals = (
        select(
            Payment.invoice_id.label("invoice_id"),
            func.sum(Payment.amount).label("paid"),
        )
        .group_by(Payment.invoice_id)
        .subquery()
    )

    outstanding = db.scalar(
        select(
            func.coalesce(
                func.sum(
                    Invoice.total_amount
                    - func.coalesce(payment_totals.c.paid, 0)
                ),
                0,
            )
        )
        .outerjoin(
            payment_totals,
            payment_totals.c.invoice_id == Invoice.id,
        )
        .where(Invoice.status != "Cancelled")
    ) or Decimal("0")

    return {
        "total_users": _count(
            db, select(func.count(User.id))
        ),
        "active_users": _count(
            db, select(func.count(User.id)).where(User.is_active.is_(True))
        ),
        "total_departments": _count(
            db, select(func.count(Department.id))
        ),
        "total_patients": _count(
            db, select(func.count(Patient.id))
        ),
        "total_visits": _count(
            db, select(func.count(Visit.id))
        ),
        "active_visits": _count(
            db,
            select(func.count(Visit.id)).where(
                Visit.status != "Completed"
            ),
        ),
        "completed_visits": _count(
            db,
            select(func.count(Visit.id)).where(
                Visit.status == "Completed"
            ),
        ),
        "total_appointments": _count(
            db, select(func.count(Appointment.id))
        ),
        "today_appointments": _count(
            db,
            select(func.count(Appointment.id)).where(
                func.date(Appointment.appointment_datetime) == today
            ),
        ),
        "total_payments_received": db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0))
        ) or Decimal("0"),
        "outstanding_balance": outstanding,
    }


# ---------------------------------------------------------
# Receptionist dashboard
# ---------------------------------------------------------

def get_receptionist_dashboard(db: Session) -> dict:
    today = _today()

    today_appointments = func.date(
        Appointment.appointment_datetime
    ) == today

    return {
        "today_appointments": _count(
            db,
            select(func.count(Appointment.id)).where(
                today_appointments
            ),
        ),
        "arrived_appointments": _count(
            db,
            select(func.count(Appointment.id)).where(
                today_appointments,
                Appointment.status == "Arrived",
            ),
        ),
        "pending_appointments": _count(
            db,
            select(func.count(Appointment.id)).where(
                today_appointments,
                Appointment.status.in_(("Pending", "Booked")),
            ),
        ),
        "waiting_visits": _count(
            db,
            select(func.count(Visit.id)).where(
                Visit.status == "Receptionist"
            ),
        ),
        "active_visits": _count(
            db,
            select(func.count(Visit.id)).where(
                Visit.status != "Completed"
            ),
        ),
        "completed_visits_today": _count(
            db,
            select(func.count(Visit.id)).where(
                Visit.status == "Completed",
                func.date(Visit.closed_at) == today,
            ),
        ),
    }


# ---------------------------------------------------------
# Doctor dashboard
# ---------------------------------------------------------

def get_doctor_dashboard(
    db: Session,
    user: UserPublic,
) -> dict:
    return {
        "assigned_active_visits": _count(
            db,
            select(func.count(Visit.id)).where(
                Visit.doctor_id == user.id,
                Visit.status != "Completed",
            ),
        ),
        "pending_consultations": _count(
            db,
            select(func.count(Visit.id)).where(
                Visit.doctor_id == user.id,
                Visit.status == "With Doctor",
            ),
        ),
        "completed_consultations": _count(
            db,
            select(func.count(Consultation.id)).where(
                Consultation.doctor_id == user.id,
                Consultation.status == "Completed",
            ),
        ),
    }


# ---------------------------------------------------------
# Pharmacy dashboard
# ---------------------------------------------------------

def get_pharmacy_dashboard(db: Session) -> dict:
    today = _today()

    stock_balances = get_stock_balances(db)

    low_stock_count = sum(
        1 for item in stock_balances if item.is_low_stock
    )

    near_expiry_count = sum(
        1 for item in stock_balances
        if item.near_expiry_stock > 0
    )

    return {
        "low_stock_medicines": low_stock_count,
        "near_expiry_medicines": near_expiry_count,
        "pending_purchase_orders": _count(
            db,
            select(func.count(PurchaseOrder.id)).where(
                PurchaseOrder.status.in_(
                    ("Draft", "Ordered", "Partially Received")
                )
            ),
        ),
        "today_dispensing_count": _count(
            db,
            select(func.count(Dispensing.id)).where(
                func.date(Dispensing.dispensed_at) == today
            ),
        ),
    }


# ---------------------------------------------------------
# Laboratory dashboard
# ---------------------------------------------------------


def get_laboratory_dashboard(
    db: Session,
    user: UserPublic,
) -> dict:
    base_item_query = select(func.count(LabOrderItem.id))

    if user.role == "Lab Assistant":
        if user.department_id is None:
            department_filter = LabOrderItem.id == -1
        else:
            department_filter = (
                LabOrderItem.department_id == user.department_id
            )

        base_item_query = base_item_query.where(department_filter)

        def item_count(item_status: str) -> int:
            if item_status not in (
                "Ordered",
                "Specimen Collected",
                "Reverification Requested",
            ):
                return 0

            return _count(
                db,
                base_item_query.where(
                    LabOrderItem.status == item_status
                ),
            )

        correction_requested = 0
        correction_completed = 0

    else:  # Pathologist
        def item_count(item_status: str) -> int:
            if item_status not in (
                "Pending Verification",
                "Reverification Requested",
            ):
                return 0

            return _count(
                db,
                base_item_query.where(
                    LabOrderItem.status == item_status
                ),
            )

        correction_requested = _count(
            db,
            select(func.count(LabCorrectionRequest.id)).where(
                LabCorrectionRequest.status == "Requested"
            ),
        )

        correction_completed = _count(
            db,
            select(func.count(LabCorrectionRequest.id)).where(
                LabCorrectionRequest.status == "Completed"
            ),
        )

    return {
        "items_awaiting_collection": item_count("Ordered"),
        "items_specimen_collected": item_count("Specimen Collected"),
        "items_pending_verification": item_count(
            "Pending Verification"
        ),
        "items_reverification_requested": item_count(
            "Reverification Requested"
        ),
        "items_finalized": item_count("Finalized"),
        "outstanding_correction_requests": correction_requested,
        "completed_correction_requests": correction_completed,
    }

