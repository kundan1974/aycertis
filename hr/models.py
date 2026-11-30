from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import models

User = get_user_model()


class Employee(models.Model):
    """Pharma company employee profile with salary structure, statutory IDs, and leave quotas."""

    EMPLOYMENT_TYPE_CHOICES = [
        ('full_time', 'Full Time'),
        ('field_rep', 'Medical Representative (Field)'),
        ('part_time', 'Part Time'),
        ('contract', 'Contract'),
    ]
    STATUS_CHOICES = [
        ('active', 'Active'),
        ('on_leave', 'On Leave'),
        ('resigned', 'Resigned'),
        ('terminated', 'Terminated'),
    ]

    employee_code = models.CharField(max_length=30, unique=True)
    user = models.OneToOneField(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name='employee_profile'
    )
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100, blank=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=20, blank=True)
    department = models.CharField(max_length=100, blank=True)
    designation = models.CharField(max_length=100, blank=True)
    territory = models.CharField(max_length=120, blank=True, help_text='Sales territory for field reps / MRs')
    employment_type = models.CharField(max_length=20, choices=EMPLOYMENT_TYPE_CHOICES, default='full_time')
    date_of_joining = models.DateField()
    date_of_exit = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='active')

    # Monthly salary structure
    basic_salary = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    hra = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    da_allowance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    conveyance_allowance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    special_allowance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))

    # Statutory deductions configuration
    pf_applicable = models.BooleanField(default=True)
    esi_applicable = models.BooleanField(default=False)
    professional_tax = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal('200.00'))
    tds_monthly = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0.00'))

    # Banking & statutory IDs
    pan_number = models.CharField(max_length=20, blank=True)
    uan_number = models.CharField(max_length=30, blank=True)
    esic_number = models.CharField(max_length=30, blank=True)
    bank_name = models.CharField(max_length=120, blank=True)
    bank_account_number = models.CharField(max_length=60, blank=True)
    bank_ifsc = models.CharField(max_length=20, blank=True)

    # Annual leave quotas
    annual_cl_quota = models.PositiveIntegerField(default=12, help_text='Casual Leave quota/year')
    annual_sl_quota = models.PositiveIntegerField(default=8, help_text='Sick Leave quota/year')
    annual_el_quota = models.PositiveIntegerField(default=15, help_text='Earned/Privilege Leave quota/year')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @property
    def full_name(self) -> str:
        return f"{self.first_name} {self.last_name}".strip()

    @property
    def monthly_gross(self) -> Decimal:
        return (
            self.basic_salary
            + self.hra
            + self.da_allowance
            + self.conveyance_allowance
            + self.special_allowance
        ).quantize(Decimal('0.01'))

    def __str__(self):
        return f"{self.employee_code} - {self.full_name}"


class AttendanceRecord(models.Model):
    """Daily attendance & field check-in record for an employee."""

    STATUS_CHOICES = [
        ('present', 'Present'),
        ('field_visit', 'Field Visit (MR)'),
        ('half_day', 'Half Day'),
        ('on_leave', 'On Leave'),
        ('absent', 'Absent (LOP)'),
        ('holiday', 'Holiday'),
    ]

    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='attendance_records')
    date = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='present')
    check_in_time = models.TimeField(null=True, blank=True)
    check_out_time = models.TimeField(null=True, blank=True)
    location_note = models.CharField(max_length=255, blank=True)
    remarks = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('employee', 'date')
        ordering = ['-date', 'employee__employee_code']

    def __str__(self):
        return f"{self.employee.employee_code} - {self.date} ({self.status})"


class LeaveRequest(models.Model):
    """Employee leave application and approval workflow."""

    LEAVE_TYPE_CHOICES = [
        ('CL', 'Casual Leave'),
        ('SL', 'Sick Leave'),
        ('EL', 'Earned / Privilege Leave'),
        ('LOP', 'Loss of Pay'),
    ]
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('cancelled', 'Cancelled'),
    ]

    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='leave_requests')
    leave_type = models.CharField(max_length=10, choices=LEAVE_TYPE_CHOICES)
    start_date = models.DateField()
    end_date = models.DateField()
    days_count = models.DecimalField(max_digits=5, decimal_places=1)
    reason = models.TextField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    reviewed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='reviewed_leaves')
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_remarks = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.employee.employee_code} {self.leave_type} ({self.start_date} to {self.end_date})"


class Payslip(models.Model):
    """Monthly salary payslip with Indian statutory deductions (PF, ESI, PT, TDS) & LOP proration."""

    STATUS_CHOICES = [
        ('draft', 'Draft'),
        ('finalized', 'Finalized'),
        ('paid', 'Paid'),
    ]

    payslip_number = models.CharField(max_length=50, unique=True)
    employee = models.ForeignKey(Employee, on_delete=models.PROTECT, related_name='payslips')
    year = models.PositiveIntegerField()
    month = models.PositiveSmallIntegerField()

    working_days = models.PositiveSmallIntegerField(default=30)
    present_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal('30.0'))
    paid_leave_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal('0.0'))
    lop_days = models.DecimalField(max_digits=5, decimal_places=1, default=Decimal('0.0'))

    # Earnings
    basic_salary = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    hra = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    da_allowance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    conveyance_allowance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    special_allowance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    incentive_bonus = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    expense_reimbursement = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    gross_earnings = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))

    # Deductions
    pf_deduction = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    esi_deduction = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    professional_tax = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    tds_deduction = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    lop_deduction = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    other_deductions = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    total_deductions = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))

    net_salary = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='finalized')
    payment_date = models.DateField(null=True, blank=True)
    payment_reference = models.CharField(max_length=120, blank=True)
    remarks = models.TextField(blank=True)
    generated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('employee', 'year', 'month')
        ordering = ['-year', '-month', 'employee__employee_code']

    def __str__(self):
        return f"{self.payslip_number} ({self.employee.full_name})"


class ExpenseClaim(models.Model):
    """Pharma field TA/DA (Travel & Daily Allowance) and operational expense claims."""

    CATEGORY_CHOICES = [
        ('travel', 'Travel / Fuel (TA)'),
        ('daily_allowance', 'Daily Allowance (DA)'),
        ('lodging', 'Hotel / Lodging'),
        ('client_meeting', 'Doctor / Hospital Meeting'),
        ('courier', 'Sample Courier / Logistics'),
        ('other', 'Other'),
    ]
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('reimbursed', 'Reimbursed'),
    ]

    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='expense_claims')
    claim_date = models.DateField()
    category = models.CharField(max_length=30, choices=CATEGORY_CHOICES, default='travel')
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    description = models.TextField()
    bill_reference = models.CharField(max_length=120, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    reviewed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='reviewed_expenses')
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_remarks = models.TextField(blank=True)
    included_in_payslip = models.ForeignKey(
        Payslip, on_delete=models.SET_NULL, null=True, blank=True, related_name='reimbursed_expenses'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-claim_date', '-id']

    def __str__(self):
        return f"{self.employee.employee_code} ₹{self.amount} ({self.category})"
