"""Build API response dictionaries from laboratory rows.

All visibility decisions about clinical values are made here (through
``access.can_view_results``) so no endpoint can leak results by accident.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.laboratory_models import (
    LabOrder,
    LabOrderItem,
    LabReport,
    LabResult,
    LabTest,
    Sample,
    SampleTest,
)
from app.db.models import Patient, User, Visit
from app.modules.auth.schemas import UserPublic
from app.modules.laboratory import access


def actual_tat_minutes(item: LabOrderItem) -> int | None:
    if item.finalized_at is None:
        return None
    return int((item.finalized_at - item.ordered_at).total_seconds() // 60)


def item_views(
    db: Session,
    user: UserPublic,
    items: list[LabOrderItem],
    *,
    fallback_instructions: str | None = None,
) -> list[dict]:
    """Detailed item dictionaries, with results only where permitted."""
    if not items:
        return []

    item_ids = [i.id for i in items]
    tests = {
        t.id: t
        for t in db.scalars(
            select(LabTest).where(LabTest.id.in_({i.test_id for i in items}))
        )
    }
    sample_codes = dict(
        db.execute(
            select(SampleTest.order_item_id, Sample.sample_code)
            .join(Sample, Sample.id == SampleTest.sample_id)
            .where(SampleTest.order_item_id.in_(item_ids))
        ).all()
    )

    visible_ids = [i.id for i in items if access.can_view_results(user, i)]
    results_by_item: dict[int, list[LabResult]] = {}
    if visible_ids:
        for result in db.scalars(
            select(LabResult)
            .where(LabResult.order_item_id.in_(visible_ids))
            .order_by(LabResult.id)
        ):
            results_by_item.setdefault(result.order_item_id, []).append(result)

    views = []
    for item in items:
        test = tests[item.test_id]
        views.append(
            {
                "item_id": item.id,
                "test_id": test.id,
                "test_code": test.code,
                "test_name": test.name,
                "specimen_type": test.specimen_type,
                "department_id": item.department_id,
                "status": item.status,
                "priority": item.priority or "Routine",
                "instructions": item.instructions or fallback_instructions,
                "fee": item.fee,
                "estimated_tat_minutes": item.estimated_tat_minutes,
                "sample_code": sample_codes.get(item.id),
                "ordered_at": item.ordered_at,
                "specimen_collected_at": item.specimen_collected_at,
                "result_entered_at": item.result_entered_at,
                "finalized_at": item.finalized_at,
                "actual_tat_minutes": actual_tat_minutes(item),
                "cancellation_reason": item.cancellation_reason,
                "results": (
                    results_by_item.get(item.id, [])
                    if item.id in visible_ids
                    else None
                ),
            }
        )
    return views


def order_view(
    db: Session,
    user: UserPublic,
    order: LabOrder,
    *,
    only_in_scope: bool = True,
) -> dict:
    visit = db.get(Visit, order.visit_pk)
    patient = db.get(Patient, visit.patient_id)
    ordering_doctor = db.get(User, order.ordered_by_user_id)

    items = list(
        db.scalars(
            select(LabOrderItem)
            .where(LabOrderItem.order_id == order.id)
            .order_by(LabOrderItem.id)
        )
    )
    if only_in_scope:
        items = [i for i in items if access.item_in_scope(user, i)]

    report = db.scalar(select(LabReport).where(LabReport.order_id == order.id))

    return {
        "order_id": order.id,
        "order_code": order.order_code,
        "visit_id": visit.visit_id,
        "visit_priority": visit.priority,
        "patient_id": patient.patient_id,
        "patient_name": patient.patient_name,
        "ordered_by_user_id": order.ordered_by_user_id,
        "ordered_by_name": ordering_doctor.full_name if ordering_doctor else None,
        "clinical_notes": order.clinical_notes,
        "created_at": order.created_at,
        "report_id": report.id if report else None,
        "report_code": report.report_code if report else None,
        "items": item_views(
            db,
            user,
            items,
            fallback_instructions=order.clinical_notes,
        ),
    }
