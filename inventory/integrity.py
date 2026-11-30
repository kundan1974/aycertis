"""
Database integrity audit helpers for Aycertis inventory, orders, billing, and ledger records.
Used both by `manage.py seed_demo_data` and automated regression tests.
"""

from decimal import Decimal

from django.db.models import Sum

from billing.models import Invoice
from hr.models import Payslip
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

    # 4. Billing: Invoice totals & PaymentReceipt reconciliation
    for inv in Invoice.objects.prefetch_related('items', 'receipts').all():
        items_total = sum((i.line_total for i in inv.items.all()), Decimal('0.00')).quantize(Decimal('0.01'))
        if inv.items.exists() and inv.total_amount != items_total:
            errors.append(
                f"Invoice {inv.invoice_number} total mismatch: stored={inv.total_amount}, items_sum={items_total}"
            )
        receipts_total = sum((r.amount for r in inv.receipts.all()), Decimal('0.00')).quantize(Decimal('0.01'))
        if inv.amount_paid != receipts_total:
            errors.append(
                f"Invoice {inv.invoice_number} amount_paid mismatch: stored={inv.amount_paid}, receipts_sum={receipts_total}"
            )
        if inv.amount_paid > inv.total_amount:
            errors.append(
                f"Invoice {inv.invoice_number} overpaid: amount_paid={inv.amount_paid} > total_amount={inv.total_amount}"
            )

    # 5. HR Payroll: Payslip arithmetic reconciliation
    for slip in Payslip.objects.all():
        expected_gross = (
            slip.basic_salary
            + slip.hra
            + slip.da_allowance
            + slip.conveyance_allowance
            + slip.special_allowance
            + slip.incentive_bonus
            + slip.expense_reimbursement
        ).quantize(Decimal('0.01'))
        if slip.gross_earnings != expected_gross:
            errors.append(
                f"Payslip {slip.payslip_number} gross_earnings mismatch: stored={slip.gross_earnings}, expected={expected_gross}"
            )
        expected_ded = (
            slip.pf_deduction
            + slip.esi_deduction
            + slip.professional_tax
            + slip.tds_deduction
            + slip.lop_deduction
            + slip.other_deductions
        ).quantize(Decimal('0.01'))
        if slip.total_deductions != expected_ded:
            errors.append(
                f"Payslip {slip.payslip_number} total_deductions mismatch: stored={slip.total_deductions}, expected={expected_ded}"
            )
        expected_net = max(Decimal('0.00'), (slip.gross_earnings - slip.total_deductions).quantize(Decimal('0.01')))
        if slip.net_salary != expected_net:
            errors.append(
                f"Payslip {slip.payslip_number} net_salary mismatch: stored={slip.net_salary}, expected={expected_net}"
            )

    return errors
