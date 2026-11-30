from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CompanyProfileView,
    GovIntegrationStatusView,
    GstinLookupView,
    IfscLookupView,
    InvoiceViewSet,
    PaymentReceiptViewSet,
    PincodeLookupView,
    ReceivablesAgingReportView,
)

router = DefaultRouter()
router.register(r'invoices', InvoiceViewSet)
router.register(r'receipts', PaymentReceiptViewSet)

urlpatterns = [
    path('company-profile/', CompanyProfileView.as_view(), name='company-profile'),
    path('reports/receivables-aging/', ReceivablesAgingReportView.as_view(), name='receivables-aging-report'),
    path('gov/status/', GovIntegrationStatusView.as_view(), name='gov-integration-status'),
    path('lookup/gstin/<str:gstin>/', GstinLookupView.as_view(), name='lookup-gstin'),
    path('lookup/pincode/<str:pincode>/', PincodeLookupView.as_view(), name='lookup-pincode'),
    path('lookup/ifsc/<str:ifsc>/', IfscLookupView.as_view(), name='lookup-ifsc'),
    path('', include(router.urls)),
]
