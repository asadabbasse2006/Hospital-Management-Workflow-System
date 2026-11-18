"""Laboratory HTTP API. Business rules live in the service modules."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import (
    get_current_user,
    require_csrf,
    require_roles,
)
from app.modules.auth.schemas import UserPublic
from app.modules.laboratory import catalog, reports, workflow
from app.modules.laboratory.schemas import (
    CorrectionComplete,
    CorrectionRead,
    CorrectionReject,
    CorrectionRequestCreate,
    LabItemCancel,
    LabItemsAdd,
    LabOrderCreate,
    LabOrderRead,
    LabQueueItem,
    LabResultsSubmit,
    LabReverificationRequest,
    LabTestCreate,
    LabTestRead,
    LabTestUpdate,
    ReportCommentCreate,
    ReportRead,
    ReportSummary,
    ResultRevisionRead,
    SampleCreate,
    SampleRead,
    VerificationQueueOrder,
)

router = APIRouter(
    prefix="/laboratory",
    tags=["Laboratory"],
    dependencies=[Depends(get_current_user)],
)

CSRF = Annotated[None, Depends(require_csrf)]
DB = Annotated[Session, Depends(get_db)]

Doctor = Annotated[UserPublic, Depends(require_roles("Doctor"))]
LabAssistant = Annotated[UserPublic, Depends(require_roles("Lab Assistant"))]
Pathologist = Annotated[UserPublic, Depends(require_roles("Pathologist"))]
CatalogManager = Annotated[
    UserPublic, Depends(require_roles("Admin", "Lab Assistant"))
]
CatalogReader = Annotated[
    UserPublic,
    Depends(require_roles("Admin", "Doctor", "Lab Assistant", "Pathologist")),
]
QueueReader = Annotated[
    UserPublic, Depends(require_roles("Lab Assistant", "Pathologist"))
]
OrderReader = Annotated[
    UserPublic,
    Depends(require_roles("Doctor", "Lab Assistant", "Pathologist")),
]
ReportReader = Annotated[
    UserPublic, Depends(require_roles("Doctor", "Pathologist"))
]


# ------------------------------------------------------------------ catalog


@router.get("/tests", response_model=list[LabTestRead])
def list_tests(
    user: CatalogReader, db: DB, include_inactive: bool = False
):
    return catalog.list_tests(db, user, include_inactive=include_inactive)


@router.post(
    "/tests", response_model=LabTestRead, status_code=status.HTTP_201_CREATED
)
def create_test(
    data: LabTestCreate,
    request: Request,
    _csrf: CSRF,
    user: CatalogManager,
    db: DB,
):
    return catalog.create_test(db, user, data, request=request)


@router.patch("/tests/{test_id}", response_model=LabTestRead)
def update_test(
    test_id: int,
    data: LabTestUpdate,
    request: Request,
    _csrf: CSRF,
    user: CatalogManager,
    db: DB,
):
    return catalog.update_test(db, user, test_id, data, request=request)


# ------------------------------------------------------------------- orders


@router.post(
    "/orders", response_model=LabOrderRead, status_code=status.HTTP_201_CREATED
)
def create_order(
    data: LabOrderCreate,
    request: Request,
    _csrf: CSRF,
    user: Doctor,
    db: DB,
):
    return workflow.create_order(db, user, data, request=request)


@router.get("/orders", response_model=list[LabQueueItem])
def work_queue(
    user: QueueReader,
    db: DB,
    status_filter: Annotated[str | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    """Tests waiting for the caller: department-scoped for Lab Assistants,
    verification work for Pathologists."""
    return workflow.work_queue(
        db, user, status_filter=status_filter, limit=limit, offset=offset
    )


@router.get("/orders/{order_id}", response_model=LabOrderRead)
def get_order(order_id: int, user: OrderReader, db: DB):
    return workflow.get_order(db, user, order_id)


@router.post("/orders/{order_id}/items", response_model=LabOrderRead)
def add_items(
    order_id: int,
    data: LabItemsAdd,
    request: Request,
    _csrf: CSRF,
    user: Doctor,
    db: DB,
):
    return workflow.add_items(db, user, order_id, data, request=request)


@router.post("/items/{item_id}/cancel", response_model=LabOrderRead)
def cancel_item(
    item_id: int,
    data: LabItemCancel,
    request: Request,
    _csrf: CSRF,
    user: Doctor,
    db: DB,
):
    return workflow.cancel_item(db, user, item_id, data, request=request)


@router.get("/visits/{visit_id}/orders", response_model=list[LabOrderRead])
def list_visit_orders(visit_id: str, user: Doctor, db: DB):
    return workflow.list_orders_for_visit(db, user, visit_id)


@router.get("/visits/{visit_id}/reports", response_model=list[ReportSummary])
def list_visit_reports(visit_id: str, user: Doctor, db: DB):
    return reports.list_reports_for_visit(db, user, visit_id)


# ------------------------------------------------------- samples and results


@router.post(
    "/samples", response_model=SampleRead, status_code=status.HTTP_201_CREATED
)
def collect_sample(
    data: SampleCreate,
    request: Request,
    _csrf: CSRF,
    user: LabAssistant,
    db: DB,
):
    return workflow.collect_sample(db, user, data, request=request)


@router.put("/items/{item_id}/results", response_model=LabOrderRead)
def submit_results(
    item_id: int,
    data: LabResultsSubmit,
    request: Request,
    _csrf: CSRF,
    user: LabAssistant,
    db: DB,
):
    return workflow.submit_results(db, user, item_id, data, request=request)


# ---------------------------------------------------------- pathologist work


@router.get(
    "/verification-queue", response_model=list[VerificationQueueOrder]
)
def verification_queue(
    _user: Pathologist,
    db: DB,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return workflow.verification_queue(db, limit=limit, offset=offset)


@router.post("/items/{item_id}/reverify", response_model=LabOrderRead)
def request_reverification(
    item_id: int,
    data: LabReverificationRequest,
    request: Request,
    _csrf: CSRF,
    user: Pathologist,
    db: DB,
):
    return workflow.request_reverification(
        db, user, item_id, data.reason, request=request
    )


@router.post(
    "/orders/{order_id}/finalize",
    response_model=ReportRead,
    status_code=status.HTTP_201_CREATED,
)
def finalize_order(
    order_id: int,
    request: Request,
    _csrf: CSRF,
    user: Pathologist,
    db: DB,
):
    report_id = workflow.finalize_order(db, user, order_id, request=request)
    return reports.load_report_view(db, user, report_id)


# ------------------------------------------------------------------ reports


@router.get("/reports/{report_id}", response_model=ReportRead)
def get_report(report_id: int, request: Request, user: ReportReader, db: DB):
    return reports.get_report(db, user, report_id, request=request)


@router.post(
    "/reports/{report_id}/comments",
    response_model=ReportRead,
    status_code=status.HTTP_201_CREATED,
)
def add_comment(
    report_id: int,
    data: ReportCommentCreate,
    _csrf: CSRF,
    user: ReportReader,
    db: DB,
):
    return reports.add_comment(db, user, report_id, data.comment)


@router.get(
    "/reports/{report_id}/revisions", response_model=list[ResultRevisionRead]
)
def list_revisions(report_id: int, _user: Pathologist, db: DB):
    return reports.list_revisions(db, report_id)


# -------------------------------------------------------------- corrections


@router.post(
    "/reports/{report_id}/corrections",
    response_model=CorrectionRead,
    status_code=status.HTTP_201_CREATED,
)
def request_correction(
    report_id: int,
    data: CorrectionRequestCreate,
    request: Request,
    _csrf: CSRF,
    user: Doctor,
    db: DB,
):
    return reports.request_correction(
        db, user, report_id, data, request=request
    )


@router.get("/corrections", response_model=list[CorrectionRead])
def list_corrections(
    user: ReportReader,
    db: DB,
    status_filter: Annotated[
        str | None,
        Query(alias="status", pattern="^(Requested|Completed|Rejected)$"),
    ] = None,
):
    return reports.list_corrections(db, user, status_filter=status_filter)


@router.post(
    "/corrections/{correction_id}/complete", response_model=CorrectionRead
)
def complete_correction(
    correction_id: int,
    data: CorrectionComplete,
    request: Request,
    _csrf: CSRF,
    user: Pathologist,
    db: DB,
):
    return reports.complete_correction(
        db, user, correction_id, data, request=request
    )


@router.post(
    "/corrections/{correction_id}/reject", response_model=CorrectionRead
)
def reject_correction(
    correction_id: int,
    data: CorrectionReject,
    request: Request,
    _csrf: CSRF,
    user: Pathologist,
    db: DB,
):
    return reports.reject_correction(
        db, user, correction_id, data, request=request
    )
