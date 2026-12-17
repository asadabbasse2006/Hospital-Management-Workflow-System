"""Laboratory workflow: order → sample → result → verify/finalize.

Item states (per ordered test):

    Ordered ──collect──▶ Specimen Collected ──results──▶ Pending Verification
       │                        ▲                              │      │
       └──cancel──▶ Cancelled   └────── Reverification ◀───────┘      │
                                        Requested                  finalize
                                                                      ▼
                                                                  Finalized

Every function runs inside the caller's transaction scope and commits itself
on success, so the business change, its history rows and its audit row are
saved together (SRS REL-1).
"""

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import case, delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.ids import yearly_code
from app.db.laboratory_models import (
    LabOrder,
    LabOrderHistory,
    LabOrderItem,
    LabReport,
    LabResult,
    LabTest,
    Sample,
    SampleTest,
)
from app.db.models import Patient, User, Visit
from app.modules.audit import service as audit
from app.modules.auth.schemas import UserPublic
from app.modules.laboratory import access, views
from app.modules.laboratory.schemas import (
    LabItemCancel,
    LabItemsAdd,
    LabOrderCreate,
    LabResultsSubmit,
    SampleCreate,
)

WORK_STATUSES = {
    "Lab Assistant": ("Ordered", "Specimen Collected", "Reverification Requested"),
    "Pathologist": ("Pending Verification", "Reverification Requested"),
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _history(
    db: Session,
    *,
    order_id: int,
    item_id: int | None,
    user: UserPublic,
    action: str,
    from_status: str | None,
    to_status: str | None,
    reason: str | None = None,
) -> None:
    db.add(
        LabOrderHistory(
            order_id=order_id,
            item_id=item_id,
            changed_by_user_id=user.id,
            action=action,
            from_status=from_status,
            to_status=to_status,
            reason=reason,
        )
    )


def _load_active_tests(db: Session, test_ids: list[int]) -> list[LabTest]:
    tests = {
        t.id: t
        for t in db.scalars(
            select(LabTest).where(
                LabTest.id.in_(test_ids), LabTest.is_active.is_(True)
            )
        )
    }
    if len(tests) != len(set(test_ids)):
        raise access.not_found("Active laboratory test not found.")

    ordered = [tests[i] for i in test_ids]
    unassigned = [t.code for t in ordered if t.department_id is None]
    if unassigned:
        raise access.conflict(
            "These tests have no laboratory department assigned and cannot "
            f"be ordered yet: {', '.join(unassigned)}."
        )
    return ordered


def _new_item(
    order: LabOrder,
    test: LabTest,
    *,
    priority: str = "Routine",
    instructions: str | None = None,
) -> LabOrderItem:
    # Fee, turnaround time and department are copied now so later catalog
    # changes never alter this order (BR-22).
    return LabOrderItem(
        order_id=order.id,
        test_id=test.id,
        department_id=test.department_id,
        status="Ordered",
        priority=priority,
        instructions=instructions,
        fee=test.fee,
        estimated_tat_minutes=test.estimated_tat_minutes,
    )


def create_order_in_tx(
    db: Session,
    *,
    visit: Visit,
    user: UserPublic,
    item_inputs: list,
    clinical_notes: str | None = None,
    request=None,
) -> LabOrder:
    """Create a LabOrder and its LabOrderItems inside the caller's transaction (no commit)."""
    if visit.status != "With Doctor":
        raise access.conflict(
            "A laboratory order can only be created while the visit is "
            "With Doctor."
        )

    test_ids = [entry.test_id for entry in item_inputs]
    tests_by_id = {t.id: t for t in _load_active_tests(db, test_ids)}

    order = LabOrder(
        order_code=yearly_code(db, prefix="LO", sequence="lab_order"),
        visit_pk=visit.id,
        ordered_by_user_id=user.id,
        clinical_notes=clinical_notes,
    )
    db.add(order)
    db.flush()

    items = [
        _new_item(
            order,
            tests_by_id[entry.test_id],
            priority=entry.priority,
            instructions=entry.instructions,
        )
        for entry in item_inputs
    ]
    db.add_all(items)
    db.flush()

    for item in items:
        _history(
            db,
            order_id=order.id,
            item_id=item.id,
            user=user,
            action="ITEM_ORDERED",
            from_status=None,
            to_status="Ordered",
        )
    audit.record(
        db,
        action=audit.LAB_ORDER_CREATED,
        actor=user,
        entity_type="lab_order",
        entity_id=order.id,
        request=request,
        details={"order_code": order.order_code, "tests": len(items)},
    )
    return order


# --------------------------------------------------------------- ordering


def create_order(
    db: Session, user: UserPublic, data: LabOrderCreate, *, request=None
) -> dict:
    visit = access.get_owned_visit(db, data.visit_id, user.id, lock=True)
    order = create_order_in_tx(
        db,
        visit=visit,
        user=user,
        item_inputs=data.resolved_items(),
        clinical_notes=data.clinical_notes,
        request=request,
    )
    db.commit()
    return views.order_view(db, user, order)


def add_items(
    db: Session,
    user: UserPublic,
    order_id: int,
    data: LabItemsAdd,
    *,
    request=None,
) -> dict:
    order, visit = access.get_order_for_doctor(db, order_id, user.id, lock=True)

    if visit.status != "With Doctor":
        raise access.conflict(
            "Tests can only be added while the visit is With Doctor."
        )
    if db.scalar(select(LabReport.id).where(LabReport.order_id == order.id)):
        raise access.conflict(
            "This order is already finalized. Create a new order instead."
        )

    item_inputs = data.resolved_items()
    tests_by_id = {
        t.id: t for t in _load_active_tests(db, [i.test_id for i in item_inputs])
    }
    try:
        items = [
            _new_item(
                order,
                tests_by_id[entry.test_id],
                priority=entry.priority,
                instructions=entry.instructions,
            )
            for entry in item_inputs
        ]
        db.add_all(items)
        db.flush()
    except IntegrityError:
        db.rollback()
        raise access.conflict(
            "One or more of these tests is already ordered."
        ) from None

    for item in items:
        _history(
            db,
            order_id=order.id,
            item_id=item.id,
            user=user,
            action="ITEM_ORDERED",
            from_status=None,
            to_status="Ordered",
            reason="Added to an existing order.",
        )
    audit.record(
        db,
        action=audit.LAB_ITEMS_ADDED,
        actor=user,
        entity_type="lab_order",
        entity_id=order.id,
        request=request,
        details={"order_code": order.order_code, "added": len(items)},
    )
    db.commit()
    return views.order_view(db, user, order)


def cancel_item(
    db: Session,
    user: UserPublic,
    item_id: int,
    data: LabItemCancel,
    *,
    request=None,
) -> dict:
    item = access.lock_item(db, item_id)
    order, _visit = access.get_order_for_doctor(db, item.order_id, user.id)

    if item.status != "Ordered":
        raise access.conflict(
            "Only tests whose sample has not been collected can be cancelled."
        )

    now = _now()
    item.status = "Cancelled"
    item.cancelled_at = now
    item.cancelled_by_user_id = user.id
    item.cancellation_reason = data.reason

    _history(
        db,
        order_id=order.id,
        item_id=item.id,
        user=user,
        action="ITEM_CANCELLED",
        from_status="Ordered",
        to_status="Cancelled",
        reason=data.reason,
    )
    audit.record(
        db,
        action=audit.LAB_ITEM_CANCELLED,
        actor=user,
        entity_type="lab_order_item",
        entity_id=item.id,
        request=request,
        details={"order_code": order.order_code},
    )
    db.commit()
    return views.order_view(db, user, order)


# ---------------------------------------------------------------- samples


def collect_sample(
    db: Session, user: UserPublic, data: SampleCreate, *, request=None
) -> dict:
    access.require_department(user)

    items = list(
        db.scalars(
            select(LabOrderItem)
            .where(LabOrderItem.id.in_(data.item_ids))
            .order_by(LabOrderItem.id)
            .with_for_update()
        )
    )
    if len(items) != len(data.item_ids) or not all(
        access.item_in_scope(user, i) for i in items
    ):
        raise access.not_found(access.NOT_FOUND_ITEM)

    not_ready = [i.id for i in items if i.status != "Ordered"]
    if not_ready:
        raise access.conflict(
            "Samples can only be collected for tests with status Ordered "
            f"(not ready: {not_ready})."
        )

    orders = {
        o.id: o
        for o in db.scalars(
            select(LabOrder).where(LabOrder.id.in_({i.order_id for i in items}))
        )
    }
    visit_pks = {orders[i.order_id].visit_pk for i in items}
    if len(visit_pks) != 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="One sample can only serve tests of a single patient visit.",
        )

    tests = {
        t.id: t
        for t in db.scalars(
            select(LabTest).where(LabTest.id.in_({i.test_id for i in items}))
        )
    }
    types = {tests[i.test_id].specimen_type.strip().casefold() for i in items}
    if data.specimen_type is None and len(types) > 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "These tests need different specimen types. Collect them "
                "separately or state the specimen type that serves them all."
            ),
        )
    specimen_type = data.specimen_type or tests[items[0].test_id].specimen_type

    visit = db.get(Visit, next(iter(visit_pks)))
    patient = db.get(Patient, visit.patient_id)
    now = _now()

    sample = Sample(
        sample_code=yearly_code(db, prefix="SMP", sequence="lab_sample"),
        visit_pk=visit.id,
        specimen_type=specimen_type,
        collected_by_user_id=user.id,
        collected_at=now,
        notes=data.notes,
    )
    db.add(sample)
    db.flush()

    for item in items:
        db.add(SampleTest(sample_id=sample.id, order_item_id=item.id))
        item.status = "Specimen Collected"
        item.specimen_collected_at = now
        _history(
            db,
            order_id=item.order_id,
            item_id=item.id,
            user=user,
            action="SAMPLE_COLLECTED",
            from_status="Ordered",
            to_status="Specimen Collected",
            reason=f"Sample {sample.sample_code}",
        )
    audit.record(
        db,
        action=audit.LAB_SAMPLE_COLLECTED,
        actor=user,
        entity_type="lab_sample",
        entity_id=sample.id,
        request=request,
        details={"sample_code": sample.sample_code, "tests": len(items)},
    )
    db.commit()

    return {
        "sample_id": sample.id,
        "sample_code": sample.sample_code,
        "visit_id": visit.visit_id,
        "patient_id": patient.patient_id,
        "patient_name": patient.patient_name,
        "specimen_type": sample.specimen_type,
        "collected_at": sample.collected_at,
        "item_ids": [i.id for i in items],
    }


# ---------------------------------------------------------------- results


def submit_results(
    db: Session,
    user: UserPublic,
    item_id: int,
    data: LabResultsSubmit,
    *,
    request=None,
) -> dict:
    access.require_department(user)
    item = access.lock_item(db, item_id)
    if not access.item_in_scope(user, item):
        raise access.not_found(access.NOT_FOUND_ITEM)

    if item.status not in ("Specimen Collected", "Reverification Requested"):
        raise access.conflict(
            "Results can only be entered after the sample is collected, or "
            "when the Pathologist has requested re-verification."
        )

    from_status = item.status
    now = _now()

    # Re-entry after re-verification replaces the earlier raw values.
    db.execute(delete(LabResult).where(LabResult.order_item_id == item.id))
    db.flush()
    db.add_all(
        LabResult(
            order_item_id=item.id,
            analyte_code=r.analyte_code,
            analyte_name=r.analyte_name,
            result_value=r.result_value,
            unit=r.unit,
            reference_range=r.reference_range,
            abnormal_flag=r.abnormal_flag,
            notes=r.notes,
            entered_by_user_id=user.id,
            entered_at=now,
        )
        for r in data.results
    )

    item.status = "Pending Verification"
    item.result_entered_at = now
    _history(
        db,
        order_id=item.order_id,
        item_id=item.id,
        user=user,
        action="RESULT_SUBMITTED",
        from_status=from_status,
        to_status="Pending Verification",
        reason=f"{len(data.results)} analyte result(s).",
    )
    audit.record(
        db,
        action=audit.LAB_RESULT_SUBMITTED,
        actor=user,
        entity_type="lab_order_item",
        entity_id=item.id,
        request=request,
        details={"analytes": len(data.results), "resubmission": (
            from_status == "Reverification Requested"
        )},
    )
    db.commit()

    order = db.get(LabOrder, item.order_id)
    return views.order_view(db, user, order)


def request_reverification(
    db: Session,
    user: UserPublic,
    item_id: int,
    reason: str,
    *,
    request=None,
) -> dict:
    item = access.lock_item(db, item_id)
    if item.status != "Pending Verification":
        raise access.conflict(
            "Re-verification can only be requested for results that are "
            "pending verification."
        )

    item.status = "Reverification Requested"
    _history(
        db,
        order_id=item.order_id,
        item_id=item.id,
        user=user,
        action="REVERIFICATION_REQUESTED",
        from_status="Pending Verification",
        to_status="Reverification Requested",
        reason=reason,
    )
    audit.record(
        db,
        action=audit.LAB_REVERIFICATION_REQUESTED,
        actor=user,
        entity_type="lab_order_item",
        entity_id=item.id,
        request=request,
    )
    db.commit()

    order = db.get(LabOrder, item.order_id)
    return views.order_view(db, user, order)


# ----------------------------------------------------------- finalization


def finalize_order(
    db: Session, user: UserPublic, order_id: int, *, request=None
) -> int:
    """Verify and finalize a complete order. Returns the new report id."""
    order = db.scalar(
        select(LabOrder).where(LabOrder.id == order_id).with_for_update()
    )
    if order is None:
        raise access.not_found(access.NOT_FOUND_ORDER)

    if db.scalar(select(LabReport.id).where(LabReport.order_id == order.id)):
        raise access.conflict("This order has already been finalized.")

    items = list(
        db.scalars(
            select(LabOrderItem)
            .where(
                LabOrderItem.order_id == order.id,
                LabOrderItem.status != "Cancelled",
            )
            .order_by(LabOrderItem.id)
            .with_for_update()
        )
    )
    if not items:
        raise access.conflict("This order has no active tests to finalize.")

    outstanding = [i for i in items if i.status != "Pending Verification"]
    if outstanding:
        raise access.conflict(
            "A report must be 100% complete before it is finalized. "
            f"{len(outstanding)} of {len(items)} test(s) are not ready."
        )

    empty = [
        i.id
        for i in items
        if not db.scalar(
            select(func.count(LabResult.id)).where(
                LabResult.order_item_id == i.id
            )
        )
    ]
    if empty:
        raise access.conflict(
            f"Tests without results cannot be finalized (items {empty})."
        )

    now = _now()
    report = LabReport(
        report_code=yearly_code(db, prefix="RPT", sequence="lab_report"),
        order_id=order.id,
        status="Finalized",
        finalized_by_user_id=user.id,
        finalized_at=now,
    )
    db.add(report)
    db.flush()

    for item in items:
        item.status = "Finalized"
        item.finalized_at = now
        _history(
            db,
            order_id=order.id,
            item_id=item.id,
            user=user,
            action="REPORT_FINALIZED",
            from_status="Pending Verification",
            to_status="Finalized",
            reason=report.report_code,
        )
    audit.record(
        db,
        action=audit.LAB_REPORT_FINALIZED,
        actor=user,
        entity_type="lab_report",
        entity_id=report.id,
        request=request,
        details={
            "report_code": report.report_code,
            "order_code": order.order_code,
            "tests": len(items),
        },
    )
    db.commit()
    return report.id


# ---------------------------------------------------------------- queries


def get_order(db: Session, user: UserPublic, order_id: int) -> dict:
    order = db.get(LabOrder, order_id)
    if order is None:
        raise access.not_found(access.NOT_FOUND_ORDER)

    if user.role == "Doctor":
        access.get_order_for_doctor(db, order_id, user.id)
    elif user.role == "Lab Assistant":
        access.require_department(user)

    view = views.order_view(db, user, order)

    # A Lab Assistant with no item in their department learns nothing.
    if user.role == "Lab Assistant" and not view["items"]:
        raise access.not_found(access.NOT_FOUND_ORDER)
    return view


def list_orders_for_visit(
    db: Session, user: UserPublic, visit_business_id: str
) -> list[dict]:
    visit = access.get_owned_visit(db, visit_business_id, user.id)
    orders = db.scalars(
        select(LabOrder)
        .where(LabOrder.visit_pk == visit.id)
        .order_by(LabOrder.created_at.desc(), LabOrder.id.desc())
    )
    return [views.order_view(db, user, o) for o in orders]


def work_queue(
    db: Session,
    user: UserPublic,
    *,
    status_filter: str | None,
    limit: int,
    offset: int,
) -> list[dict]:
    allowed = WORK_STATUSES[user.role]
    if status_filter is not None and status_filter not in allowed:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Status must be one of: {', '.join(allowed)}.",
        )
    statuses = (status_filter,) if status_filter else allowed

    statement = (
        select(LabOrderItem, LabOrder, LabTest, Visit, Patient, User.full_name)
        .join(LabOrder, LabOrder.id == LabOrderItem.order_id)
        .join(LabTest, LabTest.id == LabOrderItem.test_id)
        .join(Visit, Visit.id == LabOrder.visit_pk)
        .join(Patient, Patient.id == Visit.patient_id)
        .join(User, User.id == LabOrder.ordered_by_user_id)
        .where(LabOrderItem.status.in_(statuses))
        .order_by(
            case(
                (Visit.priority == "Emergency", 0),
                else_=1,
            ),
            case(
                (LabOrderItem.priority == "STAT", 0),
                (LabOrderItem.priority == "Urgent", 1),
                else_=2,
            ),
            LabOrderItem.ordered_at.asc(),
            LabOrderItem.id.asc(),
        )
        .limit(limit)
        .offset(offset)
    )
    if user.role == "Lab Assistant":
        statement = statement.where(
            LabOrderItem.department_id == access.require_department(user)
        )

    rows = db.execute(statement).all()
    sample_codes = dict(
        db.execute(
            select(SampleTest.order_item_id, Sample.sample_code)
            .join(Sample, Sample.id == SampleTest.sample_id)
            .where(SampleTest.order_item_id.in_([r[0].id for r in rows]))
        ).all()
    ) if rows else {}

    return [
        {
            "item_id": item.id,
            "order_id": order.id,
            "order_code": order.order_code,
            "visit_id": visit.visit_id,
            "visit_priority": visit.priority,
            "patient_id": patient.patient_id,
            "patient_name": patient.patient_name,
            "ordered_by_user_id": order.ordered_by_user_id,
            "ordered_by_name": ordered_by_name,
            "test_id": test.id,
            "test_code": test.code,
            "test_name": test.name,
            "specimen_type": test.specimen_type,
            "department_id": item.department_id,
            "status": item.status,
            "priority": item.priority or "Routine",
            "instructions": item.instructions or order.clinical_notes,
            "estimated_tat_minutes": item.estimated_tat_minutes,
            "sample_code": sample_codes.get(item.id),
            "ordered_at": item.ordered_at,
            "specimen_collected_at": item.specimen_collected_at,
            "result_entered_at": item.result_entered_at,
        }
        for item, order, test, visit, patient, ordered_by_name in rows
    ]


def verification_queue(
    db: Session, *, limit: int, offset: int
) -> list[dict]:
    pending_orders = (
        select(LabOrderItem.order_id)
        .where(LabOrderItem.status == "Pending Verification")
        .distinct()
        .subquery()
    )
    rows = db.execute(
        select(LabOrder, Visit, Patient)
        .join(pending_orders, pending_orders.c.order_id == LabOrder.id)
        .join(Visit, Visit.id == LabOrder.visit_pk)
        .join(Patient, Patient.id == Visit.patient_id)
        .where(~LabOrder.id.in_(select(LabReport.order_id)))
        .order_by(LabOrder.created_at.asc(), LabOrder.id.asc())
        .limit(limit)
        .offset(offset)
    ).all()

    queue = []
    for order, visit, patient in rows:
        counts = dict(
            db.execute(
                select(LabOrderItem.status, func.count())
                .where(
                    LabOrderItem.order_id == order.id,
                    LabOrderItem.status != "Cancelled",
                )
                .group_by(LabOrderItem.status)
            ).all()
        )
        total = sum(counts.values())
        pending = counts.get("Pending Verification", 0)
        queue.append(
            {
                "order_id": order.id,
                "order_code": order.order_code,
                "visit_id": visit.visit_id,
                "patient_id": patient.patient_id,
                "patient_name": patient.patient_name,
                "created_at": order.created_at,
                "items_total": total,
                "items_pending_verification": pending,
                "items_outstanding": total - pending,
                "ready_to_finalize": total > 0 and pending == total,
            }
        )
    return queue
