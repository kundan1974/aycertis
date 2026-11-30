"""
Domain services for inventory, procurement, sales, stock control, and audit logging.

All multi-record stock and order mutations live here inside atomic DB transactions
with row-level locking (`select_for_update`) to prevent overselling and partial writes.
"""

from collections import defaultdict
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import (
    AuditLog,
    Batch,
    InventoryTransaction,
    PurchaseOrder,
    PurchaseOrderItem,
    SaleOrder,
    SaleOrderItem,
)


def _json_safe(value):
    """Convert model field values into JSON-serializable primitives for AuditLog."""
    if isinstance(value, Decimal):
        return str(value)
    if hasattr(value, 'isoformat'):
        return value.isoformat()
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(v) for v in value]
    return value


def snapshot_instance(instance, fields):
    """Build a JSON-safe snapshot dict of selected attributes on a model instance."""
    return {field: _json_safe(getattr(instance, field, None)) for field in fields}


def log_audit(user, action, instance, before_state=None, after_state=None, remarks=""):
    """Create an immutable AuditLog entry for compliance traceability."""
    AuditLog.objects.create(
        user=user if getattr(user, 'is_authenticated', False) else None,
        action=action,
        model_name=instance.__class__.__name__,
        object_id=instance.pk,
        before_state=_json_safe(before_state) if before_state is not None else None,
        after_state=_json_safe(after_state) if after_state is not None else None,
        remarks=remarks,
    )


def compute_items_total(items_data) -> Decimal:
    """Compute order total_amount authoritatively from line items."""
    total = Decimal('0.00')
    for item in items_data:
        qty = Decimal(str(item['quantity']))
        price = Decimal(str(item['unit_price']))
        total += qty * price
    return total.quantize(Decimal('0.01'))


# --- Purchase Orders ---

PO_AUDIT_FIELDS = ('manufacturer_id', 'order_date', 'total_amount', 'status', 'payment_due_date', 'payment_status', 'remarks')


@transaction.atomic
def create_purchase_order(*, user, validated_order_data, validated_items):
    """Atomically create a PurchaseOrder with nested PurchaseOrderItems."""
    if not validated_items:
        raise ValidationError({'items': 'At least one purchase order item is required.'})

    if validated_order_data.get('status') == 'received':
        raise ValidationError({'status': 'Use the receive endpoint to mark a purchase order as received with batch details.'})

    total_amount = compute_items_total(validated_items)
    validated_order_data = {**validated_order_data, 'total_amount': total_amount}

    po = PurchaseOrder.objects.create(created_by=user, **validated_order_data)
    for item in validated_items:
        PurchaseOrderItem.objects.create(
            purchase_order=po,
            product=item['product'],
            quantity=item['quantity'],
            unit_price=item['unit_price'],
        )

    log_audit(
        user=user,
        action='create',
        instance=po,
        after_state={
            **snapshot_instance(po, PO_AUDIT_FIELDS),
            'item_count': len(validated_items),
        },
        remarks=f'Created PO-{po.id}',
    )
    return po


@transaction.atomic
def update_purchase_order(*, user, po, validated_order_data, validated_items=None):
    """Atomically update a PurchaseOrder and optionally replace its line items."""
    po = PurchaseOrder.objects.select_for_update().get(pk=po.pk)
    before = snapshot_instance(po, PO_AUDIT_FIELDS)

    new_status = validated_order_data.get('status', po.status)
    if new_status == 'received' and po.status != 'received':
        raise ValidationError({'status': 'Use the receive endpoint to receive a purchase order with batch details.'})

    if validated_items is not None:
        if po.status in ('received', 'cancelled'):
            raise ValidationError({'items': f'Cannot modify items on a {po.status} purchase order.'})
        if not validated_items:
            raise ValidationError({'items': 'At least one purchase order item is required.'})

        po.items.all().delete()
        for item in validated_items:
            PurchaseOrderItem.objects.create(
                purchase_order=po,
                product=item['product'],
                quantity=item['quantity'],
                unit_price=item['unit_price'],
            )
        validated_order_data['total_amount'] = compute_items_total(validated_items)
    else:
        # Keep authoritative total based on existing items
        existing_items = list(po.items.values('quantity', 'unit_price'))
        if existing_items:
            validated_order_data['total_amount'] = compute_items_total(existing_items)

    for attr, value in validated_order_data.items():
        setattr(po, attr, value)
    po.save()

    log_audit(
        user=user,
        action='update',
        instance=po,
        before_state=before,
        after_state=snapshot_instance(po, PO_AUDIT_FIELDS),
        remarks=f'Updated PO-{po.id}',
    )
    return po


@transaction.atomic
def receive_purchase_order(*, user, po, validated_items_data):
    """
    Atomically receive a PurchaseOrder, creating validated Batch records and
    IN InventoryTransactions, then marking the PO as received.
    """
    po = PurchaseOrder.objects.select_for_update().get(pk=po.pk)
    if po.status == 'received':
        raise ValidationError({'detail': 'Purchase order already received.'})
    if po.status == 'cancelled':
        raise ValidationError({'detail': 'Cannot receive a cancelled purchase order.'})

    if not validated_items_data:
        raise ValidationError({'items': 'At least one received item with batch details is required.'})

    today = timezone.localdate()
    po_items_by_id = {item.id: item for item in po.items.select_related('product')}
    before = snapshot_instance(po, PO_AUDIT_FIELDS)
    created_batches = []

    for item_entry in validated_items_data:
        poi_id = item_entry['purchase_order_item_id']
        poi = po_items_by_id.get(poi_id)
        if not poi:
            raise ValidationError({'items': f'PurchaseOrderItem {poi_id} does not belong to PO-{po.id}.'})

        batches = item_entry.get('batches', [])
        if not batches:
            raise ValidationError({'items': f'At least one batch is required for item {poi.product.name}.'})

        for batch_data in batches:
            mfg_date = batch_data['manufacture_date']
            exp_date = batch_data['expiry_date']
            if exp_date <= mfg_date:
                raise ValidationError({'batches': f"Batch {batch_data['batch_number']}: expiry date must be after manufacture date."})
            if exp_date < today:
                raise ValidationError({'batches': f"Batch {batch_data['batch_number']}: cannot receive already-expired stock."})

            batch_obj = Batch.objects.create(
                product=poi.product,
                batch_number=batch_data['batch_number'].strip(),
                manufacture_date=mfg_date,
                expiry_date=exp_date,
                quantity=batch_data['quantity'],
                purchase_order_item=poi,
                status='active',
                qc_status=batch_data.get('qc_status', 'approved'),
                coa_reference=batch_data.get('coa_reference', ''),
            )
            InventoryTransaction.objects.create(
                batch=batch_obj,
                transaction_type='IN',
                quantity=batch_data['quantity'],
                reference_type='PurchaseOrder',
                reference_id=po.id,
                user=user,
                remarks=f'Received via PO-{po.id}',
            )
            created_batches.append(batch_obj.id)

    if not created_batches:
        raise ValidationError({'items': 'No valid batches were supplied to receive.'})

    po.status = 'received'
    po.save(update_fields=['status', 'updated_at'])

    log_audit(
        user=user,
        action='receive',
        instance=po,
        before_state=before,
        after_state={**snapshot_instance(po, PO_AUDIT_FIELDS), 'created_batch_ids': created_batches},
        remarks=f'Received PO-{po.id} ({len(created_batches)} batches)',
    )
    return po


# --- Sale Orders ---

SO_AUDIT_FIELDS = ('customer_id', 'order_date', 'total_amount', 'status', 'payment_due_date', 'payment_status', 'remarks')


def _validate_and_deduct_sale_items(*, user, sale_order, validated_items):
    """
    Validate batch product match, active/non-expired status, and available stock,
    then deduct quantities atomically and write OUT InventoryTransactions.
    """
    today = timezone.localdate()
    batch_ids = sorted({item['batch'].id for item in validated_items})
    locked_batches = {
        b.id: b for b in Batch.objects.select_for_update().select_related('product').filter(id__in=batch_ids)
    }

    # Check product match, expiry, and cumulative stock demand per batch
    requested_per_batch = defaultdict(int)
    for item in validated_items:
        product = item['product']
        batch = locked_batches.get(item['batch'].id)
        qty = item['quantity']
        if not batch:
            raise ValidationError({'items': f"Batch {item['batch'].id} not found."})
        if batch.product_id != product.id:
            raise ValidationError(
                {'items': f"Batch '{batch.batch_number}' belongs to '{batch.product.name}', not '{product.name}'."}
            )
        if batch.status != 'active' or batch.expiry_date < today:
            raise ValidationError(
                {'items': f"Batch '{batch.batch_number}' for '{product.name}' is expired or inactive and cannot be sold."}
            )
        if batch.qc_status != 'approved':
            raise ValidationError(
                {'items': f"Batch '{batch.batch_number}' is currently '{batch.qc_status}' and cannot be sold until QC approved."}
            )
        if qty <= 0:
            raise ValidationError({'items': 'Item quantity must be greater than zero.'})
        requested_per_batch[batch.id] += qty

    for batch_id, total_requested in requested_per_batch.items():
        batch = locked_batches[batch_id]
        if batch.quantity < total_requested:
            raise ValidationError(
                {
                    'items': (
                        f"Insufficient stock for '{batch.product.name}' (Batch {batch.batch_number}): "
                        f"available {batch.quantity}, requested {total_requested}."
                    )
                }
            )

    # Apply deductions and create order items + ledger records
    for item in validated_items:
        batch = locked_batches[item['batch'].id]
        qty = item['quantity']
        SaleOrderItem.objects.create(
            sale_order=sale_order,
            product=item['product'],
            batch=batch,
            quantity=qty,
            unit_price=item['unit_price'],
        )
        batch.quantity -= qty
        batch.save(update_fields=['quantity', 'updated_at'])
        InventoryTransaction.objects.create(
            batch=batch,
            transaction_type='OUT',
            quantity=qty,
            reference_type='SaleOrder',
            reference_id=sale_order.id,
            user=user,
            remarks=f'Dispatched/allocated via SO-{sale_order.id}',
        )


def _restore_sale_order_stock(*, user, sale_order, reason):
    """Restore batch quantities for all items on a SaleOrder and write reversal ledger rows."""
    existing_items = list(sale_order.items.select_related('batch'))
    if not existing_items:
        return
    batch_ids = sorted({item.batch_id for item in existing_items})
    locked_batches = {
        b.id: b for b in Batch.objects.select_for_update().filter(id__in=batch_ids)
    }
    for item in existing_items:
        batch = locked_batches[item.batch_id]
        batch.quantity += item.quantity
        batch.save(update_fields=['quantity', 'updated_at'])
        InventoryTransaction.objects.create(
            batch=batch,
            transaction_type='IN',
            quantity=item.quantity,
            reference_type='SaleOrder',
            reference_id=sale_order.id,
            user=user,
            remarks=reason,
        )


@transaction.atomic
def create_sale_order(*, user, validated_order_data, validated_items):
    """Atomically create a SaleOrder, validate batches/stock, and deduct inventory."""
    if not validated_items:
        raise ValidationError({'items': 'At least one sale order item is required.'})

    if validated_order_data.get('status') == 'cancelled':
        raise ValidationError({'status': 'Cannot create a new sale order directly in cancelled state.'})

    total_amount = compute_items_total(validated_items)
    validated_order_data = {**validated_order_data, 'total_amount': total_amount}

    sale_order = SaleOrder.objects.create(created_by=user, **validated_order_data)
    _validate_and_deduct_sale_items(user=user, sale_order=sale_order, validated_items=validated_items)

    log_audit(
        user=user,
        action='create',
        instance=sale_order,
        after_state={
            **snapshot_instance(sale_order, SO_AUDIT_FIELDS),
            'item_count': len(validated_items),
        },
        remarks=f'Created SO-{sale_order.id}',
    )
    return sale_order


@transaction.atomic
def update_sale_order(*, user, sale_order, validated_order_data, validated_items=None):
    """
    Atomically update a SaleOrder:
    - Cancelling a non-cancelled order restores batch stock.
    - Updating items on a non-cancelled order reverses previous deductions and re-validates/deducts new items.
    """
    sale_order = SaleOrder.objects.select_for_update().get(pk=sale_order.pk)
    before = snapshot_instance(sale_order, SO_AUDIT_FIELDS)
    was_cancelled = sale_order.status == 'cancelled'
    new_status = validated_order_data.get('status', sale_order.status)

    if was_cancelled and (new_status != 'cancelled' or validated_items is not None):
        raise ValidationError({'status': 'Cancelled sale orders cannot be reopened or edited. Create a new order instead.'})

    if not was_cancelled and new_status == 'cancelled':
        _restore_sale_order_stock(
            user=user,
            sale_order=sale_order,
            reason=f'Stock restored: SO-{sale_order.id} cancelled',
        )
    elif validated_items is not None:
        if not validated_items:
            raise ValidationError({'items': 'At least one sale order item is required.'})
        _restore_sale_order_stock(
            user=user,
            sale_order=sale_order,
            reason=f'Stock reversal for SO-{sale_order.id} edit',
        )
        sale_order.items.all().delete()
        _validate_and_deduct_sale_items(user=user, sale_order=sale_order, validated_items=validated_items)
        validated_order_data['total_amount'] = compute_items_total(validated_items)
    else:
        existing_items = list(sale_order.items.values('quantity', 'unit_price'))
        if existing_items:
            validated_order_data['total_amount'] = compute_items_total(existing_items)

    for attr, value in validated_order_data.items():
        setattr(sale_order, attr, value)
    sale_order.save()

    log_audit(
        user=user,
        action='update',
        instance=sale_order,
        before_state=before,
        after_state=snapshot_instance(sale_order, SO_AUDIT_FIELDS),
        remarks=f'Updated SO-{sale_order.id}',
    )
    return sale_order


@transaction.atomic
def delete_sale_order(*, user, sale_order):
    """Atomically delete a SaleOrder, restoring batch stock if it wasn't already cancelled."""
    sale_order = SaleOrder.objects.select_for_update().get(pk=sale_order.pk)
    before = snapshot_instance(sale_order, SO_AUDIT_FIELDS)
    if sale_order.status != 'cancelled':
        _restore_sale_order_stock(
            user=user,
            sale_order=sale_order,
            reason=f'Stock restored: SO-{sale_order.id} deleted',
        )
    so_id = sale_order.id
    log_audit(
        user=user,
        action='delete',
        instance=sale_order,
        before_state=before,
        remarks=f'Deleted SO-{so_id}',
    )
    sale_order.delete()


@transaction.atomic
def adjust_batch_stock(*, user, batch, delta, remarks=""):
    """Atomically adjust batch quantity with ledger entry and audit log."""
    batch = Batch.objects.select_for_update().get(pk=batch.pk)
    new_qty = batch.quantity + delta
    if new_qty < 0:
        raise ValidationError(
            {'delta': f'Adjustment would result in negative stock (current: {batch.quantity}, delta: {delta}).'}
        )
    before = {'quantity': batch.quantity, 'status': batch.status}
    batch.quantity = new_qty
    batch.save(update_fields=['quantity', 'updated_at'])

    InventoryTransaction.objects.create(
        batch=batch,
        transaction_type='ADJUST',
        quantity=delta,
        reference_type='ManualAdjustment',
        reference_id=batch.id,
        user=user,
        remarks=remarks or 'Manual stock adjustment',
    )
    log_audit(
        user=user,
        action='adjust',
        instance=batch,
        before_state=before,
        after_state={'quantity': batch.quantity, 'status': batch.status},
        remarks=remarks or f'Adjusted batch {batch.batch_number} by {delta}',
    )
    return batch
