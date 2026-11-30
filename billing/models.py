from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import models

from inventory.models import Customer, Product, SaleOrder

User = get_user_model()


class CompanyProfile(models.Model):
    """Seller company legal, GST, and banking details printed on Tax Invoices & Receipts."""

    company_name = models.CharField(max_length=255, default='Aycertis Life Sciences Pvt. Ltd.')
    address = models.TextField(blank=True)
    city = models.CharField(max_length=100, blank=True)
    pincode = models.CharField(max_length=10, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    email = models.EmailField(blank=True)
    gstin = models.CharField(max_length=20, blank=True)
    state_code = models.CharField(max_length=2, default='27', help_text='2-digit seller GST state code')
    drug_license_number = models.CharField(max_length=120, blank=True)
    bank_name = models.CharField(max_length=150, blank=True)
    bank_account_number = models.CharField(max_length=60, blank=True)
    bank_ifsc = models.CharField(max_length=20, blank=True)
    invoice_terms = models.TextField(
        blank=True,
        default='Goods once sold will not be taken back except for near-expiry returns approved in writing. Subject to local jurisdiction.',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Company Profile'
        verbose_name_plural = 'Company Profile'

    def __str__(self):
        return self.company_name

    @classmethod
    def get_solo(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class Invoice(models.Model):
    """GST Tax Invoice generated from a SaleOrder with immutable line-item snapshots."""

    STATUS_CHOICES = [
        ('issued', 'Issued'),
        ('partially_paid', 'Partially Paid'),
        ('paid', 'Paid'),
        ('cancelled', 'Cancelled'),
    ]
    TRANSPORT_MODE_CHOICES = [
        ('1', 'Road'),
        ('2', 'Rail'),
        ('3', 'Air'),
        ('4', 'Ship'),
    ]
    EWAY_STATUS_CHOICES = [
        ('not_generated', 'Not Generated'),
        ('generated', 'Generated'),
        ('cancelled', 'Cancelled'),
    ]

    invoice_number = models.CharField(max_length=40, unique=True)
    sale_order = models.OneToOneField(SaleOrder, on_delete=models.PROTECT, related_name='invoice')
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name='invoices')
    invoice_date = models.DateField()
    due_date = models.DateField(null=True, blank=True)
    place_of_supply_state = models.CharField(max_length=2, blank=True)
    is_interstate = models.BooleanField(default=False)

    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    cgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    sgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    igst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    total_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    amount_paid = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))

    # NIC e-Way Bill & Dispatch Metadata
    transport_mode = models.CharField(max_length=2, choices=TRANSPORT_MODE_CHOICES, default='1')
    transporter_name = models.CharField(max_length=150, blank=True)
    transporter_id = models.CharField(max_length=20, blank=True, help_text='Transporter 15-digit GSTIN')
    vehicle_number = models.CharField(max_length=30, blank=True)
    distance_km = models.PositiveIntegerField(default=0)
    eway_bill_number = models.CharField(max_length=30, blank=True)
    eway_bill_date = models.DateTimeField(null=True, blank=True)
    eway_bill_valid_upto = models.DateTimeField(null=True, blank=True)
    eway_bill_status = models.CharField(max_length=20, choices=EWAY_STATUS_CHOICES, default='not_generated')

    # e-Invoice (NIC IRP) readiness
    irn = models.CharField(max_length=100, blank=True)
    ack_number = models.CharField(max_length=40, blank=True)

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='issued')
    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @property
    def eway_bill_required(self) -> bool:
        return self.status != 'cancelled' and self.total_amount >= Decimal('50000.00')

    @property
    def balance_due(self) -> Decimal:
        if self.status == 'cancelled':
            return Decimal('0.00')
        return max(Decimal('0.00'), (self.total_amount - self.amount_paid).quantize(Decimal('0.01')))

    def __str__(self):
        return f"{self.invoice_number} ({self.customer.name})"


class InvoiceItem(models.Model):
    """Immutable pharma GST invoice line item snapshot (preserves batch#, expiry, HSN & tax)."""

    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    product_name = models.CharField(max_length=255)
    hsn_code = models.CharField(max_length=20, blank=True)
    batch_number = models.CharField(max_length=100)
    expiry_date = models.DateField()
    quantity = models.PositiveIntegerField()
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    gst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal('12.00'))
    taxable_amount = models.DecimalField(max_digits=12, decimal_places=2)
    cgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    sgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    igst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    line_total = models.DecimalField(max_digits=12, decimal_places=2)

    def __str__(self):
        return f"{self.product_name} ({self.batch_number}) x {self.quantity}"


class PaymentReceipt(models.Model):
    """Official payment receipt recorded against a GST Invoice."""

    PAYMENT_MODE_CHOICES = [
        ('bank_transfer', 'Bank Transfer (NEFT/RTGS/IMPS)'),
        ('upi', 'UPI'),
        ('cheque', 'Cheque'),
        ('cash', 'Cash'),
        ('card', 'Card'),
    ]

    receipt_number = models.CharField(max_length=40, unique=True)
    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, related_name='receipts')
    payment_date = models.DateField()
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    payment_mode = models.CharField(max_length=20, choices=PAYMENT_MODE_CHOICES, default='bank_transfer')
    reference_number = models.CharField(max_length=120, blank=True, help_text='UTR / UPI / Cheque number')
    remarks = models.TextField(blank=True)
    received_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.receipt_number} - ₹{self.amount} ({self.invoice.invoice_number})"
