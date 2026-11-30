from datetime import timedelta
from decimal import Decimal

from django.db.models import F, Q, Sum
from django.db.models.deletion import ProtectedError
from django.db.models.functions import Coalesce
from django.utils import timezone
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import filters, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from users.permissions import (
    AuditLogPermission,
    InventoryPermission,
    InventoryReportPermission,
    ManufacturerPermission,
    PaymentPermission,
    ProcurementPermission,
    SalesPermission,
)

from . import services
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
from .serializers import (
    AuditLogSerializer,
    BatchAdjustStockSerializer,
    BatchSerializer,
    CustomerSerializer,
    InventoryTransactionSerializer,
    ManufacturerSerializer,
    PaymentSerializer,
    ProductSerializer,
    PurchaseOrderItemSerializer,
    PurchaseOrderReceiveSerializer,
    PurchaseOrderSerializer,
    SaleOrderItemSerializer,
    SaleOrderSerializer,
)

PRODUCT_AUDIT_FIELDS = ('name', 'category', 'hsn_code', 'unit', 'is_active')


# Product ViewSet
class ProductViewSet(viewsets.ModelViewSet):
    """CRUD for pharmaceutical products."""

    queryset = Product.objects.all().order_by('name')
    serializer_class = ProductSerializer
    permission_classes = [InventoryPermission]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend, filters.OrderingFilter]
    search_fields = ['name', 'category', 'hsn_code']
    filterset_fields = ['is_active', 'category']
    ordering_fields = ['name', 'category', 'created_at']

    def perform_create(self, serializer):
        product = serializer.save()
        services.log_audit(
            user=self.request.user,
            action='create',
            instance=product,
            after_state=services.snapshot_instance(product, PRODUCT_AUDIT_FIELDS),
        )

    def perform_update(self, serializer):
        before = services.snapshot_instance(self.get_object(), PRODUCT_AUDIT_FIELDS)
        product = serializer.save()
        services.log_audit(
            user=self.request.user,
            action='update',
            instance=product,
            before_state=before,
            after_state=services.snapshot_instance(product, PRODUCT_AUDIT_FIELDS),
        )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        before = services.snapshot_instance(instance, PRODUCT_AUDIT_FIELDS)
        try:
            self.perform_destroy(instance)
        except ProtectedError:
            return Response(
                {'detail': 'Cannot delete this product because there are associated purchase orders, sales orders, or batches.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        services.log_audit(
            user=request.user,
            action='delete',
            instance=instance,
            before_state=before,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], url_path='inventory-stats')
    def inventory_stats(self, request, pk=None):
        product = self.get_object()
        today = timezone.localdate()

        # Current usable stock: active, QC-approved, and non-expired batches only
        current_stock = (
            Batch.objects.filter(
                product=product, status='active', qc_status='approved', expiry_date__gte=today
            )
            .aggregate(total=Sum('quantity'))['total']
            or 0
        )

        # Last quantity ordered (excluding cancelled POs)
        last_po_item = (
            PurchaseOrderItem.objects.filter(product=product)
            .exclude(purchase_order__status='cancelled')
            .order_by('-created_at')
            .first()
        )
        last_quantity_ordered = last_po_item.quantity if last_po_item else 0

        # Received totals derived from inbound PurchaseOrder transactions (not mutable remaining batch qty)
        in_txns = InventoryTransaction.objects.filter(
            batch__product=product,
            transaction_type='IN',
            reference_type='PurchaseOrder',
        ).order_by('-date')
        last_in_txn = in_txns.first()
        if last_in_txn:
            last_quantity_received = last_in_txn.quantity
            total_quantity_received = in_txns.aggregate(total=Sum('quantity'))['total'] or 0
        else:
            # Backward-compatible fallback for legacy batches created before IN transactions existed
            last_batch = Batch.objects.filter(product=product).order_by('-created_at').first()
            last_quantity_received = last_batch.quantity if last_batch else 0
            total_quantity_received = Batch.objects.filter(product=product).aggregate(total=Sum('quantity'))['total'] or 0

        # Total quantity ordered (excluding cancelled POs)
        total_quantity_ordered = (
            PurchaseOrderItem.objects.filter(product=product)
            .exclude(purchase_order__status='cancelled')
            .aggregate(total=Sum('quantity'))['total']
            or 0
        )

        # Total quantity sold (excluding cancelled SOs)
        total_quantity_sold = (
            SaleOrderItem.objects.filter(product=product)
            .exclude(sale_order__status='cancelled')
            .aggregate(total=Sum('quantity'))['total']
            or 0
        )

        batches = Batch.objects.filter(product=product).select_related('product').order_by('expiry_date', '-created_at')
        batch_data = BatchSerializer(batches, many=True).data

        transactions = (
            InventoryTransaction.objects.filter(batch__product=product)
            .select_related('batch__product', 'user')
            .order_by('-date')[:5]
        )
        transaction_data = InventoryTransactionSerializer(transactions, many=True).data

        po_ids = list(
            PurchaseOrderItem.objects.filter(product=product)
            .order_by('-created_at')
            .values_list('purchase_order_id', flat=True)
            .distinct()[:5]
        )
        purchase_orders = (
            PurchaseOrder.objects.filter(id__in=po_ids)
            .select_related('manufacturer')
            .prefetch_related('items__product', 'items__batch_set')
            .order_by('-order_date', '-id')
        )
        purchase_order_data = PurchaseOrderSerializer(purchase_orders, many=True).data

        so_ids = list(
            SaleOrderItem.objects.filter(product=product)
            .order_by('-created_at')
            .values_list('sale_order_id', flat=True)
            .distinct()[:5]
        )
        sale_orders = (
            SaleOrder.objects.filter(id__in=so_ids)
            .select_related('customer')
            .prefetch_related('items__product', 'items__batch__product')
            .order_by('-order_date', '-id')
        )
        sale_order_data = SaleOrderSerializer(sale_orders, many=True).data

        return Response({
            'product': ProductSerializer(product).data,
            'current_stock': current_stock,
            'last_quantity_ordered': last_quantity_ordered,
            'last_quantity_received': last_quantity_received,
            'total_quantity_ordered': total_quantity_ordered,
            'total_quantity_received': total_quantity_received,
            'total_quantity_sold': total_quantity_sold,
            'batches': batch_data,
            'recent_transactions': transaction_data,
            'recent_purchase_orders': purchase_order_data,
            'recent_sale_orders': sale_order_data,
        })


# Manufacturer ViewSet
class ManufacturerViewSet(viewsets.ModelViewSet):
    """CRUD for manufacturers."""

    queryset = Manufacturer.objects.all().order_by('name')
    serializer_class = ManufacturerSerializer
    permission_classes = [ManufacturerPermission]
    filter_backends = [filters.SearchFilter]
    search_fields = ['name', 'gstin', 'drug_license_number']

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
        except ProtectedError:
            return Response(
                {'detail': 'Cannot delete this manufacturer because there are associated purchase orders.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductsByManufacturerView(APIView):
    permission_classes = [InventoryPermission]

    def get(self, request):
        manufacturer_id = request.query_params.get('manufacturer')
        if not manufacturer_id:
            return Response({'detail': 'Manufacturer ID is required.'}, status=status.HTTP_400_BAD_REQUEST)
        product_ids = (
            PurchaseOrderItem.objects.filter(purchase_order__manufacturer_id=manufacturer_id)
            .values_list('product_id', flat=True)
            .distinct()
        )
        products = Product.objects.filter(id__in=product_ids).order_by('name')
        serializer = ProductSerializer(products, many=True)
        return Response(serializer.data)


# Customer ViewSet
class CustomerViewSet(viewsets.ModelViewSet):
    """CRUD for customers (hospitals/clinics/distributors/patients)."""

    queryset = Customer.objects.all().order_by('name')
    serializer_class = CustomerSerializer
    permission_classes = [SalesPermission]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ['name', 'gstin', 'phone', 'drug_license_number']
    filterset_fields = ['customer_type']

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
        except ProtectedError:
            return Response(
                {'detail': 'Cannot delete this customer because there are associated sales orders or invoices.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


# PurchaseOrder ViewSet
class PurchaseOrderViewSet(viewsets.ModelViewSet):
    """CRUD for purchase orders with atomic nested item creation/updates and receiving."""

    queryset = (
        PurchaseOrder.objects.all()
        .select_related('manufacturer', 'created_by')
        .prefetch_related('items__product', 'items__batch_set__product')
        .order_by('-order_date', '-id')
    )
    serializer_class = PurchaseOrderSerializer
    permission_classes = [ProcurementPermission]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend, filters.OrderingFilter]
    search_fields = ['manufacturer__name', 'status']
    filterset_fields = ['status', 'payment_status', 'manufacturer']
    ordering_fields = ['order_date', 'total_amount', 'created_at']

    def create(self, request, *args, **kwargs):
        data = request.data.copy()
        items_data = data.pop('items', [])
        if data.get('payment_due_date') == '':
            data['payment_due_date'] = None

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)

        validated_items = []
        for item in items_data:
            item_serializer = PurchaseOrderItemSerializer(data=item)
            item_serializer.is_valid(raise_exception=True)
            validated_items.append(item_serializer.validated_data)

        po = services.create_purchase_order(
            user=request.user,
            validated_order_data=serializer.validated_data,
            validated_items=validated_items,
        )
        po = self.get_queryset().get(pk=po.pk)
        return Response(self.get_serializer(po).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        data = request.data.copy()
        has_items = 'items' in data
        items_data = data.pop('items', None) if has_items else None
        if data.get('payment_due_date') == '':
            data['payment_due_date'] = None

        serializer = self.get_serializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)

        validated_items = None
        if has_items:
            validated_items = []
            for item in items_data or []:
                item_serializer = PurchaseOrderItemSerializer(data=item)
                item_serializer.is_valid(raise_exception=True)
                validated_items.append(item_serializer.validated_data)

        po = services.update_purchase_order(
            user=request.user,
            po=instance,
            validated_order_data=serializer.validated_data,
            validated_items=validated_items,
        )
        po = self.get_queryset().get(pk=po.pk)
        return Response(self.get_serializer(po).data)

    def destroy(self, request, *args, **kwargs):
        po = self.get_object()
        if po.status == 'received':
            return Response(
                {'detail': 'Cannot delete a received purchase order because batches have already been stocked.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        before = services.snapshot_instance(po, services.PO_AUDIT_FIELDS)
        services.log_audit(user=request.user, action='delete', instance=po, before_state=before)
        po.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], url_path='receive')
    def receive(self, request, pk=None):
        """Mark PO as received and enter validated batch details for each item."""
        po = self.get_object()
        input_serializer = PurchaseOrderReceiveSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)

        po = services.receive_purchase_order(
            user=request.user,
            po=po,
            validated_items_data=input_serializer.validated_data['items'],
        )
        po = self.get_queryset().get(pk=po.pk)
        return Response(self.get_serializer(po).data)


# PurchaseOrderItem ViewSet
class PurchaseOrderItemViewSet(viewsets.ModelViewSet):
    """CRUD for purchase order items."""

    queryset = PurchaseOrderItem.objects.select_related('product', 'purchase_order').prefetch_related('batch_set')
    serializer_class = PurchaseOrderItemSerializer
    permission_classes = [ProcurementPermission]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['purchase_order', 'product']


# Batch ViewSet
class BatchViewSet(viewsets.ModelViewSet):
    """CRUD for product batches/lots, ordered FEFO (earliest expiry first)."""

    queryset = Batch.objects.select_related('product').order_by('expiry_date', 'id')
    serializer_class = BatchSerializer
    permission_classes = [InventoryPermission]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend, filters.OrderingFilter]
    search_fields = ['batch_number', 'product__name']
    filterset_fields = ['product', 'status', 'qc_status', 'expiry_date']
    ordering_fields = ['expiry_date', 'manufacture_date', 'quantity', 'created_at']

    def get_queryset(self):
        qs = super().get_queryset()
        available_only = self.request.query_params.get('available_only', '').lower()
        if available_only in ('1', 'true', 'yes'):
            qs = qs.filter(
                status='active',
                qc_status='approved',
                quantity__gt=0,
                expiry_date__gte=timezone.localdate(),
            )
        return qs

    @action(detail=True, methods=['post'], url_path='adjust-stock')
    def adjust_stock(self, request, pk=None):
        """Controlled stock adjustment with ledger and audit trail."""
        batch = self.get_object()
        serializer = BatchAdjustStockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        batch = services.adjust_batch_stock(
            user=request.user,
            batch=batch,
            delta=serializer.validated_data['delta'],
            remarks=serializer.validated_data.get('remarks', ''),
        )
        return Response(BatchSerializer(batch).data)


# SaleOrder ViewSet
class SaleOrderViewSet(viewsets.ModelViewSet):
    """CRUD for sale orders with atomic stock validation, deduction, and reversal on cancel/delete."""

    queryset = (
        SaleOrder.objects.all()
        .select_related('customer', 'created_by', 'invoice')
        .prefetch_related('items__product', 'items__batch__product')
        .order_by('-order_date', '-id')
    )
    serializer_class = SaleOrderSerializer
    permission_classes = [SalesPermission]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend, filters.OrderingFilter]
    search_fields = ['customer__name', 'status']
    filterset_fields = ['status', 'payment_status', 'customer']
    ordering_fields = ['order_date', 'total_amount', 'created_at']

    def create(self, request, *args, **kwargs):
        data = request.data.copy()
        items_data = data.pop('items', [])
        if data.get('payment_due_date') == '':
            data['payment_due_date'] = None

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)

        validated_items = []
        for item in items_data:
            item_serializer = SaleOrderItemSerializer(data=item)
            item_serializer.is_valid(raise_exception=True)
            validated_items.append(item_serializer.validated_data)

        sale_order = services.create_sale_order(
            user=request.user,
            validated_order_data=serializer.validated_data,
            validated_items=validated_items,
        )
        sale_order = self.get_queryset().get(pk=sale_order.pk)
        return Response(self.get_serializer(sale_order).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        data = request.data.copy()
        has_items = 'items' in data
        items_data = data.pop('items', None) if has_items else None
        if data.get('payment_due_date') == '':
            data['payment_due_date'] = None

        serializer = self.get_serializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)

        validated_items = None
        if has_items:
            validated_items = []
            for item in items_data or []:
                item_serializer = SaleOrderItemSerializer(data=item)
                item_serializer.is_valid(raise_exception=True)
                validated_items.append(item_serializer.validated_data)

        sale_order = services.update_sale_order(
            user=request.user,
            sale_order=instance,
            validated_order_data=serializer.validated_data,
            validated_items=validated_items,
        )
        sale_order = self.get_queryset().get(pk=sale_order.pk)
        return Response(self.get_serializer(sale_order).data)

    def destroy(self, request, *args, **kwargs):
        sale_order = self.get_object()
        services.delete_sale_order(user=request.user, sale_order=sale_order)
        return Response(status=status.HTTP_204_NO_CONTENT)


# SaleOrderItem ViewSet
class SaleOrderItemViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only view for sale order items (mutations go through SaleOrderViewSet to keep stock consistent)."""

    queryset = SaleOrderItem.objects.select_related('sale_order', 'product', 'batch__product')
    serializer_class = SaleOrderItemSerializer
    permission_classes = [SalesPermission]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['sale_order', 'product', 'batch']


# InventoryTransaction ViewSet (Immutable Ledger)
class InventoryTransactionViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only ledger of all inventory movements (newest first)."""

    queryset = InventoryTransaction.objects.select_related('batch__product', 'user').order_by('-date', '-id')
    serializer_class = InventoryTransactionSerializer
    permission_classes = [InventoryReportPermission]
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter]
    filterset_fields = ['batch', 'transaction_type', 'user']
    ordering_fields = ['date', 'quantity']


# Payment ViewSet
class PaymentViewSet(viewsets.ModelViewSet):
    """CRUD for payments (payable/receivable)."""

    queryset = Payment.objects.all().order_by('-created_at')
    serializer_class = PaymentSerializer
    permission_classes = [PaymentPermission]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['payment_type', 'status', 'payment_date']


# AuditLog ViewSet (Admin Read-Only)
class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only view for compliance audit logs (Admin only)."""

    queryset = AuditLog.objects.select_related('user').order_by('-timestamp', '-id')
    serializer_class = AuditLogSerializer
    permission_classes = [AuditLogPermission]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['user', 'model_name', 'action']


# --- Smart Reports ---


class StockSummaryReportView(APIView):
    """Returns current stock summary per product and batch (FEFO order)."""

    permission_classes = [InventoryReportPermission]

    def get(self, request):
        summary = (
            Batch.objects.filter(status='active', quantity__gt=0)
            .values('product__id', 'product__name', 'batch_number', 'expiry_date')
            .annotate(total_quantity=Sum('quantity'))
            .order_by('product__name', 'expiry_date', 'batch_number')
        )
        return Response(list(summary))


class ExpiredStockReportView(APIView):
    """Returns expired and expiring-soon batches (default window: 30 days, configurable via ?days=90)."""

    permission_classes = [InventoryReportPermission]

    def get(self, request):
        raw_days = request.query_params.get('days', '30')
        try:
            days = int(raw_days)
            if days < 0 or days > 3650:
                raise ValueError
        except ValueError:
            return Response(
                {'detail': 'Query parameter `days` must be a non-negative integer.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        today = timezone.localdate()
        soon = today + timedelta(days=days)

        expired = (
            Batch.objects.filter(quantity__gt=0)
            .filter(Q(expiry_date__lt=today) | Q(status='expired'))
            .select_related('product')
            .order_by('expiry_date')
        )
        expiring_soon = (
            Batch.objects.filter(
                status='active',
                quantity__gt=0,
                expiry_date__gte=today,
                expiry_date__lte=soon,
            )
            .select_related('product')
            .order_by('expiry_date')
        )

        expired_data = BatchSerializer(expired, many=True).data
        expiring_soon_data = BatchSerializer(expiring_soon, many=True).data
        return Response({
            'days': days,
            'expired': expired_data,
            'expiring_soon': expiring_soon_data,
            'expired_count': len(expired_data),
            'expiring_soon_count': len(expiring_soon_data),
            'total_count': len(expired_data) + len(expiring_soon_data),
        })


class LowStockReportView(APIView):
    """
    Returns active products whose usable (active, QC-approved, non-expired) stock is
    at or below each product's reorder_level (or an explicit ?threshold=N override).
    """

    permission_classes = [InventoryReportPermission]

    def get(self, request):
        raw_threshold = request.query_params.get('threshold')
        threshold = None
        if raw_threshold is not None and raw_threshold != '':
            try:
                threshold = int(raw_threshold)
                if threshold < 0:
                    raise ValueError
            except ValueError:
                return Response(
                    {'detail': 'Query parameter `threshold` must be a non-negative integer.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        today = timezone.localdate()
        annotated = Product.objects.filter(is_active=True).annotate(
            total_quantity=Coalesce(
                Sum(
                    'batches__quantity',
                    filter=Q(
                        batches__status='active',
                        batches__qc_status='approved',
                        batches__expiry_date__gte=today,
                    ),
                ),
                0,
            )
        )
        if threshold is not None:
            low_products = annotated.filter(total_quantity__lte=threshold)
        else:
            low_products = annotated.filter(total_quantity__lte=F('reorder_level'))

        low_products = low_products.order_by('total_quantity', 'name')
        data = [
            {
                'product__id': p.id,
                'product__name': p.name,
                'category': p.category,
                'unit': p.unit,
                'reorder_level': p.reorder_level,
                'total_quantity': p.total_quantity,
            }
            for p in low_products
        ]
        return Response(data)


class OutstandingPaymentsReportView(APIView):
    """Returns outstanding payables and receivables (including unpaid GST invoices)."""

    permission_classes = [InventoryReportPermission]

    def get(self, request):
        from billing.models import Invoice

        payables = Payment.objects.filter(payment_type='payable', status='pending').order_by('payment_date', '-created_at')
        receivables = Payment.objects.filter(payment_type='receivable', status='pending').order_by('payment_date', '-created_at')

        total_payables = payables.aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        payment_receivables = receivables.aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

        unpaid_invoices = Invoice.objects.filter(status__in=['issued', 'partially_paid'])
        unpaid_invoices_total = sum((inv.balance_due for inv in unpaid_invoices), Decimal('0.00'))

        # Avoid double-counting when receivables are tracked through invoices vs legacy payments
        total_receivables = payment_receivables + unpaid_invoices_total
        total_outstanding = total_payables + total_receivables

        return Response({
            'payables': PaymentSerializer(payables, many=True).data,
            'receivables': PaymentSerializer(receivables, many=True).data,
            'total_payables': str(total_payables),
            'total_receivables': str(total_receivables),
            'unpaid_invoices_total': str(unpaid_invoices_total),
            'total': str(total_outstanding),
        })


class InventoryMovementReportView(APIView):
    """Returns inventory movement history for a product or batch (newest first)."""

    permission_classes = [InventoryReportPermission]

    def get(self, request):
        product_id = request.query_params.get('product_id')
        batch_id = request.query_params.get('batch_id')
        qs = InventoryTransaction.objects.select_related('batch__product', 'user').order_by('-date', '-id')
        if batch_id:
            qs = qs.filter(batch_id=batch_id)
        elif product_id:
            qs = qs.filter(batch__product_id=product_id)
        return Response(InventoryTransactionSerializer(qs, many=True).data)
