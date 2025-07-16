from django.shortcuts import render
from rest_framework import viewsets, filters, status
from rest_framework.response import Response
from rest_framework.decorators import action
from django_filters.rest_framework import DjangoFilterBackend
from django.db.models.deletion import ProtectedError
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView
from .models import (
    Product, Manufacturer, Customer, PurchaseOrder, PurchaseOrderItem, Batch,
    SaleOrder, SaleOrderItem, InventoryTransaction, Payment, AuditLog
)
from .serializers import (
    ProductSerializer, ManufacturerSerializer, CustomerSerializer,
    PurchaseOrderSerializer, PurchaseOrderItemSerializer, BatchSerializer,
    SaleOrderSerializer, SaleOrderItemSerializer, InventoryTransactionSerializer,
    PaymentSerializer, AuditLogSerializer
)
from django.db import transaction

# Product ViewSet
class ProductViewSet(viewsets.ModelViewSet):
    """CRUD for pharmaceutical products."""
    queryset = Product.objects.all()
    serializer_class = ProductSerializer
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ["name", "category", "hsn_code"]
    filterset_fields = ["is_active", "category"]

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
        except ProtectedError:
            return Response(
                {"detail": "Cannot delete this product because there are associated purchase orders, sales orders, or batches."},
                status=status.HTTP_400_BAD_REQUEST
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], url_path='inventory-stats')
    def inventory_stats(self, request, pk=None):
        from django.db.models import Sum, Max
        product = self.get_object()
        # Current stock
        current_stock = Batch.objects.filter(product=product, status='active').aggregate(total=Sum('quantity'))['total'] or 0
        # Last quantity ordered
        last_po_item = PurchaseOrderItem.objects.filter(product=product).order_by('-created_at').first()
        last_quantity_ordered = last_po_item.quantity if last_po_item else 0
        # Last quantity received
        last_batch = Batch.objects.filter(product=product).order_by('-created_at').first()
        last_quantity_received = last_batch.quantity if last_batch else 0
        # Total quantity ordered
        total_quantity_ordered = PurchaseOrderItem.objects.filter(product=product).aggregate(total=Sum('quantity'))['total'] or 0
        # Total quantity received
        total_quantity_received = Batch.objects.filter(product=product).aggregate(total=Sum('quantity'))['total'] or 0
        # Total quantity sold
        total_quantity_sold = SaleOrderItem.objects.filter(product=product).aggregate(total=Sum('quantity'))['total'] or 0
        # All batches
        batches = Batch.objects.filter(product=product).order_by('-created_at')
        batch_data = BatchSerializer(batches, many=True).data
        # Last 5 inventory transactions
        transactions = InventoryTransaction.objects.filter(batch__product=product).order_by('-date')[:5]
        transaction_data = InventoryTransactionSerializer(transactions, many=True).data
        # Last 5 purchase orders
        po_items = PurchaseOrderItem.objects.filter(product=product).order_by('-created_at')[:5]
        po_ids = list(po_items.values_list('purchase_order_id', flat=True))
        purchase_orders = PurchaseOrder.objects.filter(id__in=po_ids)
        purchase_order_data = PurchaseOrderSerializer(purchase_orders, many=True).data
        # Last 5 sale orders
        so_items = SaleOrderItem.objects.filter(product=product).order_by('-created_at')[:5]
        so_ids = list(so_items.values_list('sale_order_id', flat=True))
        sale_orders = SaleOrder.objects.filter(id__in=so_ids)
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
    queryset = Manufacturer.objects.all()
    serializer_class = ManufacturerSerializer
    filter_backends = [filters.SearchFilter]
    search_fields = ["name", "gstin"]

class ProductsByManufacturerView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        manufacturer_id = request.query_params.get('manufacturer')
        if not manufacturer_id:
            return Response({"detail": "Manufacturer ID is required."}, status=400)
        # Get all products that have ever been included in a purchase order from this manufacturer
        product_ids = PurchaseOrderItem.objects.filter(
            purchase_order__manufacturer_id=manufacturer_id
        ).values_list('product_id', flat=True).distinct()
        products = Product.objects.filter(id__in=product_ids)
        serializer = ProductSerializer(products, many=True)
        return Response(serializer.data)

# Customer ViewSet
class CustomerViewSet(viewsets.ModelViewSet):
    """CRUD for customers (hospitals/distributors)."""
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer
    filter_backends = [filters.SearchFilter]
    search_fields = ["name", "gstin"]

# PurchaseOrder ViewSet
class PurchaseOrderViewSet(viewsets.ModelViewSet):
    """CRUD for purchase orders. Supports nested creation of items."""
    queryset = PurchaseOrder.objects.all().prefetch_related('items')
    serializer_class = PurchaseOrderSerializer
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ["manufacturer__name", "status"]
    filterset_fields = ["status", "manufacturer"]

    def create(self, request, *args, **kwargs):
        # Support nested creation of items
        items_data = request.data.pop('items', [])
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        purchase_order = serializer.save(created_by=request.user)
        for item in items_data:
            item['purchase_order_id'] = purchase_order.id
            item_serializer = PurchaseOrderItemSerializer(data=item)
            item_serializer.is_valid(raise_exception=True)
            item_serializer.save()
        return Response(self.get_serializer(purchase_order).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='receive')
    def receive(self, request, pk=None):
        """Mark PO as received and enter batch details for each item."""
        po = self.get_object()
        if po.status == 'received':
            return Response({'detail': 'Purchase order already received.'}, status=status.HTTP_400_BAD_REQUEST)
        items_data = request.data.get('items', [])
        with transaction.atomic():
            for item_entry in items_data:
                poi_id = item_entry.get('purchase_order_item_id')
                batches = item_entry.get('batches', [])
                try:
                    poi = PurchaseOrderItem.objects.get(id=poi_id, purchase_order=po)
                except PurchaseOrderItem.DoesNotExist:
                    return Response({'detail': f'PurchaseOrderItem {poi_id} not found for this PO.'}, status=status.HTTP_400_BAD_REQUEST)
                for batch in batches:
                    batch_obj = Batch.objects.create(
                        product=poi.product,
                        batch_number=batch['batch_number'],
                        manufacture_date=batch['manufacture_date'],
                        expiry_date=batch['expiry_date'],
                        quantity=batch['quantity'],
                        purchase_order_item=poi,
                        status='active',
                    )
                    InventoryTransaction.objects.create(
                        batch=batch_obj,
                        transaction_type='IN',
                        quantity=batch['quantity'],
                        reference_type='PurchaseOrder',
                        reference_id=po.id,
                        user=request.user,
                        remarks=f"Received via PO-{po.id}"
                    )
            po.status = 'received'
            po.save()
        return Response(self.get_serializer(po).data)

# PurchaseOrderItem ViewSet
class PurchaseOrderItemViewSet(viewsets.ModelViewSet):
    """CRUD for purchase order items."""
    queryset = PurchaseOrderItem.objects.all()
    serializer_class = PurchaseOrderItemSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ["purchase_order", "product", "batch_number"]

# Batch ViewSet
class BatchViewSet(viewsets.ModelViewSet):
    """CRUD for product batches/lots."""
    queryset = Batch.objects.all()
    serializer_class = BatchSerializer
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ["batch_number", "product__name"]
    filterset_fields = ["product", "status", "expiry_date"]

# SaleOrder ViewSet
class SaleOrderViewSet(viewsets.ModelViewSet):
    """CRUD for sale orders. Supports nested creation of items."""
    queryset = SaleOrder.objects.all().prefetch_related('items')
    serializer_class = SaleOrderSerializer
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ["customer__name", "status"]
    filterset_fields = ["status", "customer"]

    def create(self, request, *args, **kwargs):
        # Support nested creation of items
        items_data = request.data.pop('items', [])
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        sale_order = serializer.save(created_by=request.user)
        for item in items_data:
            item['sale_order_id'] = sale_order.id
            item_serializer = SaleOrderItemSerializer(data=item)
            item_serializer.is_valid(raise_exception=True)
            item_serializer.save()
        return Response(self.get_serializer(sale_order).data, status=status.HTTP_201_CREATED)

# SaleOrderItem ViewSet
class SaleOrderItemViewSet(viewsets.ModelViewSet):
    """CRUD for sale order items."""
    queryset = SaleOrderItem.objects.all()
    serializer_class = SaleOrderItemSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ["sale_order", "product", "batch"]

# InventoryTransaction ViewSet
class InventoryTransactionViewSet(viewsets.ModelViewSet):
    """CRUD for inventory transactions (inbound, outbound, adjustments)."""
    queryset = InventoryTransaction.objects.all()
    serializer_class = InventoryTransactionSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ["batch", "transaction_type", "user"]

# Payment ViewSet
class PaymentViewSet(viewsets.ModelViewSet):
    """CRUD for payments (payable/receivable)."""
    queryset = Payment.objects.all()
    serializer_class = PaymentSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ["payment_type", "status", "payment_date"]

# AuditLog ViewSet (read-only)
class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only view for audit logs."""
    queryset = AuditLog.objects.all()
    serializer_class = AuditLogSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ["user", "model_name", "action"]

# --- Smart Reports ---
from rest_framework.views import APIView

class StockSummaryReportView(APIView):
    """Returns current stock summary per product and batch."""
    def get(self, request):
        from django.db.models import Sum
        summary = (
            Batch.objects.values('product__id', 'product__name', 'batch_number', 'expiry_date')
            .annotate(total_quantity=Sum('quantity'))
            .order_by('product__name', 'batch_number')
        )
        return Response(list(summary))

class ExpiredStockReportView(APIView):
    """Returns expired or expiring soon stock."""
    def get(self, request):
        from django.utils import timezone
        today = timezone.now().date()
        soon = today.replace(day=min(today.day+30,28))
        expired = Batch.objects.filter(expiry_date__lt=today)
        expiring_soon = Batch.objects.filter(expiry_date__gte=today, expiry_date__lte=soon)
        return Response({
            'expired': BatchSerializer(expired, many=True).data,
            'expiring_soon': BatchSerializer(expiring_soon, many=True).data
        })

class LowStockReportView(APIView):
    """Returns products with low stock (threshold=10)."""
    def get(self, request):
        from django.db.models import Sum
        threshold = int(request.query_params.get('threshold', 10))
        summary = (
            Batch.objects.values('product__id', 'product__name')
            .annotate(total_quantity=Sum('quantity'))
            .filter(total_quantity__lte=threshold)
        )
        return Response(list(summary))

class OutstandingPaymentsReportView(APIView):
    """Returns outstanding payables and receivables."""
    def get(self, request):
        payables = Payment.objects.filter(payment_type='payable', status='pending')
        receivables = Payment.objects.filter(payment_type='receivable', status='pending')
        return Response({
            'payables': PaymentSerializer(payables, many=True).data,
            'receivables': PaymentSerializer(receivables, many=True).data
        })

class InventoryMovementReportView(APIView):
    """Returns inventory movement history for a product or batch."""
    def get(self, request):
        product_id = request.query_params.get('product_id')
        batch_id = request.query_params.get('batch_id')
        qs = InventoryTransaction.objects.all()
        if batch_id:
            qs = qs.filter(batch_id=batch_id)
        elif product_id:
            qs = qs.filter(batch__product_id=product_id)
        return Response(InventoryTransactionSerializer(qs, many=True).data)
