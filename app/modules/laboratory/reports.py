"""Finalized reports: viewing, comments and the correction process.

Correction policy (SRS BR-8): a Doctor requests, only a Pathologist corrects.
The corrected value overwrites the old one. When
``LAB_RETAIN_CORRECTION_HISTORY`` is on (default) the previous value is kept
in ``lab_result_revisions`` for the Pathologist only; it is never written to
the general audit log, which Admins can read.
"""

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.laboratory_models import (
    LabCorrectionRequest,
    LabOrder,
    LabOrderHistory,
    LabOrderItem,
    LabReport,
    LabReportComment,
    LabResult,
    LabResultRevision,
)
from app.db.models import Patient, Visit
from app.modules.audit import service as audit
from app.modules.auth.schemas import UserPublic
from app.modules.laboratory import access, views
from app.modules.laboratory.schemas import (
    CorrectionComplete,
    CorrectionReject,
    CorrectionRequestCreate,
)

NOT_FOUND_REPORT = "Laboratory report not found."


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _load_report(
    db: Session, report_id: int, *, lock: bool = False
) -> tuple[LabReport, LabOrder, Visit]:
    statement = (
        select(LabReport, LabOrder, Visit)
        .join(LabOrder, LabOrder.id == LabReport.order_id)
        .join(Visit, Visit.id == LabOrder.visit_pk)
        .where(LabReport.id == report_id)
    )
    if lock:
        statement = statement.with_for_update(of=LabReport)
    row = db.execute(statement).one_or_none()
    if row is None:
        raise access.not_found(NOT_FOUND_REPORT)
    return row


def _authorize_report(
    user: UserPublic, visit: Visit, *, doctors_allowed: bool = True
) -> None:
    """Only the ordering Doctor and Pathologists may open a report (BR-9)."""
    if user.role == "Pathologist":
        return
    if user.role == "Doctor" and doctors_allowed and visit.doctor_id == user.id:
        return
    raise access.not_found(NOT_FOUND_REPORT)


def _correction_view(
    correction: LabCorrectionRequest, report: LabReport, order: LabOrder
) -> dict:
    return {
        "correction_id": correction.id,
        "report_id": report.id,
        "report_code": report.report_code,
        "order_code": order.order_code,
        "status": correction.status,
        "reason": correction.reason,
        "requested_by_user_id": correction.requested_by_user_id,
        "requested_at": correction.requested_at,
        "handled_by_user_id": correction.handled_by_user_id,
        "handled_at": correction.handled_at,
        "resolution_note": correction.resolution_note,
    }


def _report_view(
    db: Session,
    user: UserPublic,
    report: LabReport,
    order: LabOrder,
    visit: Visit,
) -> dict:
    patient = db.get(Patient, visit.patient_id)
    items = list(
        db.scalars(
            select(LabOrderItem)
            .where(
                LabOrderItem.order_id == order.id,
                LabOrderItem.status == "Finalized",
            )
            .order_by(LabOrderItem.id)
        )
    )
    comments = list(
        db.scalars(
            select(LabReportComment)
            .where(LabReportComment.report_id == report.id)
            .order_by(LabReportComment.id)
        )
    )
    open_correction = db.scalar(
        select(LabCorrectionRequest).where(
            LabCorrectionRequest.report_id == report.id,
            LabCorrectionRequest.status == "Requested",
        )
    )
    return {
        "report_id": report.id,
        "report_code": report.report_code,
        "order_id": order.id,
        "order_code": order.order_code,
        "visit_id": visit.visit_id,
        "patient_id": patient.patient_id,
        "patient_name": patient.patient_name,
        "status": report.status,
        "finalized_at": report.finalized_at,
        "finalized_by_user_id": report.finalized_by_user_id,
        "last_corrected_at": report.last_corrected_at,
        "items": views.item_views(db, user, items),
        "comments": comments,
        "open_correction": (
            _correction_view(open_correction, report, order)
            if open_correction
            else None
        ),
    }


# ------------------------------------------------------------------ reading


def get_report(
    db: Session, user: UserPublic, report_id: int, *, request=None
) -> dict:
    report, order, visit = _load_report(db, report_id)
    _authorize_report(user, visit)

    # Opening clinical content is itself an audited event.
    audit.record(
        db,
        action=audit.LAB_REPORT_VIEWED,
        actor=user,
        entity_type="lab_report",
        entity_id=report.id,
        request=request,
        details={"report_code": report.report_code},
    )
    db.commit()
    return _report_view(db, user, report, order, visit)


def list_reports_for_visit(
    db: Session, user: UserPublic, visit_business_id: str
) -> list[dict]:
    visit = access.get_owned_visit(db, visit_business_id, user.id)
    rows = db.execute(
        select(LabReport, LabOrder)
        .join(LabOrder, LabOrder.id == LabReport.order_id)
        .where(LabOrder.visit_pk == visit.id)
        .order_by(LabReport.finalized_at.desc(), LabReport.id.desc())
    ).all()

    summaries = []
    for report, order in rows:
        count = db.scalar(
            select(func.count(LabOrderItem.id)).where(
                LabOrderItem.order_id == order.id,
                LabOrderItem.status == "Finalized",
            )
        )
        summaries.append(
            {
                "report_id": report.id,
                "report_code": report.report_code,
                "order_id": order.id,
                "order_code": order.order_code,
                "status": report.status,
                "finalized_at": report.finalized_at,
                "last_corrected_at": report.last_corrected_at,
                "test_count": count,
            }
        )
    return summaries


# ----------------------------------------------------------------- comments


def add_comment(
    db: Session, user: UserPublic, report_id: int, comment: str
) -> dict:
    report, order, visit = _load_report(db, report_id)
    _authorize_report(user, visit)

    db.add(
        LabReportComment(
            report_id=report.id,
            author_user_id=user.id,
            author_role=user.role,
            comment=comment,
        )
    )
    db.commit()
    return _report_view(db, user, report, order, visit)


# -------------------------------------------------------------- corrections


def request_correction(
    db: Session,
    user: UserPublic,
    report_id: int,
    data: CorrectionRequestCreate,
    *,
    request=None,
) -> dict:
    report, order, visit = _load_report(db, report_id, lock=True)
    # Only the ordering Doctor may request a correction (BR-8).
    if visit.doctor_id != user.id:
        raise access.not_found(NOT_FOUND_REPORT)

    if report.status != "Finalized":
        raise access.conflict(
            "A correction has already been requested for this report."
        )

    correction = LabCorrectionRequest(
        report_id=report.id,
        requested_by_user_id=user.id,
        reason=data.reason,
        status="Requested",
    )
    try:
        db.add(correction)
        report.status = "Correction Requested"
        db.flush()
    except IntegrityError:
        db.rollback()
        raise access.conflict(
            "A correction has already been requested for this report."
        ) from None

    audit.record(
        db,
        action=audit.LAB_CORRECTION_REQUESTED,
        actor=user,
        entity_type="lab_report",
        entity_id=report.id,
        request=request,
        details={"report_code": report.report_code},
    )
    db.commit()
    return _correction_view(correction, report, order)


def list_corrections(
    db: Session, user: UserPublic, *, status_filter: str | None
) -> list[dict]:
    statement = (
        select(LabCorrectionRequest, LabReport, LabOrder)
        .join(LabReport, LabReport.id == LabCorrectionRequest.report_id)
        .join(LabOrder, LabOrder.id == LabReport.order_id)
        .order_by(LabCorrectionRequest.requested_at.asc())
    )
    if user.role == "Doctor":
        statement = statement.where(
            LabCorrectionRequest.requested_by_user_id == user.id
        )
    if status_filter:
        statement = statement.where(LabCorrectionRequest.status == status_filter)
    elif user.role == "Pathologist":
        statement = statement.where(LabCorrectionRequest.status == "Requested")

    return [
        _correction_view(c, r, o) for c, r, o in db.execute(statement).all()
    ]


def _lock_open_correction(
    db: Session, correction_id: int
) -> tuple[LabCorrectionRequest, LabReport, LabOrder]:
    row = db.execute(
        select(LabCorrectionRequest, LabReport, LabOrder)
        .join(LabReport, LabReport.id == LabCorrectionRequest.report_id)
        .join(LabOrder, LabOrder.id == LabReport.order_id)
        .where(LabCorrectionRequest.id == correction_id)
        .with_for_update(of=LabCorrectionRequest)
    ).one_or_none()
    if row is None:
        raise access.not_found("Correction request not found.")
    correction, report, order = row
    if correction.status != "Requested":
        raise access.conflict("This correction request is already closed.")
    return correction, report, order


def complete_correction(
    db: Session,
    user: UserPublic,
    correction_id: int,
    data: CorrectionComplete,
    *,
    request=None,
) -> dict:
    correction, report, order = _lock_open_correction(db, correction_id)

    wanted = {c.result_id: c for c in data.corrections}
    results = {
        r.id: r
        for r in db.scalars(
            select(LabResult)
            .join(LabOrderItem, LabOrderItem.id == LabResult.order_item_id)
            .where(
                LabResult.id.in_(wanted),
                LabOrderItem.order_id == order.id,
            )
            .with_for_update(of=LabResult)
        )
    }
    missing = sorted(set(wanted) - set(results))
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Results {missing} do not belong to this report.",
        )

    now = _now()
    for result_id, change in wanted.items():
        result = results[result_id]
        if settings.lab_retain_correction_history:
            db.add(
                LabResultRevision(
                    result_id=result.id,
                    correction_id=correction.id,
                    previous_value=result.result_value,
                    new_value=change.result_value,
                    previous_abnormal_flag=result.abnormal_flag,
                    new_abnormal_flag=change.abnormal_flag,
                    changed_by_user_id=user.id,
                )
            )
        # The new value overwrites the old one (BR-8).
        result.result_value = change.result_value
        result.unit = change.unit if change.unit is not None else result.unit
        result.reference_range = (
            change.reference_range
            if change.reference_range is not None
            else result.reference_range
        )
        result.abnormal_flag = change.abnormal_flag
        result.notes = change.notes if change.notes is not None else result.notes

    correction.status = "Completed"
    correction.handled_by_user_id = user.id
    correction.handled_at = now
    correction.resolution_note = data.resolution_note
    report.status = "Finalized"
    report.last_corrected_by_user_id = user.id
    report.last_corrected_at = now

    item_ids = {r.order_item_id for r in results.values()}
    for item_id in sorted(item_ids):
        db.add(
            LabOrderHistory(
                order_id=order.id,
                item_id=item_id,
                changed_by_user_id=user.id,
                action="RESULT_CORRECTED",
                from_status="Finalized",
                to_status="Finalized",
                reason=f"Correction {correction.id}",
            )
        )
    audit.record(
        db,
        action=audit.LAB_CORRECTION_COMPLETED,
        actor=user,
        entity_type="lab_report",
        entity_id=report.id,
        request=request,
        details={
            "report_code": report.report_code,
            "correction_id": correction.id,
            "results_corrected": len(results),
        },
    )
    db.commit()
    return _correction_view(correction, report, order)


def reject_correction(
    db: Session,
    user: UserPublic,
    correction_id: int,
    data: CorrectionReject,
    *,
    request=None,
) -> dict:
    correction, report, order = _lock_open_correction(db, correction_id)

    correction.status = "Rejected"
    correction.handled_by_user_id = user.id
    correction.handled_at = _now()
    correction.resolution_note = data.resolution_note
    report.status = "Finalized"

    audit.record(
        db,
        action=audit.LAB_CORRECTION_REJECTED,
        actor=user,
        entity_type="lab_report",
        entity_id=report.id,
        request=request,
        details={
            "report_code": report.report_code,
            "correction_id": correction.id,
        },
    )
    db.commit()
    return _correction_view(correction, report, order)


def list_revisions(
    db: Session, report_id: int
) -> list[LabResultRevision]:
    report, order, _visit = _load_report(db, report_id)
    return list(
        db.scalars(
            select(LabResultRevision)
            .join(LabResult, LabResult.id == LabResultRevision.result_id)
            .join(LabOrderItem, LabOrderItem.id == LabResult.order_item_id)
            .where(LabOrderItem.order_id == order.id)
            .order_by(LabResultRevision.id)
        )
    )


def load_report_view(db: Session, user: UserPublic, report_id: int) -> dict:
    """Report detail without the 'viewed' audit entry (used right after the
    user's own write, e.g. finalization)."""
    report, order, visit = _load_report(db, report_id)
    _authorize_report(user, visit)
    return _report_view(db, user, report, order, visit)
