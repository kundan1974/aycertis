from django.utils import timezone
from rest_framework import serializers

from .models import (
    AuditLog,
    Batch,
    Customer,
    InventoryTransaction,
    Manufacturer,
    Payment,
    Product,
    PurchaseOrder,
    PurchaseOrderItem,
    SaleOrder,
    SaleOrderItem,
)


class ManufacturerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Manufacturer
        fields = '__all__'


class CustomerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer
        fields = '__all__'


class ProductSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = '__all__'


class BatchSerializer(serializers.ModelSerializer):
    product = ProductSerializer(read_only=True)
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.all(), source='product', write_only=True
    )
    is_expired = serializers.SerializerMethodField(read_only=True)

    def get_is_expired(self, obj):
        return obj.status == 'expired' or obj.expiry_date < timezone.localdate()

    def validate(self, attrs):
        mfg = attrs.get('manufacture_date', getattr(self.instance, 'manufacture_date', None))
        exp = attrs.get('expiry_date', getattr(self.instance, 'expiry_date', None))
        if mfg and exp and exp <= mfg:
            raise serializers.ValidationError({'expiry_date': 'Expiry date must be after manufacture date.'})
        return attrs

    class Meta:
        model = Batch
        fields = [
            'id',
            'product',
            'product_id',
            'batch_number',
            'manufacture_date',
            'expiry_date',
            'quantity',
            'purchase_order_item',
            'status',
            'qc_status',
            'coa_reference',
            'is_expired',
            'created_at',
            'updated_at',
        ]


class PurchaseOrderItemSerializer(serializers.ModelSerializer):
    product = ProductSerializer(read_only=True)
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.all(), source='product', write_only=True
    )
    purchase_order_id = serializers.PrimaryKeyRelatedField(
        queryset=PurchaseOrder.objects.all(),
        source='purchase_order',
        write_only=True,
        required=False,
    )
    batches = serializers.SerializerMethodField(read_only=True)

    def validate_quantity(self, value):
        if value <= 0:
            raise serializers.ValidationError('Quantity must be greater than zero.')
        return value

    def validate_unit_price(self, value):
        if value < 0:
            raise serializers.ValidationError('Unit price cannot be negative.')
        return value

    def get_batches(self, obj):
        # Uses prefetched `batch_set` on PurchaseOrderViewSet to avoid N+1 queries
        return BatchSerializer(obj.batch_set.all(), many=True).data

    class Meta:
        model = PurchaseOrderItem
        fields = [
            'id',
            'product',
            'product_id',
            'purchase_order_id',
            'quantity',
            'unit_price',
            'created_at',
            'updated_at',
            'batches',
        ]


class PurchaseOrderSerializer(serializers.ModelSerializer):
    items = PurchaseOrderItemSerializer(many=True, read_only=True)
    manufacturer = ManufacturerSerializer(read_only=True)
    manufacturer_id = serializers.PrimaryKeyRelatedField(
        queryset=Manufacturer.objects.all(), source='manufacturer', write_only=True
    )
    manufacturer_name = serializers.CharField(source='manufacturer.name', read_only=True)
    total_amount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=0)

    class Meta:
        model = PurchaseOrder
        fields = [
            'id',
            'manufacturer',
            'manufacturer_id',
            'manufacturer_name',
            'order_date',
            'total_amount',
            'status',
            'payment_due_date',
            'payment_status',
            'remarks',
            'created_by',
            'created_at',
            'updated_at',
            'items',
        ]
        read_only_fields = ['created_by', 'created_at', 'updated_at']


class ReceiveBatchInputSerializer(serializers.Serializer):
    batch_number = serializers.CharField(max_length=100, allow_blank=False)
    manufacture_date = serializers.DateField()
    expiry_date = serializers.DateField()
    quantity = serializers.IntegerField(min_value=1)
    coa_reference = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    qc_status = serializers.ChoiceField(
        choices=['approved', 'quarantined', 'recalled'], required=False, default='approved'
    )


class ReceiveItemInputSerializer(serializers.Serializer):
    purchase_order_item_id = serializers.IntegerField()
    batches = ReceiveBatchInputSerializer(many=True, allow_empty=False)


class PurchaseOrderReceiveSerializer(serializers.Serializer):
    items = ReceiveItemInputSerializer(many=True, allow_empty=False)


class SaleOrderItemSerializer(serializers.ModelSerializer):
    product = ProductSerializer(read_only=True)
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.all(), source='product', write_only=True
    )
    batch = BatchSerializer(read_only=True)
    batch_id = serializers.PrimaryKeyRelatedField(
        queryset=Batch.objects.all(), source='batch', write_only=True
    )
    sale_order_id = serializers.PrimaryKeyRelatedField(
        queryset=SaleOrder.objects.all(),
        source='sale_order',
        write_only=True,
        required=False,
    )

    def validate_quantity(self, value):
        if value <= 0:
            raise serializers.ValidationError('Quantity must be greater than zero.')
        return value

    def validate_unit_price(self, value):
        if value < 0:
            raise serializers.ValidationError('Unit price cannot be negative.')
        return value

    class Meta:
        model = SaleOrderItem
        fields = [
            'id',
            'product',
            'product_id',
            'batch',
            'batch_id',
            'sale_order_id',
            'quantity',
            'unit_price',
            'created_at',
            'updated_at',
        ]


class SaleOrderSerializer(serializers.ModelSerializer):
    items = SaleOrderItemSerializer(many=True, read_only=True)
    customer = CustomerSerializer(read_only=True)
    customer_id = serializers.PrimaryKeyRelatedField(
        queryset=Customer.objects.all(), source='customer', write_only=True
    )
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    total_amount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=0)
    invoice_id = serializers.SerializerMethodField(read_only=True)
    invoice_number = serializers.SerializerMethodField(read_only=True)

    def get_invoice_id(self, obj):
        try:
            return obj.invoice.id
        except Exception:
            return None

    def get_invoice_number(self, obj):
        try:
            return obj.invoice.invoice_number
        except Exception:
            return None

    class Meta:
        model = SaleOrder
        fields = [
            'id',
            'customer',
            'customer_id',
            'customer_name',
            'order_date',
            'total_amount',
            'status',
            'payment_due_date',
            'payment_status',
            'prescribing_doctor',
            'prescription_reference',
            'remarks',
            'invoice_id',
            'invoice_number',
            'created_by',
            'created_at',
            'updated_at',
            'items',
        ]
        read_only_fields = ['created_by', 'created_at', 'updated_at']


class InventoryTransactionSerializer(serializers.ModelSerializer):
    batch = BatchSerializer(read_only=True)
    batch_id = serializers.PrimaryKeyRelatedField(
        queryset=Batch.objects.all(), source='batch', write_only=True
    )
    product_name = serializers.CharField(source='batch.product.name', read_only=True)
    batch_number = serializers.CharField(source='batch.batch_number', read_only=True)

    class Meta:
        model = InventoryTransaction
        fields = [
            'id',
            'batch',
            'batch_id',
            'batch_number',
            'product_name',
            'transaction_type',
            'quantity',
            'date',
            'reference_type',
            'reference_id',
            'user',
            'remarks',
        ]


class BatchAdjustStockSerializer(serializers.Serializer):
    delta = serializers.IntegerField()
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default='')

    def validate_delta(self, value):
        if value == 0:
            raise serializers.ValidationError('Adjustment delta cannot be zero.')
        return value


class PaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payment
        fields = '__all__'


class AuditLogSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)

    class Meta:
        model = AuditLog
        fields = [
            'id',
            'user',
            'username',
            'action',
            'model_name',
            'object_id',
            'before_state',
            'after_state',
            'timestamp',
            'remarks',
        ]
