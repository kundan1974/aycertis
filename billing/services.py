"""
Atomic billing services: GST Tax Invoice generation, Payment Receipt recording,
and Invoice cancellation with audit trails.
"""

from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from inventory.models import SaleOrder
from inventory.services import log_audit, snapshot_instance

from . import gov_integrations
from .models import CompanyProfile, Invoice, InvoiceItem, PaymentReceipt

TWO_PLACES = Decimal('0.01')


def _q(amount: Decimal) -> Decimal:
    return amount.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _fiscal_year_label(ref_date) -> str:
    """Indian fiscal year string, e.g., 2026-27 for dates from Apr 2026 to Mar 2027."""
    start_year = ref_date.year if ref_date.month >= 4 else ref_date.year - 1
    end_short = str((start_year + 1) % 100).zfill(2)
    return f"{start_year}-{end_short}"


def _next_invoice_number(invoice_date) -> str:
    fy = _fiscal_year_label(invoice_date)
    prefix = f"AYC/{fy}/"
    last = (
        Invoice.objects.select_for_update()
        .filter(invoice_number__startswith=prefix)
        .order_by('-invoice_number')
        .first()
    )
    next_seq = 1
    if last:
        try:
            next_seq = int(last.invoice_number.rsplit('/', 1)[-1]) + 1
        except ValueError:
            next_seq = Invoice.objects.filter(invoice_number__startswith=prefix).count() + 1
    return f"{prefix}{str(next_seq).zfill(4)}"


def _next_receipt_number(payment_date) -> str:
    fy = _fiscal_year_label(payment_date)
    prefix = f"RCP/{fy}/"
    last = (
        PaymentReceipt.objects.select_for_update()
        .filter(receipt_number__startswith=prefix)
        .order_by('-receipt_number')
        .first()
    )
    next_seq = 1
    if last:
        try:
            next_seq = int(last.receipt_number.rsplit('/', 1)[-1]) + 1
        except ValueError:
            next_seq = PaymentReceipt.objects.filter(receipt_number__startswith=prefix).count() + 1
    return f"{prefix}{str(next_seq).zfill(4)}"


def _extract_state_code(state_code: str, gstin: str) -> str:
    if state_code:
        return state_code.strip()[:2]
    if gstin and len(gstin.strip()) >= 2 and gstin.strip()[:2].isdigit():
        return gstin.strip()[:2]
    return ''


@transaction.atomic
def generate_invoice_for_sale_order(
    *,
    user,
    sale_order_id: int,
    invoice_date=None,
    due_date=None,
    discount_amount: Decimal = Decimal('0.00'),
    notes: str = '',
) -> Invoice:
    """
    Generate a GST-compliant Tax Invoice from an existing SaleOrder.
    - Computes CGST+SGST (intra-state) vs IGST (inter-state) per product GST slab.
    - Snapshots batch number, expiry date, and HSN code onto InvoiceItem rows.
    - Blocks invoicing cancelled orders, empty orders, or duplicate invoices.
    """
    try:
        sale_order = (
            SaleOrder.objects.select_for_update()
            .select_related('customer')
            .prefetch_related('items__product', 'items__batch')
            .get(pk=sale_order_id)
        )
    except SaleOrder.DoesNotExist:
        raise ValidationError({'sale_order_id': f'SaleOrder {sale_order_id} not found.'})

    if sale_order.status == 'cancelled':
        raise ValidationError({'sale_order_id': 'Cannot generate an invoice for a cancelled sales order.'})

    if Invoice.objects.filter(sale_order=sale_order).exists():
        raise ValidationError({'sale_order_id': f'An invoice already exists for SO-{sale_order.id}.'})

    items = list(sale_order.items.all())
    if not items:
        raise ValidationError({'sale_order_id': 'Cannot generate an invoice for a sales order with no items.'})

    inv_date = invoice_date or timezone.localdate()
    customer = sale_order.customer

    # Pharma B2B compliance check: block expired drug license on B2B buyers when set
    if customer.customer_type in ('hospital', 'clinic', 'distributor') and customer.drug_license_expiry:
        if customer.drug_license_expiry < inv_date:
            raise ValidationError(
                {
                    'customer': (
                        f"Customer '{customer.name}' has an expired Drug License "
                        f"(expired on {customer.drug_license_expiry}). Renew before invoicing."
                    )
                }
            )

    company = CompanyProfile.get_solo()
    seller_state = _extract_state_code(company.state_code, company.gstin)
    buyer_state = _extract_state_code(customer.state_code, customer.gstin) or seller_state
    is_interstate = bool(seller_state and buyer_state and seller_state != buyer_state)

    raw_subtotal = sum((_q(Decimal(i.quantity) * i.unit_price) for i in items), Decimal('0.00'))
    discount = _q(Decimal(str(discount_amount or 0)))
    if discount < 0:
        raise ValidationError({'discount_amount': 'Discount amount cannot be negative.'})
    if discount > raw_subtotal:
        raise ValidationError({'discount_amount': 'Discount amount cannot exceed invoice subtotal.'})

    resolved_due_date = due_date or sale_order.payment_due_date or (inv_date + timedelta(days=customer.credit_days or 30))
    invoice_number = _next_invoice_number(inv_date)

    invoice = Invoice.objects.create(
        invoice_number=invoice_number,
        sale_order=sale_order,
        customer=customer,
        invoice_date=inv_date,
        due_date=resolved_due_date,
        place_of_supply_state=buyer_state,
        is_interstate=is_interstate,
        subtotal=raw_subtotal,
        discount_amount=discount,
        status='issued',
        notes=notes or sale_order.remarks or '',
        created_by=user,
    )

    # Distribute discount proportionally across taxable items for accurate GST calculation
    total_cgst = Decimal('0.00')
    total_sgst = Decimal('0.00')
    total_igst = Decimal('0.00')
    discount_remaining = discount

    for idx, soi in enumerate(items):
        line_gross = _q(Decimal(soi.quantity) * soi.unit_price)
        if discount > 0 and raw_subtotal > 0:
            if idx == len(items) - 1:
                line_discount = discount_remaining
            else:
                line_discount = _q(discount * (line_gross / raw_subtotal))
                discount_remaining -= line_discount
        else:
            line_discount = Decimal('0.00')

        taxable = max(Decimal('0.00'), _q(line_gross - line_discount))
        gst_rate = Decimal(str(soi.product.gst_rate or 0))
        gst_total = _q(taxable * gst_rate / Decimal('100'))

        if is_interstate:
            cgst = Decimal('0.00')
            sgst = Decimal('0.00')
            igst = gst_total
        else:
            cgst = _q(gst_total / Decimal('2'))
            sgst = _q(gst_total - cgst)
            igst = Decimal('0.00')

        line_total = _q(taxable + cgst + sgst + igst)
        total_cgst += cgst
        total_sgst += sgst
        total_igst += igst

        InvoiceItem.objects.create(
            invoice=invoice,
            product=soi.product,
            product_name=soi.product.name,
            hsn_code=soi.product.hsn_code or '',
            batch_number=soi.batch.batch_number,
            expiry_date=soi.batch.expiry_date,
            quantity=soi.quantity,
            unit_price=soi.unit_price,
            gst_rate=gst_rate,
            taxable_amount=taxable,
            cgst_amount=cgst,
            sgst_amount=sgst,
            igst_amount=igst,
            line_total=line_total,
        )

    invoice.cgst_amount = _q(total_cgst)
    invoice.sgst_amount = _q(total_sgst)
    invoice.igst_amount = _q(total_igst)
    invoice.total_amount = _q((raw_subtotal - discount) + invoice.cgst_amount + invoice.sgst_amount + invoice.igst_amount)
    invoice.save(update_fields=['cgst_amount', 'sgst_amount', 'igst_amount', 'total_amount', 'updated_at'])

    log_audit(
        user=user,
        action='create',
        instance=invoice,
        after_state=snapshot_instance(
            invoice,
            ('invoice_number', 'sale_order_id', 'customer_id', 'subtotal', 'discount_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'total_amount', 'status'),
        ),
        remarks=f'Generated GST Invoice {invoice.invoice_number} for SO-{sale_order.id}',
    )
    return invoice


@transaction.atomic
def record_payment_receipt(
    *,
    user,
    invoice_id: int,
    amount: Decimal,
    payment_date=None,
    payment_mode: str = 'bank_transfer',
    reference_number: str = '',
    remarks: str = '',
) -> PaymentReceipt:
    """
    Record an official payment receipt against an Invoice.
    Prevents overpayment, updates invoice status (`partially_paid` / `paid`),
    syncs SaleOrder.payment_status, and writes an AuditLog entry.
    """
    try:
        invoice = Invoice.objects.select_for_update().select_related('sale_order').get(pk=invoice_id)
    except Invoice.DoesNotExist:
        raise ValidationError({'invoice_id': f'Invoice {invoice_id} not found.'})

    if invoice.status == 'cancelled':
        raise ValidationError({'invoice_id': 'Cannot record payment against a cancelled invoice.'})

    pay_amount = _q(Decimal(str(amount)))
    if pay_amount <= 0:
        raise ValidationError({'amount': 'Payment amount must be greater than zero.'})

    remaining = invoice.balance_due
    if pay_amount > remaining:
        raise ValidationError(
            {'amount': f'Payment amount (₹{pay_amount}) exceeds remaining balance due (₹{remaining}).'}
        )

    pay_date = payment_date or timezone.localdate()
    receipt_number = _next_receipt_number(pay_date)

    receipt = PaymentReceipt.objects.create(
        receipt_number=receipt_number,
        invoice=invoice,
        payment_date=pay_date,
        amount=pay_amount,
        payment_mode=payment_mode,
        reference_number=reference_number or '',
        remarks=remarks or '',
        received_by=user,
    )

    before_inv = {'amount_paid': str(invoice.amount_paid), 'status': invoice.status}
    invoice.amount_paid = _q(invoice.amount_paid + pay_amount)
    if invoice.amount_paid >= invoice.total_amount:
        invoice.status = 'paid'
    else:
        invoice.status = 'partially_paid'
    invoice.save(update_fields=['amount_paid', 'status', 'updated_at'])

    # Sync parent SaleOrder payment_status
    so = invoice.sale_order
    so.payment_status = 'paid' if invoice.status == 'paid' else 'partial'
    so.save(update_fields=['payment_status', 'updated_at'])

    log_audit(
        user=user,
        action='create',
        instance=receipt,
        before_state=before_inv,
        after_state={
            'receipt_number': receipt.receipt_number,
            'invoice_number': invoice.invoice_number,
            'amount': str(pay_amount),
            'payment_mode': payment_mode,
            'invoice_amount_paid': str(invoice.amount_paid),
            'invoice_status': invoice.status,
        },
        remarks=f'Recorded receipt {receipt.receipt_number} for {invoice.invoice_number}',
    )
    return receipt


@transaction.atomic
def cancel_invoice(*, user, invoice: Invoice, reason: str = '') -> Invoice:
    """Cancel an unpaid invoice; blocks cancelling invoices that already have receipts."""
    invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
    if invoice.status == 'cancelled':
        raise ValidationError({'detail': 'Invoice is already cancelled.'})
    if invoice.receipts.exists():
        raise ValidationError({'detail': 'Cannot cancel an invoice that already has recorded payment receipts.'})

    before = {'status': invoice.status}
    invoice.status = 'cancelled'
    if reason:
        invoice.notes = f"{invoice.notes}\nCancelled: {reason}".strip()
    invoice.save(update_fields=['status', 'notes', 'updated_at'])

    log_audit(
        user=user,
        action='cancel',
        instance=invoice,
        before_state=before,
        after_state={'status': invoice.status},
        remarks=reason or f'Cancelled invoice {invoice.invoice_number}',
    )
    return invoice


TRANSPORT_FIELDS = (
    'transport_mode',
    'transporter_name',
    'transporter_id',
    'vehicle_number',
    'distance_km',
)


def _apply_transport_fields(invoice: Invoice, transport_data: dict) -> list[str]:
    changed_fields: list[str] = []
    for field in TRANSPORT_FIELDS:
        if field in transport_data and transport_data[field] is not None:
            val = transport_data[field]
            if field in ('transporter_id', 'vehicle_number') and isinstance(val, str):
                val = val.strip().upper()
            elif isinstance(val, str):
                val = val.strip()
            if getattr(invoice, field) != val:
                setattr(invoice, field, val)
                changed_fields.append(field)
    return changed_fields


@transaction.atomic
def update_invoice_transport(*, user, invoice: Invoice, transport_data: dict) -> Invoice:
    """Update dispatch & transporter details on an active invoice for e-Way Bill compliance."""
    invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
    if invoice.status == 'cancelled':
        raise ValidationError({'detail': 'Cannot update transport details on a cancelled invoice.'})

    before = snapshot_instance(invoice, TRANSPORT_FIELDS)
    changed = _apply_transport_fields(invoice, transport_data)
    if changed:
        invoice.save(update_fields=[*changed, 'updated_at'])
        log_audit(
            user=user,
            action='update',
            instance=invoice,
            before_state=before,
            after_state=snapshot_instance(invoice, TRANSPORT_FIELDS),
            remarks=f'Updated e-Way Bill transport details on {invoice.invoice_number}',
        )
    return invoice


def generate_or_record_eway_bill(
    *,
    user,
    invoice: Invoice,
    mode: str,
    transport_data: dict | None = None,
    manual_ewb_number: str = '',
    manual_valid_upto=None,
) -> Invoice:
    """
    Generate an e-Way Bill via live GSP API (`mode='live'`) or record an official NIC
    portal e-Way Bill number (`mode='manual'`). Persists atomically with an AuditLog entry.
    """
    if invoice.status == 'cancelled':
        raise ValidationError({'detail': 'Cannot generate an e-Way Bill for a cancelled invoice.'})
    if invoice.eway_bill_status == 'generated':
        raise ValidationError(
            {'detail': f'Invoice {invoice.invoice_number} already has an active e-Way Bill ({invoice.eway_bill_number}). Cancel it first to regenerate.'}
        )

    if transport_data:
        invoice = update_invoice_transport(user=user, invoice=invoice, transport_data=transport_data)

    if mode == 'live':
        # Call external GSP outside DB row lock so slow networks never hold MySQL locks
        invoice = (
            Invoice.objects.select_related('customer')
            .prefetch_related('items')
            .get(pk=invoice.pk)
        )
        result = gov_integrations.submit_live_eway_bill(invoice)
        ewb_number = result['eway_bill_number']
        ewb_date = result['eway_bill_date']
        valid_upto = result['eway_bill_valid_upto']
        remarks = f"Generated live e-Way Bill {ewb_number} via {result['provider']} for {invoice.invoice_number}"
    elif mode == 'manual':
        ewb_number = (manual_ewb_number or '').strip().upper()
        if not ewb_number or len(ewb_number) < 6 or not ewb_number.replace('-', '').isalnum():
            raise ValidationError(
                {'eway_bill_number': 'Enter a valid NIC e-Way Bill number (typically 12 digits from ewaybillgst.gov.in).'}
            )
        ewb_date = timezone.now()
        valid_upto = manual_valid_upto
        remarks = f'Recorded portal e-Way Bill {ewb_number} for {invoice.invoice_number}'
    else:
        raise ValidationError({'mode': 'Invalid mode. Expected "live" or "manual".'})

    with transaction.atomic():
        locked = Invoice.objects.select_for_update().get(pk=invoice.pk)
        if locked.status == 'cancelled':
            raise ValidationError({'detail': 'Invoice was cancelled before e-Way Bill could be saved.'})
        if locked.eway_bill_status == 'generated':
            raise ValidationError({'detail': f'Invoice already has active e-Way Bill {locked.eway_bill_number}.'})

        before = snapshot_instance(
            locked, ('eway_bill_number', 'eway_bill_status', 'eway_bill_date', 'eway_bill_valid_upto')
        )
        locked.eway_bill_number = ewb_number
        locked.eway_bill_date = ewb_date
        locked.eway_bill_valid_upto = valid_upto
        locked.eway_bill_status = 'generated'
        locked.save(
            update_fields=[
                'eway_bill_number',
                'eway_bill_date',
                'eway_bill_valid_upto',
                'eway_bill_status',
                'updated_at',
            ]
        )
        log_audit(
            user=user,
            action='update',
            instance=locked,
            before_state=before,
            after_state=snapshot_instance(
                locked, ('eway_bill_number', 'eway_bill_status', 'eway_bill_date', 'eway_bill_valid_upto')
            ),
            remarks=remarks,
        )
        return locked


@transaction.atomic
def cancel_eway_bill(*, user, invoice: Invoice, reason: str = '') -> Invoice:
    """Cancel an active e-Way Bill on an invoice and record an AuditLog entry."""
    invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
    if invoice.eway_bill_status != 'generated':
        raise ValidationError({'detail': 'Only an active (generated) e-Way Bill can be cancelled.'})

    before = {'eway_bill_number': invoice.eway_bill_number, 'eway_bill_status': invoice.eway_bill_status}
    invoice.eway_bill_status = 'cancelled'
    if reason:
        invoice.notes = f"{invoice.notes}\nEWB Cancelled: {reason}".strip()
    invoice.save(update_fields=['eway_bill_status', 'notes', 'updated_at'])

    log_audit(
        user=user,
        action='cancel',
        instance=invoice,
        before_state=before,
        after_state={'eway_bill_number': invoice.eway_bill_number, 'eway_bill_status': invoice.eway_bill_status},
        remarks=reason or f'Cancelled e-Way Bill {invoice.eway_bill_number} on {invoice.invoice_number}',
    )
    return invoice
