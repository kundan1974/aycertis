from rest_framework import serializers

from .models import AttendanceRecord, Employee, ExpenseClaim, LeaveRequest, Payslip
from .services import compute_leave_balance


class EmployeeSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(read_only=True)
    monthly_gross = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    username = serializers.CharField(source='user.username', read_only=True)
    leave_balance = serializers.SerializerMethodField(read_only=True)

    def get_leave_balance(self, obj):
        return compute_leave_balance(obj)

    class Meta:
        model = Employee
        fields = [
            'id',
            'employee_code',
            'user',
            'username',
            'first_name',
            'last_name',
            'full_name',
            'email',
            'phone',
            'department',
            'designation',
            'territory',
            'employment_type',
            'date_of_joining',
            'date_of_exit',
            'status',
            'basic_salary',
            'hra',
            'da_allowance',
            'conveyance_allowance',
            'special_allowance',
            'monthly_gross',
            'pf_applicable',
            'esi_applicable',
            'professional_tax',
            'tds_monthly',
            'pan_number',
            'uan_number',
            'esic_number',
            'bank_name',
            'bank_account_number',
            'bank_ifsc',
            'annual_cl_quota',
            'annual_sl_quota',
            'annual_el_quota',
            'leave_balance',
            'created_at',
            'updated_at',
        ]


class AttendanceRecordSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.full_name', read_only=True)
    employee_code = serializers.CharField(source='employee.employee_code', read_only=True)
    employee_id = serializers.PrimaryKeyRelatedField(
        queryset=Employee.objects.all(), source='employee', write_only=True, required=False
    )

    class Meta:
        model = AttendanceRecord
        fields = [
            'id',
            'employee',
            'employee_id',
            'employee_code',
            'employee_name',
            'date',
            'status',
            'check_in_time',
            'check_out_time',
            'location_note',
            'remarks',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['employee', 'created_at', 'updated_at']


class LeaveRequestSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.full_name', read_only=True)
    employee_code = serializers.CharField(source='employee.employee_code', read_only=True)
    reviewed_by_username = serializers.CharField(source='reviewed_by.username', read_only=True)
    employee_id = serializers.PrimaryKeyRelatedField(
        queryset=Employee.objects.all(), source='employee', write_only=True, required=False
    )
    is_half_day = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta:
        model = LeaveRequest
        fields = [
            'id',
            'employee',
            'employee_id',
            'employee_code',
            'employee_name',
            'leave_type',
            'start_date',
            'end_date',
            'days_count',
            'is_half_day',
            'reason',
            'status',
            'reviewed_by',
            'reviewed_by_username',
            'reviewed_at',
            'review_remarks',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'employee',
            'days_count',
            'status',
            'reviewed_by',
            'reviewed_at',
            'review_remarks',
            'created_at',
            'updated_at',
        ]


class ExpenseClaimSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.full_name', read_only=True)
    employee_code = serializers.CharField(source='employee.employee_code', read_only=True)
    reviewed_by_username = serializers.CharField(source='reviewed_by.username', read_only=True)
    payslip_number = serializers.CharField(source='included_in_payslip.payslip_number', read_only=True)
    employee_id = serializers.PrimaryKeyRelatedField(
        queryset=Employee.objects.all(), source='employee', write_only=True, required=False
    )

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('Claim amount must be greater than zero.')
        return value

    class Meta:
        model = ExpenseClaim
        fields = [
            'id',
            'employee',
            'employee_id',
            'employee_code',
            'employee_name',
            'claim_date',
            'category',
            'amount',
            'description',
            'bill_reference',
            'status',
            'reviewed_by',
            'reviewed_by_username',
            'reviewed_at',
            'review_remarks',
            'included_in_payslip',
            'payslip_number',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'employee',
            'status',
            'reviewed_by',
            'reviewed_at',
            'review_remarks',
            'included_in_payslip',
            'created_at',
            'updated_at',
        ]


class PayslipSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.full_name', read_only=True)
    employee_code = serializers.CharField(source='employee.employee_code', read_only=True)
    designation = serializers.CharField(source='employee.designation', read_only=True)
    department = serializers.CharField(source='employee.department', read_only=True)
    pan_number = serializers.CharField(source='employee.pan_number', read_only=True)
    uan_number = serializers.CharField(source='employee.uan_number', read_only=True)
    bank_name = serializers.CharField(source='employee.bank_name', read_only=True)
    bank_account_number = serializers.CharField(source='employee.bank_account_number', read_only=True)

    class Meta:
        model = Payslip
        fields = [
            'id',
            'payslip_number',
            'employee',
            'employee_code',
            'employee_name',
            'designation',
            'department',
            'pan_number',
            'uan_number',
            'bank_name',
            'bank_account_number',
            'year',
            'month',
            'working_days',
            'present_days',
            'paid_leave_days',
            'lop_days',
            'basic_salary',
            'hra',
            'da_allowance',
            'conveyance_allowance',
            'special_allowance',
            'incentive_bonus',
            'expense_reimbursement',
            'gross_earnings',
            'pf_deduction',
            'esi_deduction',
            'professional_tax',
            'tds_deduction',
            'lop_deduction',
            'other_deductions',
            'total_deductions',
            'net_salary',
            'status',
            'payment_date',
            'payment_reference',
            'remarks',
            'generated_by',
            'created_at',
            'updated_at',
        ]


class PayslipGenerateSerializer(serializers.Serializer):
    employee_id = serializers.IntegerField()
    year = serializers.IntegerField(min_value=2000, max_value=2100)
    month = serializers.IntegerField(min_value=1, max_value=12)
    incentive_bonus = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=0)
    other_deductions = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, default=0)
    include_approved_expenses = serializers.BooleanField(required=False, default=True)
    remarks = serializers.CharField(required=False, allow_blank=True, default='')


class BulkPayrollRunSerializer(serializers.Serializer):
    year = serializers.IntegerField(min_value=2000, max_value=2100)
    month = serializers.IntegerField(min_value=1, max_value=12)
