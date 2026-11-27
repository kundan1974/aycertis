"""
Database integrity audit helpers for Aycertis inventory, orders, and ledger records.
Used both by `manage.py seed_demo_data` and automated regression tests.
"""

from decimal import Decimal

from django.db.models import Sum

from .models import (
    Batch,
    InventoryTransaction,
    PurchaseOrder,
    SaleOrder,
    SaleOrderItem,
)


def check_data_integrity() -> list[str]:
    """
    Verify core pharma ERP data invariants across the database.
    Returns a list of human-readable error strings (empty list means 100% consistent).
    """
    errors: list[str] = []

    # 1. Batch date validity & ledger reconciliation
    for batch in Batch.objects.select_related('product').all():
        if batch.quantity < 0:
            errors.append(f"Batch {batch.id} ({batch.batch_number}) has negative quantity: {batch.quantity}")
        if batch.expiry_date <= batch.manufacture_date:
            errors.append(
                f"Batch {batch.id} ({batch.batch_number}) expiry_date ({batch.expiry_date}) <= manufacture_date ({batch.manufacture_date})"
            )

        txns = InventoryTransaction.objects.filter(batch=batch)
        if txns.exists():
            in_qty = txns.filter(transaction_type='IN').aggregate(total=Sum('quantity'))['total'] or 0
            out_qty = txns.filter(transaction_type='OUT').aggregate(total=Sum('quantity'))['total'] or 0
            adj_qty = txns.filter(transaction_type='ADJUST').aggregate(total=Sum('quantity'))['total'] or 0
            expected_qty = in_qty - out_qty + adj_qty
            if batch.quantity != expected_qty:
                errors.append(
                    f"Batch {batch.id} ({batch.batch_number}) quantity mismatch: "
                    f"stored={batch.quantity}, ledger_expected={expected_qty} "
                    f"(IN={in_qty}, OUT={out_qty}, ADJUST={adj_qty})"
                )

    # 2. PurchaseOrder totals & received batch linkage
    for po in PurchaseOrder.objects.prefetch_related('items__batch_set').all():
        items = list(po.items.all())
        if items:
            expected_total = sum((Decimal(i.quantity) * i.unit_price for i in items), Decimal('0.00')).quantize(
                Decimal('0.01')
            )
            if po.total_amount != expected_total:
                errors.append(
                    f"PO-{po.id} total_amount mismatch: stored={po.total_amount}, expected={expected_total}"
                )
        if po.status == 'received':
            batch_count = sum(i.batch_set.count() for i in items)
            if batch_count == 0:
                errors.append(f"PO-{po.id} is marked received but has 0 linked batches")

    # 3. SaleOrder totals & item batch/product consistency
    for so in SaleOrder.objects.prefetch_related('items__batch').all():
        items = list(so.items.all())
        if items:
            expected_total = sum((Decimal(i.quantity) * i.unit_price for i in items), Decimal('0.00')).quantize(
                Decimal('0.01')
            )
            if so.total_amount != expected_total:
                errors.append(
                    f"SO-{so.id} total_amount mismatch: stored={so.total_amount}, expected={expected_total}"
                )

    for soi in SaleOrderItem.objects.select_related('batch', 'product').all():
        if soi.batch.product_id != soi.product_id:
            errors.append(
                f"SaleOrderItem {soi.id} (SO-{soi.sale_order_id}) product mismatch: "
                f"item.product_id={soi.product_id} != batch.product_id={soi.batch.product_id}"
            )

    return errors
