from sqlalchemy import select, func, case, and_
from sqlalchemy.orm import Session
from datetime import date, timedelta
from app.db.models import (
    Medicine,
    PurchaseOrder,
    PurchaseOrderItem,
    Supplier,
    StockBatch,
    StockMovement,
)


def get_supplier_by_id(
    db: Session,
    supplier_id: int,
) -> Supplier | None:
    return db.scalar(
        select(Supplier).where(Supplier.id == supplier_id)
    )


def get_supplier_by_name(
    db: Session,
    name: str,
) -> Supplier | None:
    return db.scalar(
        select(Supplier).where(Supplier.name == name)
    )


def list_suppliers(
    db: Session,
    include_inactive: bool = False,
    search: str | None = None,
) -> list[Supplier]:
    statement = select(Supplier)

    if not include_inactive:
        statement = statement.where(
            Supplier.is_active.is_(True)
        )

    if search:
        search_term = f"%{search.strip()}%"
        statement = statement.where(
            Supplier.name.ilike(search_term)
            | Supplier.contact_person.ilike(search_term)
            | Supplier.phone.ilike(search_term)
            | Supplier.email.ilike(search_term)
        )

    statement = statement.order_by(Supplier.name)

    return list(db.scalars(statement).all())


def create_supplier(
    db: Session,
    supplier: Supplier,
) -> Supplier:
    db.add(supplier)
    db.flush()
    return supplier


def get_medicine_by_id(
    db: Session,
    medicine_id: int,
) -> Medicine | None:
    return db.scalar(
        select(Medicine).where(Medicine.id == medicine_id)
    )


def get_purchase_order_by_id(
    db: Session,
    purchase_order_id: int,
    for_update: bool = False,
) -> PurchaseOrder | None:
    statement = select(PurchaseOrder).where(
        PurchaseOrder.id == purchase_order_id
    )

    if for_update:
        statement = statement.with_for_update()

    return db.scalar(statement)


def get_purchase_order_by_number(
    db: Session,
    order_number: str,
    for_update: bool = False,
) -> PurchaseOrder | None:
    statement = select(PurchaseOrder).where(
        PurchaseOrder.order_number == order_number
    )

    if for_update:
        statement = statement.with_for_update()

    return db.scalar(statement)


def get_purchase_order_item_by_id(
    db: Session,
    item_id: int,
    purchase_order_id: int | None = None,
    for_update: bool = False,
) -> PurchaseOrderItem | None:
    statement = select(PurchaseOrderItem).where(
        PurchaseOrderItem.id == item_id
    )

    if purchase_order_id is not None:
        statement = statement.where(
            PurchaseOrderItem.purchase_order_id == purchase_order_id
        )

    if for_update:
        statement = statement.with_for_update()

    return db.scalar(statement)


def list_purchase_order_items(
    db: Session,
    purchase_order_id: int,
) -> list[PurchaseOrderItem]:
    statement = (
        select(PurchaseOrderItem)
        .where(
            PurchaseOrderItem.purchase_order_id == purchase_order_id
        )
        .order_by(PurchaseOrderItem.id)
    )

    return list(db.scalars(statement).all())


def list_purchase_orders(
    db: Session,
    supplier_id: int | None = None,
    status: str | None = None,
) -> list[PurchaseOrder]:
    statement = select(PurchaseOrder)

    if supplier_id is not None:
        statement = statement.where(
            PurchaseOrder.supplier_id == supplier_id
        )

    if status is not None:
        statement = statement.where(
            PurchaseOrder.status == status
        )

    statement = statement.order_by(
        PurchaseOrder.created_at.desc(),
        PurchaseOrder.id.desc(),
    )

    return list(db.scalars(statement).all())


def create_purchase_order(
    db: Session,
    purchase_order: PurchaseOrder,
) -> PurchaseOrder:
    db.add(purchase_order)
    db.flush()
    return purchase_order


def create_purchase_order_item(
    db: Session,
    item: PurchaseOrderItem,
) -> PurchaseOrderItem:
    db.add(item)
    db.flush()
    return item


def get_stock_batch_by_medicine_batch(
    db: Session,
    medicine_id: int,
    batch_number: str,
) -> StockBatch | None:
    return db.scalar(
        select(StockBatch).where(
            StockBatch.medicine_id == medicine_id,
            StockBatch.batch_number == batch_number,
        )
    )


def create_stock_batch(
    db: Session,
    stock_batch: StockBatch,
) -> StockBatch:
    db.add(stock_batch)
    db.flush()
    return stock_batch


def create_stock_movement(
    db: Session,
    movement: StockMovement,
) -> StockMovement:
    db.add(movement)
    db.flush()
    return movement

def list_stock_batches(
    db: Session,
    medicine_id: int | None = None,
    include_expired: bool = False,
    include_depleted: bool = False,
) -> list[StockBatch]:
    statement = select(StockBatch)

    if medicine_id is not None:
        statement = statement.where(
            StockBatch.medicine_id == medicine_id
        )

    if not include_expired:
        statement = statement.where(
            StockBatch.expiry_date > date.today()
        )

    if not include_depleted:
        statement = statement.where(
            StockBatch.available_quantity > 0
        )

    statement = statement.order_by(
        StockBatch.expiry_date.asc(),
        StockBatch.id.asc(),
    )

    return list(db.scalars(statement).all())

def get_stock_balance_rows(
    db: Session,
    near_expiry_days: int = 30,
):
    today = date.today()
    near_expiry_limit = today + timedelta(days=near_expiry_days)

    usable_stock = func.coalesce(
        func.sum(
            case(
                (
                    StockBatch.expiry_date > today,
                    StockBatch.available_quantity,
                ),
                else_=0,
            )
        ),
        0,
    ).label("usable_stock")

    expired_stock = func.coalesce(
        func.sum(
            case(
                (
                    StockBatch.expiry_date <= today,
                    StockBatch.available_quantity,
                ),
                else_=0,
            )
        ),
        0,
    ).label("expired_stock")

    near_expiry_stock = func.coalesce(
        func.sum(
            case(
                (
                    and_(
                        StockBatch.expiry_date > today,
                        StockBatch.expiry_date <= near_expiry_limit,
                    ),
                    StockBatch.available_quantity,
                ),
                else_=0,
            )
        ),
        0,
    ).label("near_expiry_stock")

    available_batch_count = func.count(
        case(
            (
                and_(
                    StockBatch.expiry_date > today,
                    StockBatch.available_quantity > 0,
                ),
                StockBatch.id,
            ),
            else_=None,
        )
    ).label("available_batch_count")

    statement = (
        select(
            Medicine.id.label("medicine_id"),
            Medicine.medicine_code,
            Medicine.generic_name,
            Medicine.brand_name,
            Medicine.strength,
            Medicine.unit_of_measure,
            Medicine.reorder_level,
            usable_stock,
            expired_stock,
            near_expiry_stock,
            available_batch_count,
        )
        .outerjoin(
            StockBatch,
            StockBatch.medicine_id == Medicine.id,
        )
        .where(Medicine.is_active.is_(True))
        .group_by(
            Medicine.id,
            Medicine.medicine_code,
            Medicine.generic_name,
            Medicine.brand_name,
            Medicine.strength,
            Medicine.unit_of_measure,
            Medicine.reorder_level,
        )
        .order_by(
            Medicine.generic_name.asc(),
            Medicine.id.asc(),
        )
    )

    return db.execute(statement).mappings().all()


def get_stock_batch_by_id(
    db: Session,
    batch_id: int,
    for_update: bool = False,
) -> StockBatch | None:
    statement = select(StockBatch).where(
        StockBatch.id == batch_id
    )

    if for_update:
        statement = (
            statement
            .with_for_update()
            .execution_options(populate_existing=True)
        )

    return db.scalar(statement)
