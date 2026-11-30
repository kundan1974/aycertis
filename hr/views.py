from decimal import Decimal

from django.db.models.deletion import ProtectedError
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import filters, mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from inventory.services import log_audit
from users.permissions import HRPermission, IsHRManager, _user_role

from . import services
from .models import AttendanceRecord, Employee, ExpenseClaim, LeaveRequest, Payslip
from .serializers import (
    AttendanceRecordSerializer,
    BulkPayrollRunSerializer,
    EmployeeSerializer,
    ExpenseClaimSerializer,
    LeaveRequestSerializer,
    PayslipGenerateSerializer,
    PayslipSerializer,
)


def _is_hr_or_admin(user) -> bool:
    return _user_role(user) in ('admin', 'hr')


def _resolve_target_employee(request, explicit_employee=None) -> Employee:
    """HR/Admin may act on any employee; regular users may only act on their own linked Employee."""
    if _is_hr_or_admin(request.user) and explicit_employee is not None:
        return explicit_employee
    own = getattr(request.user, 'employee_profile', None)
    if explicit_employee is not None and (own is None or explicit_employee.id != own.id):
        raise PermissionDenied('You can only submit records for your own employee profile.')
    if own is None:
        raise ValidationError({'employee': 'No employee profile is linked to your user account. Contact HR.'})
    return own


class EmployeeViewSet(viewsets.ModelViewSet):
    """HR/Admin manage all employees; regular employees can fetch their own profile via /me/."""

    queryset = Employee.objects.select_related('user').order_by('employee_code')
    serializer_class = EmployeeSerializer
    permission_classes = [HRPermission]
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    search_fields = ['employee_code', 'first_name', 'last_name', 'department', 'designation', 'territory']
    filterset_fields = ['status', 'department', 'employment_type']

    def create(self, request, *args, **kwargs):
        data = request.data.copy()
        if data.get('date_of_exit') == '':
            data['date_of_exit'] = None
        if data.get('user') == '':
            data['user'] = None
        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        emp = serializer.save()
        log_audit(
            user=request.user,
            action='create',
            instance=emp,
            after_state={'employee_code': emp.employee_code, 'full_name': emp.full_name, 'department': emp.department},
        )
        return Response(self.get_serializer(emp).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        data = request.data.copy()
        if data.get('date_of_exit') == '':
            data['date_of_exit'] = None
        if data.get('user') == '':
            data['user'] = None
        serializer = self.get_serializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)
        emp = serializer.save()
        log_audit(
            user=request.user,
            action='update',
            instance=emp,
            after_state={'employee_code': emp.employee_code, 'status': emp.status},
        )
        return Response(self.get_serializer(emp).data)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
        except ProtectedError:
            return Response(
                {'detail': 'Cannot delete this employee because historical payslips exist. Mark them as resigned/terminated instead.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=['get'], permission_classes=[IsAuthenticated], url_path='me')
    def me(self, request):
        emp = getattr(request.user, 'employee_profile', None)
        if not emp:
            return Response({'detail': 'No employee profile is linked to your account.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(self.get_serializer(emp).data)


class AttendanceViewSet(viewsets.ModelViewSet):
    """Attendance & MR field check-in logs. HR/Admin see all; staff see & mark their own."""

    serializer_class = AttendanceRecordSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['employee', 'date', 'status']

    def get_queryset(self):
        qs = AttendanceRecord.objects.select_related('employee')
        if _is_hr_or_admin(self.request.user):
            return qs
        return qs.filter(employee__user=self.request.user)

    def create(self, request, *args, **kwargs):
        data = request.data.copy()
        for tfield in ('check_in_time', 'check_out_time'):
            if data.get(tfield) == '':
                data[tfield] = None
        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        emp = _resolve_target_employee(request, serializer.validated_data.get('employee'))
        record, _ = AttendanceRecord.objects.update_or_create(
            employee=emp,
            date=serializer.validated_data['date'],
            defaults={
                'status': serializer.validated_data.get('status', 'present'),
                'check_in_time': serializer.validated_data.get('check_in_time'),
                'check_out_time': serializer.validated_data.get('check_out_time'),
                'location_note': serializer.validated_data.get('location_note', ''),
                'remarks': serializer.validated_data.get('remarks', ''),
            },
        )
        return Response(self.get_serializer(record).data, status=status.HTTP_201_CREATED)

    def destroy(self, request, *args, **kwargs):
        if not _is_hr_or_admin(request.user):
            raise PermissionDenied('Only HR or Admin can delete attendance records.')
        return super().destroy(request, *args, **kwargs)


class LeaveRequestViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """Self-service leave applications with HR/Admin approval workflow."""

    serializer_class = LeaveRequestSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['employee', 'leave_type', 'status']

    def get_queryset(self):
        qs = LeaveRequest.objects.select_related('employee', 'reviewed_by')
        if _is_hr_or_admin(self.request.user):
            return qs
        return qs.filter(employee__user=self.request.user)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data
        emp = _resolve_target_employee(request, vd.get('employee'))
        leave_req = services.submit_leave_request(
            user=request.user,
            employee=emp,
            leave_type=vd['leave_type'],
            start_date=vd['start_date'],
            end_date=vd['end_date'],
            is_half_day=vd.get('is_half_day', False),
            reason=vd['reason'],
        )
        return Response(self.get_serializer(leave_req).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], permission_classes=[IsHRManager], url_path='review')
    def review(self, request, pk=None):
        leave_req = self.get_object()
        decision = request.data.get('decision', '')
        remarks = request.data.get('remarks', '')
        updated = services.review_leave_request(
            reviewer=request.user, leave_request=leave_req, decision=decision, remarks=remarks
        )
        return Response(self.get_serializer(updated).data)

    @action(detail=True, methods=['post'], permission_classes=[IsAuthenticated], url_path='cancel')
    def cancel(self, request, pk=None):
        leave_req = self.get_object()
        if not _is_hr_or_admin(request.user) and leave_req.employee.user_id != request.user.id:
            raise PermissionDenied('You can only cancel your own leave requests.')
        if leave_req.status != 'pending':
            return Response(
                {'detail': f'Only pending leave requests can be cancelled (current: {leave_req.status}).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        leave_req.status = 'cancelled'
        leave_req.save(update_fields=['status', 'updated_at'])
        return Response(self.get_serializer(leave_req).data)


class ExpenseClaimViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """Pharma field TA/DA expense claims: staff submit, HR/Admin approve, payroll reimburses."""

    serializer_class = ExpenseClaimSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['employee', 'category', 'status']

    def get_queryset(self):
        qs = ExpenseClaim.objects.select_related('employee', 'reviewed_by', 'included_in_payslip')
        if _is_hr_or_admin(self.request.user):
            return qs
        return qs.filter(employee__user=self.request.user)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data
        emp = _resolve_target_employee(request, vd.get('employee'))
        claim = ExpenseClaim.objects.create(
            employee=emp,
            claim_date=vd['claim_date'],
            category=vd.get('category', 'travel'),
            amount=vd['amount'],
            description=vd['description'],
            bill_reference=vd.get('bill_reference', ''),
            status='pending',
        )
        log_audit(
            user=request.user,
            action='create',
            instance=claim,
            after_state={'employee_code': emp.employee_code, 'amount': str(claim.amount), 'category': claim.category},
        )
        return Response(self.get_serializer(claim).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], permission_classes=[IsHRManager], url_path='review')
    def review(self, request, pk=None):
        claim = self.get_object()
        decision = request.data.get('decision', '')
        remarks = request.data.get('remarks', '')
        updated = services.review_expense_claim(reviewer=request.user, claim=claim, decision=decision, remarks=remarks)
        return Response(self.get_serializer(updated).data)


class PayslipViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """Monthly payroll generation & payslips. HR/Admin manage all; employees view their own."""

    serializer_class = PayslipSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['employee', 'year', 'month', 'status']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsAuthenticated()]
        return [IsHRManager()]

    def get_queryset(self):
        qs = Payslip.objects.select_related('employee', 'generated_by')
        if _is_hr_or_admin(self.request.user):
            return qs
        return qs.filter(employee__user=self.request.user)

    def create(self, request, *args, **kwargs):
        input_serializer = PayslipGenerateSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)
        vd = input_serializer.validated_data
        try:
            emp = Employee.objects.get(pk=vd['employee_id'])
        except Employee.DoesNotExist:
            return Response({'employee_id': 'Employee not found.'}, status=status.HTTP_400_BAD_REQUEST)

        slip = services.generate_payslip(
            user=request.user,
            employee=emp,
            year=vd['year'],
            month=vd['month'],
            incentive_bonus=vd.get('incentive_bonus', Decimal('0.00')),
            other_deductions=vd.get('other_deductions', Decimal('0.00')),
            include_approved_expenses=vd.get('include_approved_expenses', True),
            remarks=vd.get('remarks', ''),
        )
        return Response(PayslipSerializer(slip).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], permission_classes=[IsHRManager], url_path='run-payroll')
    def run_payroll(self, request):
        serializer = BulkPayrollRunSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = services.run_monthly_payroll(
            user=request.user,
            year=serializer.validated_data['year'],
            month=serializer.validated_data['month'],
        )
        return Response(
            {
                'created_count': len(result['created']),
                'skipped_employee_codes': result['skipped'],
                'payslips': PayslipSerializer(result['created'], many=True).data,
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['post'], permission_classes=[IsHRManager], url_path='mark-paid')
    def mark_paid(self, request, pk=None):
        slip = self.get_object()
        pay_date = request.data.get('payment_date') or None
        pay_ref = request.data.get('payment_reference', '')
        updated = services.mark_payslip_paid(
            user=request.user, payslip=slip, payment_date=pay_date, payment_reference=pay_ref
        )
        return Response(PayslipSerializer(updated).data)
