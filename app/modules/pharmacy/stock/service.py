import uuid

from datetime import date

from fastapi import HTTPException, status

from sqlalchemy.exc import IntegrityError

from sqlalchemy.orm import Session

from decimal import Decimal

from app.db.models import (

    Medicine,

    PurchaseOrder,

    PurchaseOrderItem,

    Supplier,

    StockBatch,

    StockMovement,

    User,

)

from app.modules.audit import service as audit

from app.modules.pharmacy.stock import repository

from app.modules.pharmacy.stock.repository import (

    get_stock_batch_by_medicine_batch,

    get_stock_batch_by_id,

    create_stock_batch,

    create_stock_movement,

    get_purchase_order_by_id,

    get_purchase_order_item_by_id,

    list_purchase_order_items,

    list_stock_batches,

    get_stock_balance_rows,

)

from app.modules.pharmacy.stock.schemas import (

    PurchaseOrderCreate,

    PurchaseOrderRead,

    SupplierCreate,

    SupplierUpdate,

    StockReceiptCreate,

    StockBatchRead,

    StockBalanceRead,

    StockAdjustmentCreate,

)

def _save_record(db: Session, record: Supplier) -> Supplier:

    try:

        db.commit()

        db.refresh(record)

        return record

    except IntegrityError:

        db.rollback()

        raise HTTPException(

            status_code=status.HTTP_409_CONFLICT,

            detail="A supplier with the supplied unique value already exists.",

        )

def create_supplier(

    db: Session,

    data: SupplierCreate,

) -> Supplier:

    name = data.name.strip()

    if not name:

        raise HTTPException(

            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,

            detail="Supplier name cannot be empty.",

        )

    if repository.get_supplier_by_name(db, name):

        raise HTTPException(

            status_code=status.HTTP_409_CONFLICT,

            detail="Supplier already exists.",

        )

    supplier = Supplier(

        name=name,

        contact_person=data.contact_person,

        phone=data.phone,

        email=str(data.email) if data.email else None,

        address=data.address,

    )

    repository.create_supplier(db, supplier)

    return _save_record(db, supplier)

def list_suppliers(

    db: Session,

    include_inactive: bool = False,

    search: str | None = None,

) -> list[Supplier]:

    return repository.list_suppliers(

        db=db,

        include_inactive=include_inactive,

        search=search,

    )

def get_supplier(

    db: Session,

    supplier_id: int,

) -> Supplier:

    supplier = repository.get_supplier_by_id(db, supplier_id)

    if supplier is None:

        raise HTTPException(

            status_code=status.HTTP_404_NOT_FOUND,

            detail="Supplier not found.",

        )

    return supplier

def update_supplier(

    db: Session,

    supplier_id: int,

    data: SupplierUpdate,

) -> Supplier:

    supplier = get_supplier(db, supplier_id)

    updates = data.model_dump(exclude_unset=True)

    nullable_fields = {

        "contact_person",

        "phone",

        "email",

        "address",

    }

    for field, value in updates.items():

        if value is None and field not in nullable_fields:

            raise HTTPException(

                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,

                detail=f"{field} cannot be null.",

            )

    if "name" in updates:

        updates["name"] = updates["name"].strip()

        if not updates["name"]:

            raise HTTPException(

                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,

                detail="Supplier name cannot be empty.",

            )

        existing = repository.get_supplier_by_name(

            db, updates["name"]

        )

        if existing and existing.id != supplier.id:

            raise HTTPException(

                status_code=status.HTTP_409_CONFLICT,

                detail="Supplier name already exists.",

            )

    if "email" in updates and updates["email"] is not None:

        updates["email"] = str(updates["email"])

    for field, value in updates.items():

        setattr(supplier, field, value)

    return _save_record(db, supplier)

def _purchase_order_response(

    db: Session,

    purchase_order: PurchaseOrder,

) -> PurchaseOrderRead:

    items = list_purchase_order_items(

        db,

        purchase_order.id,

    )

    return PurchaseOrderRead(

        id=purchase_order.id,

        order_number=purchase_order.order_number,

        supplier_id=purchase_order.supplier_id,

        created_by_user_id=purchase_order.created_by_user_id,

        status=purchase_order.status,

        expected_delivery_date=purchase_order.expected_delivery_date,

        notes=purchase_order.notes,

        created_at=purchase_order.created_at,

        updated_at=purchase_order.updated_at,

        items=items,

    )

def create_purchase_order(

    db: Session,

    data: PurchaseOrderCreate,

    current_user_id: int,

) -> PurchaseOrderRead:

    supplier = repository.get_supplier_by_id(

        db,

        data.supplier_id,

    )

    if supplier is None or not supplier.is_active:

        raise HTTPException(

            status_code=status.HTTP_400_BAD_REQUEST,

            detail="Supplier does not exist or is inactive.",

        )

    medicines: dict[int, Medicine] = {}

    for item_data in data.items:

        medicine = repository.get_medicine_by_id(

            db,

            item_data.medicine_id,

        )

        if medicine is None or not medicine.is_active:

            raise HTTPException(

                status_code=status.HTTP_400_BAD_REQUEST,

                detail=(

                    f"Medicine ID {item_data.medicine_id} "

                    "does not exist or is inactive."

                ),

            )

        medicines[item_data.medicine_id] = medicine

    actor = db.get(User, current_user_id)

    if actor is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="The authenticated user no longer exists.",
        )

    order_number = (

        f"PO-{uuid.uuid4().hex[:12].upper()}"

    )

    purchase_order = PurchaseOrder(

        order_number=order_number,

        supplier_id=data.supplier_id,

        created_by_user_id=current_user_id,

        status="Draft",

        expected_delivery_date=data.expected_delivery_date,

        notes=data.notes,

    )

    try:

        repository.create_purchase_order(

            db,

            purchase_order,

        )

        for item_data in data.items:

            item = PurchaseOrderItem(

                purchase_order_id=purchase_order.id,

                medicine_id=item_data.medicine_id,

                quantity_ordered=item_data.quantity_ordered,

                quantity_received=0,

                unit_cost=item_data.unit_cost,

            )

            repository.create_purchase_order_item(

                db,

                item,

            )

        audit.record(

            db,

            action=audit.PHARMACY_PURCHASE_ORDER_CREATED,

            actor=actor,

            entity_type="purchase_order",

            entity_id=str(purchase_order.id),

            details={

                "order_number": purchase_order.order_number,

                "supplier_id": purchase_order.supplier_id,

                "status": purchase_order.status,

                "item_count": len(data.items),

            },

        )

    except IntegrityError:

        db.rollback()

        raise HTTPException(

            status_code=status.HTTP_409_CONFLICT,

            detail="Unable to create purchase order due to a data conflict.",

        )

    except Exception:

        db.rollback()

        raise

    db.commit()

    db.refresh(purchase_order)

    return _purchase_order_response(db, purchase_order)

def get_purchase_order(

    db: Session,

    purchase_order_id: int,

) -> PurchaseOrderRead:

    purchase_order = repository.get_purchase_order_by_id(

        db,

        purchase_order_id,

    )

    if purchase_order is None:

        raise HTTPException(

            status_code=status.HTTP_404_NOT_FOUND,

            detail="Purchase order not found.",

        )

    return _purchase_order_response(db, purchase_order)

def list_purchase_orders(

    db: Session,

    supplier_id: int | None = None,

    order_status: str | None = None,

) -> list[PurchaseOrderRead]:

    orders = repository.list_purchase_orders(

        db,

        supplier_id=supplier_id,

        status=order_status,

    )

    return [

        _purchase_order_response(db, order)

        for order in orders

    ]

def mark_purchase_order_ordered(

    db: Session,

    purchase_order_id: int,

    current_user_id: int,

) -> PurchaseOrderRead:

    purchase_order = repository.get_purchase_order_by_id(

        db,

        purchase_order_id,

        for_update=True,

    )

    if purchase_order is None:

        raise HTTPException(

            status_code=status.HTTP_404_NOT_FOUND,

            detail="Purchase order not found.",

        )

    if purchase_order.status != "Draft":

        raise HTTPException(

            status_code=status.HTTP_409_CONFLICT,

            detail="Only Draft purchase orders can be marked Ordered.",

        )

    actor = db.get(User, current_user_id)

    if actor is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="The authenticated user no longer exists.",
        )

    try:

        purchase_order.status = "Ordered"

        audit.record(

            db,

            action=audit.PHARMACY_PURCHASE_ORDER_ORDERED,

            actor=actor,

            entity_type="purchase_order",

            entity_id=str(purchase_order.id),

            details={

                "order_number": purchase_order.order_number,

                "from_status": "Draft",

                "to_status": "Ordered",

            },

        )

        db.commit()

        db.refresh(purchase_order)

    except IntegrityError:

        db.rollback()

        raise HTTPException(

            status_code=status.HTTP_409_CONFLICT,

            detail="Unable to update purchase order.",

        )

    except Exception:

        db.rollback()

        raise

    return _purchase_order_response(db, purchase_order)

def receive_purchase_order_item(

    db: Session,

    purchase_order_id: int,

    item_id: int,

    data: StockReceiptCreate,

    current_user_id: int,

) -> PurchaseOrderRead:

    try:

        # Lock the purchase order first to serialize receipts
        # belonging to the same order.
        purchase_order = get_purchase_order_by_id(

            db,

            purchase_order_id,

            for_update=True,

        )

        if not purchase_order:

            raise HTTPException(

                status_code=status.HTTP_404_NOT_FOUND,

                detail="Purchase order not found.",

            )

        if purchase_order.status not in ("Ordered", "Partially Received"):

            raise HTTPException(

                status_code=status.HTTP_400_BAD_REQUEST,

                detail="This purchase order cannot receive stock.",

            )

        # Lock the specific purchase-order item.
        item = get_purchase_order_item_by_id(

            db,

            item_id,

            purchase_order_id=purchase_order_id,

            for_update=True,

        )

        if not item:

            raise HTTPException(

                status_code=status.HTTP_404_NOT_FOUND,

                detail="Purchase order item not found.",

            )

        if data.expiry_date <= date.today():

            raise HTTPException(

                status_code=status.HTTP_400_BAD_REQUEST,

                detail="Cannot receive an expired batch.",

            )

        remaining_quantity = (

            item.quantity_ordered - item.quantity_received

        )

        if remaining_quantity <= 0:

            raise HTTPException(

                status_code=status.HTTP_400_BAD_REQUEST,

                detail="This purchase-order item has already been fully received.",

            )

        if data.received_quantity > remaining_quantity:

            raise HTTPException(

                status_code=status.HTTP_400_BAD_REQUEST,

                detail=f"Received quantity exceeds the remaining quantity of {remaining_quantity}.",

            )

        existing_batch = get_stock_batch_by_medicine_batch(

            db,

            item.medicine_id,

            data.batch_number,

        )

        if existing_batch:

            raise HTTPException(

                status_code=status.HTTP_409_CONFLICT,

                detail="This batch number already exists for the medicine.",

            )

        purchase_cost = (

            data.purchase_cost

            if data.purchase_cost is not None

            else item.unit_cost

        )

        # Create the stock batch.
        stock_batch = StockBatch(

            medicine_id=item.medicine_id,

            purchase_order_item_id=item.id,

            batch_number=data.batch_number,

            expiry_date=data.expiry_date,

            received_quantity=data.received_quantity,

            available_quantity=data.received_quantity,

            purchase_cost=purchase_cost,

            received_by_user_id=current_user_id,

        )

        create_stock_batch(db, stock_batch)

        # Create the corresponding audit movement.
        movement = StockMovement(

            stock_batch_id=stock_batch.id,

            movement_type="Receipt",

            quantity_change=data.received_quantity,

            performed_by_user_id=current_user_id,

            reference_number=purchase_order.order_number,

            notes=data.notes,

        )

        create_stock_movement(db, movement)

        # Update the purchase-order item.
        item.quantity_received += data.received_quantity

        db.flush()

        # Determine whether the order is partially or fully received.
        order_items = list_purchase_order_items(

            db,

            purchase_order_id,

        )

        all_items_received = all(

            order_item.quantity_received >= order_item.quantity_ordered

            for order_item in order_items

        )

        # Update the purchase-order status.
        purchase_order.status = (

            "Received" if all_items_received

            else "Partially Received"

        )

        db.flush()

        actor = db.get(User, current_user_id)

        if actor is None:

            raise HTTPException(

                status_code=status.HTTP_401_UNAUTHORIZED,

                detail="The authenticated user no longer exists.",

            )

        # Record the receipt in the central audit log.
        audit.record(

            db,

            action=audit.PHARMACY_STOCK_RECEIVED,

            actor=actor,

            entity_type="stock_batch",

            entity_id=str(stock_batch.id),

            details={

                "batch_number": stock_batch.batch_number,

                "medicine_id": stock_batch.medicine_id,

                "purchase_order_id": purchase_order.id,

                "order_number": purchase_order.order_number,

                "received_quantity": str(data.received_quantity),

                "purchase_order_status": purchase_order.status,

            },

        )

        # Commit the receipt, movement, order status, and audit together.
        db.commit()

        db.refresh(purchase_order)

        return _purchase_order_response(db, purchase_order)

    except IntegrityError:

        db.rollback()

        raise HTTPException(

            status_code=status.HTTP_409_CONFLICT,

            detail="Stock receipt could not be completed because of a data conflict.",

        )

    except Exception:

        db.rollback()

        raise

def get_stock_batches(

    db: Session,

    medicine_id: int | None = None,

    include_expired: bool = False,

    include_depleted: bool = False,

) -> list[StockBatchRead]:

    if medicine_id is not None:

        medicine = repository.get_medicine_by_id(

            db,

            medicine_id,

        )

        if medicine is None:

            raise HTTPException(

                status_code=status.HTTP_404_NOT_FOUND,

                detail="Medicine not found.",

            )

    batches = list_stock_batches(

        db=db,

        medicine_id=medicine_id,

        include_expired=include_expired,

        include_depleted=include_depleted,

    )

    return [

        StockBatchRead.model_validate(batch)

        for batch in batches

    ]

def adjust_stock(

    db: Session,

    batch_id: int,

    data: StockAdjustmentCreate,

    current_user_id: int,

) -> StockBatchRead:

    try:

        # Lock the batch to prevent concurrent stock adjustments.
        stock_batch = get_stock_batch_by_id(

            db,

            batch_id,

            for_update=True,

        )

        if stock_batch is None:

            raise HTTPException(

                status_code=status.HTTP_404_NOT_FOUND,

                detail="Stock batch not found.",

            )

        quantity_change = data.quantity_change

        # Positive adjustments must not add stock to expired batches.
        if (

            quantity_change > Decimal("0")

            and stock_batch.expiry_date <= date.today()

        ):

            raise HTTPException(

                status_code=status.HTTP_400_BAD_REQUEST,

                detail="Cannot add stock to an expired batch.",

            )

        new_quantity = (

            stock_batch.available_quantity + quantity_change

        )

        # Never allow the available stock to become negative.
        if new_quantity < Decimal("0"):

            raise HTTPException(

                status_code=status.HTTP_400_BAD_REQUEST,

                detail=(

                    "Insufficient stock for this adjustment. "

                    f"Available quantity: {stock_batch.available_quantity}."

                ),

            )

        # Update available stock.
        stock_batch.available_quantity = new_quantity

        actor = db.get(User, current_user_id)

        if actor is None:

            raise HTTPException(

                status_code=status.HTTP_401_UNAUTHORIZED,

                detail="The authenticated user no longer exists.",

            )

        # Create the stock movement.
        movement = StockMovement(

            stock_batch_id=stock_batch.id,

            movement_type="Adjustment",

            quantity_change=quantity_change,

            performed_by_user_id=current_user_id,

            reference_number=data.reference_number,

            notes=data.notes,

        )

        create_stock_movement(db, movement)

        # Record the central audit event in the same transaction.
        audit.record(

            db,

            action=audit.PHARMACY_STOCK_ADJUSTED,

            actor=actor,

            entity_type="stock_batch",

            entity_id=str(stock_batch.id),

            details={

                "batch_number": stock_batch.batch_number,

                "medicine_id": stock_batch.medicine_id,

                "quantity_change": str(quantity_change),

                "resulting_quantity": str(new_quantity),

                "movement_type": "Adjustment",

            },

        )

        # Commit stock, movement, and audit record atomically.
        db.commit()

        db.refresh(stock_batch)

        return StockBatchRead.model_validate(stock_batch)

    except HTTPException:

        raise

    except IntegrityError:

        db.rollback()

        raise HTTPException(

            status_code=status.HTTP_409_CONFLICT,

            detail="Stock adjustment could not be completed.",

        )

    except Exception:

        db.rollback()

        raise

def get_stock_balances(

    db: Session,

    near_expiry_days: int = 30,

) -> list[StockBalanceRead]:

    rows = get_stock_balance_rows(

        db=db,

        near_expiry_days=near_expiry_days,

    )

    balances = []

    for row in rows:

        usable_stock = row["usable_stock"] or Decimal("0")

        expired_stock = row["expired_stock"] or Decimal("0")

        balances.append(

            StockBalanceRead(

                medicine_id=row["medicine_id"],

                medicine_code=row["medicine_code"],

                generic_name=row["generic_name"],

                brand_name=row["brand_name"],

                strength=row["strength"],

                unit_of_measure=row["unit_of_measure"],

                reorder_level=row["reorder_level"],

                usable_stock=usable_stock,

                expired_stock=expired_stock,

                near_expiry_stock=(

                    row["near_expiry_stock"] or Decimal("0")

                ),

                available_batch_count=row["available_batch_count"],

                is_low_stock=(

                    usable_stock <= Decimal(row["reorder_level"])

                ),

            )

        )

    return balances
