from django.contrib import admin

from .models import CompanyProfile, Invoice, InvoiceItem, PaymentReceipt


@admin.register(CompanyProfile)
class CompanyProfileAdmin(admin.ModelAdmin):
    list_display = ('company_name', 'gstin', 'state_code', 'drug_license_number', 'updated_at')


class InvoiceItemInline(admin.TabularInline):
    model = InvoiceItem
    extra = 0
    readonly_fields = ('taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'line_total')


@admin.register(Invoice)
class InvoiceAdmin(admin.ModelAdmin):
    list_display = ('invoice_number', 'customer', 'invoice_date', 'due_date', 'total_amount', 'amount_paid', 'status')
    list_filter = ('status', 'is_interstate')
    search_fields = ('invoice_number', 'customer__name')
    inlines = [InvoiceItemInline]


@admin.register(PaymentReceipt)
class PaymentReceiptAdmin(admin.ModelAdmin):
    list_display = ('receipt_number', 'invoice', 'payment_date', 'amount', 'payment_mode', 'reference_number')
    list_filter = ('payment_mode',)
    search_fields = ('receipt_number', 'invoice__invoice_number', 'reference_number')
