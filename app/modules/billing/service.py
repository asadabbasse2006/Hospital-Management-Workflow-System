
from decimal import Decimal,ROUND_HALF_UP

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import (
    DoctorProfile,
    Invoice,
    InvoiceItem,
    Payment,
    User,
)
from app.modules.audit import service as audit
from app.modules.billing.repository import (
    get_invoice_by_number,
    get_invoice_by_visit_id,
    get_visit_with_lock,
    next_invoice_number,
)
from app.modules.billing.schemas import (
    InvoiceCreate,
    InvoiceDetailRead,
    InvoiceItemRead,
    InvoiceRead,
    PaymentCreate,
    PaymentRead,
)


ZERO = Decimal("0.00")
CENT = Decimal("0.01")


def _round_currency(amount: Decimal) -> Decimal:
    return amount.quantize(CENT, rounding=ROUND_HALF_UP)


def _get_amount_paid(db: Session, invoice_id: int) -> Decimal:
    """Calculate the total amount received for an invoice."""
    amount = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.invoice_id == invoice_id
        )
    )

    return _round_currency(Decimal(amount))


def _get_invoice_items(
    db: Session,
    invoice_id: int,
) -> list[InvoiceItem]:
    """Retrieve invoice items in insertion order."""
    statement = (
        select(InvoiceItem)
        .where(InvoiceItem.invoice_id == invoice_id)
        .order_by(InvoiceItem.id.asc())
    )
    return list(db.scalars(statement).all())


def _get_invoice_payments(
    db: Session,
    invoice_id: int,
) -> list[Payment]:
    """Retrieve payment history in chronological order."""
    statement = (
        select(Payment)
        .where(Payment.invoice_id == invoice_id)
        .order_by(Payment.created_at.asc(), Payment.id.asc())
    )
    return list(db.scalars(statement).all())


def _build_invoice_response(
    db: Session,
    invoice: Invoice,
    *,
    include_payments: bool = False,
) -> InvoiceRead | InvoiceDetailRead:
    """Build an invoice response with calculated payment information."""
    amount_paid = _get_amount_paid(db, invoice.id)
    outstanding_balance = _round_currency(
        invoice.total_amount - amount_paid
    )

    items = [
        InvoiceItemRead.model_validate(item)
        for item in _get_invoice_items(db, invoice.id)
    ]

    data = {
        "id": invoice.id,
        "invoice_number": invoice.invoice_number,
        "visit_id": invoice.visit_id,
        "patient_id": invoice.patient_id,
        "created_by_user_id": invoice.created_by_user_id,
        "subtotal": invoice.subtotal,
        "discount_amount": invoice.discount_amount,
        "total_amount": invoice.total_amount,
        "amount_paid": amount_paid,
        "outstanding_balance": outstanding_balance,
        "status": invoice.status,
        "notes": invoice.notes,
        "items": items,
        "created_at": invoice.created_at,
        "updated_at": invoice.updated_at,
    }

    if include_payments:
        data["payments"] = [
            PaymentRead.model_validate(payment)
            for payment in _get_invoice_payments(db, invoice.id)
        ]
        return InvoiceDetailRead.model_validate(data)

    return InvoiceRead.model_validate(data)


def create_invoice(
    db: Session,
    data: InvoiceCreate,
    actor_user_id: int,
) -> InvoiceRead:
    """Create one invoice for a visit, including its consultation fee."""
    try:
        visit = get_visit_with_lock(db, data.visit_business_id)

        if visit is None:
            raise HTTPException(
                status_code=404,
                detail="Visit not found.",
            )

        existing_invoice = get_invoice_by_visit_id(db, visit.id)

        if existing_invoice is not None:
            raise HTTPException(
                status_code=409,
                detail="An invoice already exists for this visit.",
            )

        doctor_profile = db.scalar(
            select(DoctorProfile).where(
                DoctorProfile.user_id == visit.doctor_id
            )
        )

        if doctor_profile is None:
            raise HTTPException(
                status_code=409,
                detail="The assigned doctor has no configured consultation fee.",
            )

        consultation_fee = (
            data.consultation_fee_override
            if data.consultation_fee_override is not None
            else doctor_profile.consultation_fee
        )

        consultation_fee = _round_currency(
            Decimal(consultation_fee)
        )

        item_data = [
            {
                "description": "Doctor consultation fee",
                "quantity": Decimal("1.00"),
                "unit_price": consultation_fee,
            }
        ]

        item_data.extend(
            {
                "description": item.description,
                "quantity": item.quantity,
                "unit_price": item.unit_price,
            }
            for item in data.items
        )

        line_totals = [
            _round_currency(
                item["quantity"] * item["unit_price"]
            )
            for item in item_data
        ]

        subtotal = sum(line_totals, ZERO)

        discount_amount = data.discount_amount

        if discount_amount > subtotal:
            raise HTTPException(
                status_code=422,
                detail="Discount cannot exceed the invoice subtotal.",
            )

        total_amount = (subtotal - discount_amount).quantize(
            Decimal("0.01")
        )

        invoice = Invoice(
            invoice_number=next_invoice_number(db),
            visit_id=visit.id,
            patient_id=visit.patient_id,
            created_by_user_id=actor_user_id,
            subtotal=subtotal,
            discount_amount=discount_amount,
            total_amount=total_amount,
            status="Unpaid",
            notes=data.notes,
        )

        db.add(invoice)
        db.flush()

        for item, line_total in zip(item_data, line_totals):
            db.add(
                InvoiceItem(
                    invoice_id=invoice.id,
                    description=item["description"],
                    quantity=item["quantity"],
                    unit_price=item["unit_price"],
                    line_total=line_total,
                )
            )

        db.flush()

        actor = db.get(User, actor_user_id)

        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        audit.record(
            db,
            action=audit.BILLING_INVOICE_CREATED,
            actor=actor,
            entity_type="invoice",
            entity_id=str(invoice.id),
            details={
                "invoice_number": invoice.invoice_number,
                "visit_id": visit.visit_id,
                "status": invoice.status,
            },
        )

        result = _build_invoice_response(db, invoice)

        db.commit()
        return result

    except HTTPException:
        db.rollback()
        raise

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                "A database constraint conflicted while creating the invoice. "
                "Check whether an invoice already exists for this visit."
            ),
        ) from exc

    except Exception:
        db.rollback()
        raise


def get_invoice(
    db: Session,
    invoice_number: str,
) -> InvoiceDetailRead:
    """Retrieve an invoice with its items and payment history."""
    invoice = get_invoice_by_number(db, invoice_number)

    if invoice is None:
        raise HTTPException(
            status_code=404,
            detail="Invoice not found.",
        )

    return _build_invoice_response(
        db,
        invoice,
        include_payments=True,
    )


def list_invoices(
    db: Session,
    *,
    status: str | None = None,
    patient_id: int | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[InvoiceRead]:
    """List invoices with optional status and patient filters."""
    statement = select(Invoice)

    if status is not None:
        statement = statement.where(Invoice.status == status)

    if patient_id is not None:
        statement = statement.where(Invoice.patient_id == patient_id)

    statement = (
        statement
        .order_by(Invoice.created_at.desc(), Invoice.id.desc())
        .limit(limit)
        .offset(offset)
    )

    invoices = db.scalars(statement).all()

    return [
        _build_invoice_response(db, invoice)
        for invoice in invoices
    ]


def record_payment(
    db: Session,
    invoice_number: str,
    data: PaymentCreate,
    actor_user_id: int,
) -> InvoiceDetailRead:
    """Record a payment while preventing concurrent overpayments."""
    try:
        invoice = get_invoice_by_number(
            db,
            invoice_number,
            for_update=True,
        )

        if invoice is None:
            raise HTTPException(
                status_code=404,
                detail="Invoice not found.",
            )

        if invoice.status == "Cancelled":
            raise HTTPException(
                status_code=409,
                detail="Payments cannot be recorded against a cancelled invoice.",
            )
            
        previous_status = invoice.status

        amount_paid = _get_amount_paid(db, invoice.id)
        outstanding_balance = invoice.total_amount - amount_paid

        if data.amount > outstanding_balance:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Payment exceeds the outstanding balance of "
                    f"{outstanding_balance:.2f}."
                ),
            )

        payment = Payment(
            invoice_id=invoice.id,
            received_by_user_id=actor_user_id,
            amount=data.amount,
            payment_method=data.payment_method,
            reference_number=data.reference_number,
            notes=data.notes,
        )

        db.add(payment)

        new_amount_paid = amount_paid + data.amount

        if new_amount_paid == invoice.total_amount:
            invoice.status = "Paid"
        else:
            invoice.status = "Partially Paid"

        db.flush()

        actor = db.get(User, actor_user_id)

        if actor is None:
            raise HTTPException(
                status_code=401,
                detail="The authenticated user no longer exists.",
            )

        audit.record(
            db,
            action=audit.BILLING_PAYMENT_RECEIVED,
            actor=actor,
            entity_type="invoice",
            entity_id=str(invoice.id),
            details={
                "invoice_number": invoice.invoice_number,
                "payment_id": payment.id,
                "payment_method": payment.payment_method,
                "from_status": previous_status,
                "to_status": invoice.status,
            },
        )

        result = _build_invoice_response(
            db,
            invoice,
            include_payments=True,
        )

        db.commit()
        return result

    except HTTPException:
        db.rollback()
        raise

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A database constraint conflicted while recording the payment.",
        ) from exc

    except Exception:
        db.rollback()
        raise


def get_invoice_payments(
    db: Session,
    invoice_number: str,
) -> list[PaymentRead]:
    """Retrieve all payments associated with an invoice."""
    invoice = get_invoice_by_number(db, invoice_number)

    if invoice is None:
        raise HTTPException(
            status_code=404,
            detail="Invoice not found.",
        )

    return [
        PaymentRead.model_validate(payment)
        for payment in _get_invoice_payments(db, invoice.id)
    ]
