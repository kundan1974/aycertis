from rest_framework import serializers

from inventory.serializers import CustomerSerializer

from .models import CompanyProfile, Invoice, InvoiceItem, PaymentReceipt


class CompanyProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = CompanyProfile
        fields = [
            'id',
            'company_name',
            'address',
            'city',
            'pincode',
            'phone',
            'email',
            'gstin',
            'state_code',
            'drug_license_number',
            'bank_name',
            'bank_account_number',
            'bank_ifsc',
            'invoice_terms',
            'updated_at',
        ]
        read_only_fields = ['id', 'updated_at']


class InvoiceItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = InvoiceItem
        fields = [
            'id',
            'product',
            'product_name',
            'hsn_code',
            'batch_number',
            'expiry_date',
            'quantity',
            'unit_price',
            'gst_rate',
            'taxable_amount',
            'cgst_amount',
            'sgst_amount',
            'igst_amount',
            'line_total',
        ]


class PaymentReceiptSerializer(serializers.ModelSerializer):
    invoice_number = serializers.CharField(source='invoice.invoice_number', read_only=True)
    customer_name = serializers.CharField(source='invoice.customer.name', read_only=True)
    received_by_username = serializers.CharField(source='received_by.username', read_only=True)
    invoice_id = serializers.IntegerField(write_only=True)

    class Meta:
        model = PaymentReceipt
        fields = [
            'id',
            'receipt_number',
            'invoice',
            'invoice_id',
            'invoice_number',
            'customer_name',
            'payment_date',
            'amount',
            'payment_mode',
            'reference_number',
            'remarks',
            'received_by',
            'received_by_username',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'receipt_number',
            'invoice',
            'received_by',
            'created_at',
        ]


class InvoiceGenerateSerializer(serializers.Serializer):
    sale_order_id = serializers.IntegerField()
    invoice_date = serializers.DateField(required=False, allow_null=True)
    due_date = serializers.DateField(required=False, allow_null=True)
    discount_amount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=0)
    notes = serializers.CharField(required=False, allow_blank=True, default='')


class InvoiceTransportSerializer(serializers.Serializer):
    transport_mode = serializers.ChoiceField(choices=Invoice.TRANSPORT_MODE_CHOICES, required=False)
    transporter_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    transporter_id = serializers.CharField(max_length=20, required=False, allow_blank=True)
    vehicle_number = serializers.CharField(max_length=30, required=False, allow_blank=True)
    distance_km = serializers.IntegerField(min_value=0, required=False)


class EwayBillActionSerializer(InvoiceTransportSerializer):
    mode = serializers.ChoiceField(choices=[('live', 'Live GSP'), ('manual', 'Manual Portal')], default='live')
    eway_bill_number = serializers.CharField(max_length=30, required=False, allow_blank=True, default='')
    eway_bill_valid_upto = serializers.DateTimeField(required=False, allow_null=True)


class InvoiceSerializer(serializers.ModelSerializer):
    items = InvoiceItemSerializer(many=True, read_only=True)
    receipts = PaymentReceiptSerializer(many=True, read_only=True)
    customer = CustomerSerializer(read_only=True)
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    balance_due = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    eway_bill_required = serializers.BooleanField(read_only=True)
    prescribing_doctor = serializers.CharField(source='sale_order.prescribing_doctor', read_only=True)
    prescription_reference = serializers.CharField(source='sale_order.prescription_reference', read_only=True)

    class Meta:
        model = Invoice
        fields = [
            'id',
            'invoice_number',
            'sale_order',
            'customer',
            'customer_name',
            'invoice_date',
            'due_date',
            'place_of_supply_state',
            'is_interstate',
            'subtotal',
            'discount_amount',
            'cgst_amount',
            'sgst_amount',
            'igst_amount',
            'total_amount',
            'amount_paid',
            'balance_due',
            'transport_mode',
            'transporter_name',
            'transporter_id',
            'vehicle_number',
            'distance_km',
            'eway_bill_number',
            'eway_bill_date',
            'eway_bill_valid_upto',
            'eway_bill_status',
            'eway_bill_required',
            'irn',
            'ack_number',
            'status',
            'prescribing_doctor',
            'prescription_reference',
            'notes',
            'created_by',
            'created_at',
            'updated_at',
            'items',
            'receipts',
        ]
