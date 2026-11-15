
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import (
    get_current_user,
    require_csrf,
    require_roles,
)
from app.modules.auth.schemas import UserPublic
from app.modules.billing.schemas import (
    InvoiceCreate,
    InvoiceDetailRead,
    InvoiceRead,
    PaymentCreate,
    PaymentRead,
)
from app.modules.billing.service import (
    create_invoice,
    get_invoice,
    get_invoice_payments,
    list_invoices,
    record_payment,
)


router = APIRouter(
    prefix="/billing",
    tags=["Billing"],
    dependencies=[Depends(get_current_user)],
)


BillingStaff = Annotated[
    UserPublic,
    Depends(require_roles("Admin", "Receptionist")),
]


InvoiceStatus = Literal[
    "Unpaid",
    "Partially Paid",
    "Paid",
    "Cancelled",
]


@router.post(
    "/invoices",
    response_model=InvoiceRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_new_invoice(
    data: InvoiceCreate,
    current_user: BillingStaff,
    db: Session = Depends(get_db),
):
    return create_invoice(
        db=db,
        data=data,
        actor_user_id=current_user.id,
    )


@router.get(
    "/invoices",
    response_model=list[InvoiceRead],
)
def read_invoices(
    current_user: BillingStaff,
    invoice_status: InvoiceStatus | None = Query(
        default=None,
        alias="status",
    ),
    patient_id: int | None = Query(default=None, gt=0),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
):
    return list_invoices(
        db=db,
        status=invoice_status,
        patient_id=patient_id,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/invoices/{invoice_number}",
    response_model=InvoiceDetailRead,
)
def read_invoice(
    invoice_number: str,
    current_user: BillingStaff,
    db: Session = Depends(get_db),
):
    return get_invoice(
        db=db,
        invoice_number=invoice_number,
    )


@router.post(
    "/invoices/{invoice_number}/payments",
    response_model=InvoiceDetailRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def add_invoice_payment(
    invoice_number: str,
    data: PaymentCreate,
    current_user: BillingStaff,
    db: Session = Depends(get_db),
):
    return record_payment(
        db=db,
        invoice_number=invoice_number,
        data=data,
        actor_user_id=current_user.id,
    )


@router.get(
    "/invoices/{invoice_number}/payments",
    response_model=list[PaymentRead],
)
def read_invoice_payments(
    invoice_number: str,
    current_user: BillingStaff,
    db: Session = Depends(get_db),
):
    return get_invoice_payments(
        db=db,
        invoice_number=invoice_number,
    )
