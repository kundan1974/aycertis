from decimal import Decimal

from django.utils import timezone
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import filters, mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from users.permissions import (
    InventoryReportPermission,
    IsAdminRole,
    PaymentPermission,
    SalesPermission,
)

from . import gov_integrations, services
from .models import CompanyProfile, Invoice, PaymentReceipt
from .serializers import (
    CompanyProfileSerializer,
    EwayBillActionSerializer,
    InvoiceGenerateSerializer,
    InvoiceSerializer,
    InvoiceTransportSerializer,
    PaymentReceiptSerializer,
)


class CompanyProfileView(APIView):
    """Get or update seller company profile printed on GST Tax Invoices & Receipts."""

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [InventoryReportPermission()]
        return [IsAdminRole()]

    def get(self, request):
        profile = CompanyProfile.get_solo()
        return Response(CompanyProfileSerializer(profile).data)

    def put(self, request):
        profile = CompanyProfile.get_solo()
        serializer = CompanyProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def patch(self, request):
        return self.put(request)


class InvoiceViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """List, view, generate, and cancel GST Tax Invoices."""

    queryset = (
        Invoice.objects.select_related('customer', 'sale_order', 'created_by')
        .prefetch_related('items', 'receipts__received_by')
        .order_by('-invoice_date', '-id')
    )
    serializer_class = InvoiceSerializer
    permission_classes = [SalesPermission]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend, filters.OrderingFilter]
    search_fields = ['invoice_number', 'customer__name', 'sale_order__id']
    filterset_fields = ['status', 'customer', 'is_interstate']
    ordering_fields = ['invoice_date', 'due_date', 'total_amount']

    def create(self, request, *args, **kwargs):
        data = request.data.copy()
        for date_field in ('invoice_date', 'due_date'):
            if data.get(date_field) == '':
                data[date_field] = None

        input_serializer = InvoiceGenerateSerializer(data=data)
        input_serializer.is_valid(raise_exception=True)
        vd = input_serializer.validated_data

        invoice = services.generate_invoice_for_sale_order(
            user=request.user,
            sale_order_id=vd['sale_order_id'],
            invoice_date=vd.get('invoice_date'),
            due_date=vd.get('due_date'),
            discount_amount=vd.get('discount_amount', Decimal('0.00')),
            notes=vd.get('notes', ''),
        )
        invoice = self.get_queryset().get(pk=invoice.pk)
        return Response(InvoiceSerializer(invoice).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], permission_classes=[IsAdminRole], url_path='cancel')
    def cancel(self, request, pk=None):
        invoice = self.get_object()
        reason = request.data.get('reason', '')
        invoice = services.cancel_invoice(user=request.user, invoice=invoice, reason=reason)
        invoice = self.get_queryset().get(pk=invoice.pk)
        return Response(InvoiceSerializer(invoice).data)

    @action(detail=True, methods=['patch'], permission_classes=[SalesPermission], url_path='transport')
    def transport(self, request, pk=None):
        invoice = self.get_object()
        serializer = InvoiceTransportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        invoice = services.update_invoice_transport(
            user=request.user,
            invoice=invoice,
            transport_data=serializer.validated_data,
        )
        invoice = self.get_queryset().get(pk=invoice.pk)
        return Response(InvoiceSerializer(invoice).data)

    @action(detail=True, methods=['get'], permission_classes=[SalesPermission], url_path='eway-bill-json')
    def eway_bill_json(self, request, pk=None):
        invoice = self.get_object()
        payload = gov_integrations.build_nic_eway_bill_json(invoice)
        return Response(payload)

    @action(detail=True, methods=['post'], permission_classes=[SalesPermission], url_path='generate-eway-bill')
    def generate_eway_bill(self, request, pk=None):
        invoice = self.get_object()
        data = request.data.copy()
        if data.get('eway_bill_valid_upto') == '':
            data['eway_bill_valid_upto'] = None
        serializer = EwayBillActionSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data

        transport_data = {
            k: vd[k]
            for k in services.TRANSPORT_FIELDS
            if k in vd
        }
        invoice = services.generate_or_record_eway_bill(
            user=request.user,
            invoice=invoice,
            mode=vd['mode'],
            transport_data=transport_data or None,
            manual_ewb_number=vd.get('eway_bill_number', ''),
            manual_valid_upto=vd.get('eway_bill_valid_upto'),
        )
        invoice = self.get_queryset().get(pk=invoice.pk)
        return Response(InvoiceSerializer(invoice).data)

    @action(detail=True, methods=['post'], permission_classes=[IsAdminRole], url_path='cancel-eway-bill')
    def cancel_eway_bill(self, request, pk=None):
        invoice = self.get_object()
        reason = request.data.get('reason', '')
        invoice = services.cancel_eway_bill(user=request.user, invoice=invoice, reason=reason)
        invoice = self.get_queryset().get(pk=invoice.pk)
        return Response(InvoiceSerializer(invoice).data)


class PaymentReceiptViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """List, view, and record official payment receipts against invoices."""

    queryset = PaymentReceipt.objects.select_related('invoice__customer', 'received_by').order_by('-payment_date', '-id')
    serializer_class = PaymentReceiptSerializer
    permission_classes = [PaymentPermission]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ['receipt_number', 'invoice__invoice_number', 'invoice__customer__name', 'reference_number']
    filterset_fields = ['invoice', 'payment_mode', 'payment_date']

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data

        receipt = services.record_payment_receipt(
            user=request.user,
            invoice_id=vd['invoice_id'],
            amount=vd['amount'],
            payment_date=vd.get('payment_date'),
            payment_mode=vd.get('payment_mode', 'bank_transfer'),
            reference_number=vd.get('reference_number', ''),
            remarks=vd.get('remarks', ''),
        )
        receipt = self.get_queryset().get(pk=receipt.pk)
        return Response(self.get_serializer(receipt).data, status=status.HTTP_201_CREATED)


class ReceivablesAgingReportView(APIView):
    """
    Buckets unpaid/partially paid invoices by overdue days:
    current (not yet due), 1-30, 31-60, 61-90, and 90+ days overdue.
    """

    permission_classes = [InventoryReportPermission]

    def get(self, request):
        today = timezone.localdate()
        unpaid = (
            Invoice.objects.filter(status__in=['issued', 'partially_paid'])
            .select_related('customer')
            .order_by('due_date', 'invoice_date')
        )

        buckets = {
            'current': Decimal('0.00'),
            'days_1_30': Decimal('0.00'),
            'days_31_60': Decimal('0.00'),
            'days_61_90': Decimal('0.00'),
            'days_90_plus': Decimal('0.00'),
        }
        rows = []
        total_receivable = Decimal('0.00')

        for inv in unpaid:
            balance = inv.balance_due
            if balance <= 0:
                continue
            ref_due = inv.due_date or inv.invoice_date
            overdue_days = max(0, (today - ref_due).days)

            if overdue_days == 0:
                bucket = 'current'
            elif overdue_days <= 30:
                bucket = 'days_1_30'
            elif overdue_days <= 60:
                bucket = 'days_31_60'
            elif overdue_days <= 90:
                bucket = 'days_61_90'
            else:
                bucket = 'days_90_plus'

            buckets[bucket] += balance
            total_receivable += balance
            rows.append({
                'invoice_id': inv.id,
                'invoice_number': inv.invoice_number,
                'customer_id': inv.customer_id,
                'customer_name': inv.customer.name,
                'customer_type': inv.customer.customer_type,
                'invoice_date': inv.invoice_date.isoformat(),
                'due_date': ref_due.isoformat(),
                'total_amount': str(inv.total_amount),
                'amount_paid': str(inv.amount_paid),
                'balance_due': str(balance),
                'overdue_days': overdue_days,
                'bucket': bucket,
            })

        return Response({
            'as_of': today.isoformat(),
            'total_receivable': str(total_receivable),
            'buckets': {k: str(v) for k, v in buckets.items()},
            'invoices': rows,
        })


class GovIntegrationStatusView(APIView):
    """Return active GSP configuration status without exposing any credentials."""

    permission_classes = [InventoryReportPermission]

    def get(self, request):
        return Response(gov_integrations.get_gsp_status())


class GstinLookupView(APIView):
    """Validate GSTIN (Mod-36) locally and fetch legal name/address via configured GSP."""

    permission_classes = [InventoryReportPermission]

    def get(self, request, gstin):
        return Response(gov_integrations.lookup_gstin(gstin))


class PincodeLookupView(APIView):
    """Free official India Post PIN Code lookup returning city, state, and GST state code."""

    permission_classes = [IsAuthenticated]

    def get(self, request, pincode):
        return Response(gov_integrations.lookup_pincode(pincode))


class IfscLookupView(APIView):
    """Free RBI / Razorpay IFSC lookup returning bank name, branch, city, and state."""

    permission_classes = [IsAuthenticated]

    def get(self, request, ifsc):
        return Response(gov_integrations.lookup_ifsc(ifsc))
