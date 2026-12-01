
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.auth.dependencies import (
    get_current_user,
    require_csrf,
    require_roles,
)
from app.modules.auth.schemas import UserPublic
from app.modules.pharmacy.stock.schemas import (
    SupplierCreate,
    SupplierRead,
    SupplierUpdate,
    PurchaseOrderCreate,
    PurchaseOrderRead,
    StockReceiptCreate,
    StockBatchRead,
    StockBalanceRead,
    StockAdjustmentCreate,
)
from app.modules.pharmacy.stock.service import (
    create_supplier,
    get_supplier,
    list_suppliers,
    update_supplier,
    create_purchase_order,
    get_purchase_order,
    list_purchase_orders,
    mark_purchase_order_ordered,
    receive_purchase_order_item,
    get_stock_batches,
    get_stock_balances,
    adjust_stock,
)

router = APIRouter(
    prefix="/pharmacy/stock/suppliers",
    tags=["Pharmacy - Suppliers"],
    dependencies=[Depends(get_current_user)],
)


PharmacyStaff = Annotated[
    UserPublic,
    Depends(require_roles("Admin", "Pharmacy Assistant")),
]


@router.post(
    "",
    response_model=SupplierRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_new_supplier(
    data: SupplierCreate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return create_supplier(db=db, data=data)


@router.get(
    "",
    response_model=list[SupplierRead],
)
def read_suppliers(
    current_user: PharmacyStaff,
    include_inactive: bool = Query(default=False),
    search: str | None = Query(
        default=None,
        min_length=1,
        max_length=200,
    ),
    db: Session = Depends(get_db),
):
    return list_suppliers(
        db=db,
        include_inactive=include_inactive,
        search=search,
    )


@router.get(
    "/{supplier_id}",
    response_model=SupplierRead,
)
def read_supplier(
    supplier_id: int,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return get_supplier(
        db=db,
        supplier_id=supplier_id,
    )


@router.patch(
    "/{supplier_id}",
    response_model=SupplierRead,
    dependencies=[Depends(require_csrf)],
)
def update_existing_supplier(
    supplier_id: int,
    data: SupplierUpdate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return update_supplier(
        db=db,
        supplier_id=supplier_id,
        data=data,
    )


purchase_order_router = APIRouter(
    prefix="/pharmacy/stock/purchase-orders",
    tags=["Pharmacy - Purchase Orders"],
    dependencies=[Depends(get_current_user)],
)


@purchase_order_router.post(
    "",
    response_model=PurchaseOrderRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_new_purchase_order(
    data: PurchaseOrderCreate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return create_purchase_order(
        db=db,
        data=data,
        current_user_id=current_user.id,
    )


@purchase_order_router.get(
    "",
    response_model=list[PurchaseOrderRead],
)
def read_purchase_orders(
    current_user: PharmacyStaff,
    supplier_id: int | None = Query(default=None, gt=0),
    order_status: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    return list_purchase_orders(
        db=db,
        supplier_id=supplier_id,
        order_status=order_status,
    )


@purchase_order_router.get(
    "/{purchase_order_id}",
    response_model=PurchaseOrderRead,
)
def read_purchase_order(
    purchase_order_id: int,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return get_purchase_order(
        db=db,
        purchase_order_id=purchase_order_id,
    )


@purchase_order_router.post(
    "/{purchase_order_id}/order",
    response_model=PurchaseOrderRead,
    dependencies=[Depends(require_csrf)],
)
def mark_order_as_ordered(
    purchase_order_id: int,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return mark_purchase_order_ordered(
        db=db,
        purchase_order_id=purchase_order_id,
        current_user_id=current_user.id,
    )

@purchase_order_router.post(
    "/{purchase_order_id}/items/{item_id}/receive",
    response_model=PurchaseOrderRead,
    dependencies=[Depends(require_csrf)],
)
def receive_purchase_order_stock(
    purchase_order_id: int,
    item_id: int,
    data: StockReceiptCreate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return receive_purchase_order_item(
        db=db,
        purchase_order_id=purchase_order_id,
        item_id=item_id,
        data=data,
        current_user_id=current_user.id,
    )


stock_batch_router = APIRouter(
    prefix="/pharmacy/stock",
    tags=["Pharmacy - Stock"],
    dependencies=[Depends(get_current_user)],
)


@stock_batch_router.get(
    "/batches",
    response_model=list[StockBatchRead],
)
def read_stock_batches(
    current_user: PharmacyStaff,
    medicine_id: int | None = Query(default=None, gt=0),
    include_expired: bool = Query(default=False),
    include_depleted: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    return get_stock_batches(
        db=db,
        medicine_id=medicine_id,
        include_expired=include_expired,
        include_depleted=include_depleted,
    )


@stock_batch_router.post(
    "/batches/{batch_id}/adjustments",
    response_model=StockBatchRead,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_csrf)],
)
def adjust_stock_batch(
    batch_id: int,
    data: StockAdjustmentCreate,
    current_user: PharmacyStaff,
    db: Session = Depends(get_db),
):
    return adjust_stock(
        db=db,
        batch_id=batch_id,
        data=data,
        current_user_id=current_user.id,
    )


@stock_batch_router.get(
    "/balances",
    response_model=list[StockBalanceRead],
)
def read_stock_balances(
    current_user: PharmacyStaff,
    near_expiry_days: int = Query(
        default=30,
        ge=1,
        le=365,
    ),
    db: Session = Depends(get_db),
):
    return get_stock_balances(
        db=db,
        near_expiry_days=near_expiry_days,
    )