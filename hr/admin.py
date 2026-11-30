from django.contrib import admin

from .models import AttendanceRecord, Employee, ExpenseClaim, LeaveRequest, Payslip


@admin.register(Employee)
class EmployeeAdmin(admin.ModelAdmin):
    list_display = ('employee_code', 'first_name', 'last_name', 'department', 'designation', 'employment_type', 'status')
    list_filter = ('status', 'department', 'employment_type')
    search_fields = ('employee_code', 'first_name', 'last_name', 'email')


@admin.register(AttendanceRecord)
class AttendanceRecordAdmin(admin.ModelAdmin):
    list_display = ('employee', 'date', 'status', 'check_in_time', 'check_out_time', 'location_note')
    list_filter = ('status', 'date')


@admin.register(LeaveRequest)
class LeaveRequestAdmin(admin.ModelAdmin):
    list_display = ('employee', 'leave_type', 'start_date', 'end_date', 'days_count', 'status')
    list_filter = ('leave_type', 'status')


@admin.register(ExpenseClaim)
class ExpenseClaimAdmin(admin.ModelAdmin):
    list_display = ('employee', 'claim_date', 'category', 'amount', 'status', 'bill_reference')
    list_filter = ('category', 'status')


@admin.register(Payslip)
class PayslipAdmin(admin.ModelAdmin):
    list_display = ('payslip_number', 'employee', 'year', 'month', 'gross_earnings', 'total_deductions', 'net_salary', 'status')
    list_filter = ('year', 'month', 'status')
