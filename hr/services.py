"""
Atomic HR & Payroll domain services: leave balances & approvals, TA/DA expense
approvals, monthly payroll calculation with Indian statutory deductions, and audit logs.
"""

import calendar
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from inventory.services import log_audit

from .models import AttendanceRecord, Employee, ExpenseClaim, LeaveRequest, Payslip

TWO_PLACES = Decimal('0.01')
PF_WAGE_CEILING = Decimal('15000.00')
PF_RATE = Decimal('0.12')
ESI_GROSS_CEILING = Decimal('21000.00')
ESI_EMPLOYEE_RATE = Decimal('0.0075')


def _q(val: Decimal) -> Decimal:
    return val.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def compute_leave_balance(employee: Employee, year: int | None = None) -> dict:
    """Calculate quota, approved, pending, and remaining leave days for an employee in a calendar year."""
    target_year = year or timezone.localdate().year
    quotas = {
        'CL': Decimal(employee.annual_cl_quota),
        'SL': Decimal(employee.annual_sl_quota),
        'EL': Decimal(employee.annual_el_quota),
        'LOP': None,
    }
    qs = LeaveRequest.objects.filter(employee=employee, start_date__year=target_year)

    result = {'year': target_year}
    for ltype, quota in quotas.items():
        used = qs.filter(leave_type=ltype, status='approved').aggregate(t=Sum('days_count'))['t'] or Decimal('0.0')
        pending = qs.filter(leave_type=ltype, status='pending').aggregate(t=Sum('days_count'))['t'] or Decimal('0.0')
        remaining = None if quota is None else max(Decimal('0.0'), quota - used)
        result[ltype] = {
            'quota': float(quota) if quota is not None else None,
            'used': float(used),
            'pending': float(pending),
            'remaining': float(remaining) if remaining is not None else None,
        }
    return result


@transaction.atomic
def submit_leave_request(
    *,
    user,
    employee: Employee,
    leave_type: str,
    start_date: date,
    end_date: date,
    is_half_day: bool = False,
    reason: str = '',
) -> LeaveRequest:
    """Validate dates, overlaps, and leave quota before creating a LeaveRequest."""
    if end_date < start_date:
        raise ValidationError({'end_date': 'End date cannot be earlier than start date.'})
    if is_half_day and start_date != end_date:
        raise ValidationError({'is_half_day': 'Half-day leave must start and end on the same date.'})

    days_count = Decimal('0.5') if is_half_day else Decimal((end_date - start_date).days + 1)

    # Check overlapping pending/approved leave requests
    overlap = LeaveRequest.objects.filter(
        employee=employee,
        status__in=['pending', 'approved'],
        start_date__lte=end_date,
        end_date__gte=start_date,
    ).exists()
    if overlap:
        raise ValidationError({'start_date': 'This leave overlaps with an existing pending or approved leave request.'})

    # Verify leave balance for quota-tracked leave types
    if leave_type in ('CL', 'SL', 'EL'):
        balance = compute_leave_balance(employee, start_date.year)[leave_type]
        available = Decimal(str(balance['remaining'])) - Decimal(str(balance['pending']))
        if days_count > available:
            raise ValidationError(
                {
                    'leave_type': (
                        f"Insufficient {leave_type} balance: requested {days_count} day(s), "
                        f"available {max(Decimal('0.0'), available)} day(s)."
                    )
                }
            )

    req = LeaveRequest.objects.create(
        employee=employee,
        leave_type=leave_type,
        start_date=start_date,
        end_date=end_date,
        days_count=days_count,
        reason=reason,
        status='pending',
    )
    log_audit(
        user=user,
        action='create',
        instance=req,
        after_state={
            'employee_code': employee.employee_code,
            'leave_type': leave_type,
            'start_date': start_date.isoformat(),
            'end_date': end_date.isoformat(),
            'days_count': str(days_count),
        },
        remarks=f'Leave request submitted by {employee.employee_code}',
    )
    return req


@transaction.atomic
def review_leave_request(*, reviewer, leave_request: LeaveRequest, decision: str, remarks: str = '') -> LeaveRequest:
    """Approve or reject a pending LeaveRequest; approved leaves sync AttendanceRecord rows."""
    leave_request = LeaveRequest.objects.select_for_update().select_related('employee').get(pk=leave_request.pk)
    if leave_request.status != 'pending':
        raise ValidationError({'status': f'Leave request is already {leave_request.status}.'})
    if decision not in ('approved', 'rejected'):
        raise ValidationError({'decision': "Decision must be 'approved' or 'rejected'."})

    if decision == 'approved' and leave_request.leave_type in ('CL', 'SL', 'EL'):
        bal = compute_leave_balance(leave_request.employee, leave_request.start_date.year)[leave_request.leave_type]
        if leave_request.days_count > Decimal(str(bal['remaining'])):
            raise ValidationError(
                {'leave_type': f"Insufficient {leave_request.leave_type} balance to approve this request."}
            )

    before = {'status': leave_request.status}
    leave_request.status = decision
    leave_request.reviewed_by = reviewer
    leave_request.reviewed_at = timezone.now()
    leave_request.review_remarks = remarks or ''
    leave_request.save(update_fields=['status', 'reviewed_by', 'reviewed_at', 'review_remarks', 'updated_at'])

    if decision == 'approved':
        cur = leave_request.start_date
        att_status = 'half_day' if leave_request.days_count == Decimal('0.5') else 'on_leave'
        while cur <= leave_request.end_date:
            AttendanceRecord.objects.update_or_create(
                employee=leave_request.employee,
                date=cur,
                defaults={
                    'status': att_status,
                    'remarks': f'Approved {leave_request.leave_type} leave (#{leave_request.id})',
                },
            )
            cur += timedelta(days=1)

    log_audit(
        user=reviewer,
        action=decision,
        instance=leave_request,
        before_state=before,
        after_state={'status': decision, 'review_remarks': remarks},
        remarks=f'Leave #{leave_request.id} {decision} for {leave_request.employee.employee_code}',
    )
    return leave_request


@transaction.atomic
def review_expense_claim(*, reviewer, claim: ExpenseClaim, decision: str, remarks: str = '') -> ExpenseClaim:
    """Approve or reject a pending TA/DA ExpenseClaim."""
    claim = ExpenseClaim.objects.select_for_update().select_related('employee').get(pk=claim.pk)
    if claim.status != 'pending':
        raise ValidationError({'status': f'Expense claim is already {claim.status}.'})
    if decision not in ('approved', 'rejected'):
        raise ValidationError({'decision': "Decision must be 'approved' or 'rejected'."})

    before = {'status': claim.status}
    claim.status = decision
    claim.reviewed_by = reviewer
    claim.reviewed_at = timezone.now()
    claim.review_remarks = remarks or ''
    claim.save(update_fields=['status', 'reviewed_by', 'reviewed_at', 'review_remarks', 'updated_at'])

    log_audit(
        user=reviewer,
        action=decision,
        instance=claim,
        before_state=before,
        after_state={'status': decision, 'amount': str(claim.amount)},
        remarks=f'Expense claim #{claim.id} {decision} for {claim.employee.employee_code}',
    )
    return claim


def _count_month_leave_and_lop_days(employee: Employee, year: int, month: int) -> tuple[Decimal, Decimal]:
    """Return (paid_leave_days, lop_days) for the given calendar month."""
    days_in_month = calendar.monthrange(year, month)[1]
    month_start = date(year, month, 1)
    month_end = date(year, month, days_in_month)

    paid_leave_days = Decimal('0.0')
    lop_days = Decimal('0.0')

    # Approved leaves overlapping this month
    leaves = LeaveRequest.objects.filter(
        employee=employee,
        status='approved',
        start_date__lte=month_end,
        end_date__gte=month_start,
    )
    leave_dates_covered = set()
    for lv in leaves:
        if lv.days_count == Decimal('0.5') and month_start <= lv.start_date <= month_end:
            days = Decimal('0.5')
            leave_dates_covered.add(lv.start_date)
        else:
            overlap_start = max(lv.start_date, month_start)
            overlap_end = min(lv.end_date, month_end)
            days = Decimal((overlap_end - overlap_start).days + 1)
            d = overlap_start
            while d <= overlap_end:
                leave_dates_covered.add(d)
                d += timedelta(days=1)

        if lv.leave_type == 'LOP':
            lop_days += days
        else:
            paid_leave_days += days

    # Unexplained AttendanceRecord absent / half_day not already covered by an approved leave
    att_qs = AttendanceRecord.objects.filter(
        employee=employee,
        date__gte=month_start,
        date__lte=month_end,
        status__in=['absent', 'half_day'],
    )
    for rec in att_qs:
        if rec.date in leave_dates_covered:
            continue
        if rec.status == 'absent':
            lop_days += Decimal('1.0')
        elif rec.status == 'half_day':
            lop_days += Decimal('0.5')

    return paid_leave_days, min(Decimal(days_in_month), lop_days)


@transaction.atomic
def generate_payslip(
    *,
    user,
    employee: Employee,
    year: int,
    month: int,
    incentive_bonus: Decimal = Decimal('0.00'),
    other_deductions: Decimal = Decimal('0.00'),
    include_approved_expenses: bool = True,
    remarks: str = '',
) -> Payslip:
    """
    Generate an immutable monthly Payslip for an employee:
    - Computes LOP proration from attendance & approved LOP leaves
    - Rolls in approved, unreimbursed TA/DA expense claims (marking them reimbursed)
    - Applies Indian statutory deductions (PF capped at ₹15k basic, ESI if <= ₹21k gross, PT, TDS)
    """
    if month < 1 or month > 12:
        raise ValidationError({'month': 'Month must be between 1 and 12.'})
    if Payslip.objects.filter(employee=employee, year=year, month=month).exists():
        raise ValidationError(
            {'employee': f'Payslip for {employee.employee_code} ({year}-{str(month).zfill(2)}) already exists.'}
        )

    days_in_month = calendar.monthrange(year, month)[1]
    paid_leave_days, lop_days = _count_month_leave_and_lop_days(employee, year, month)
    present_days = max(Decimal('0.0'), Decimal(days_in_month) - paid_leave_days - lop_days)

    bonus = _q(Decimal(str(incentive_bonus or 0)))
    other_ded = _q(Decimal(str(other_deductions or 0)))
    if bonus < 0:
        raise ValidationError({'incentive_bonus': 'Incentive/bonus cannot be negative.'})
    if other_ded < 0:
        raise ValidationError({'other_deductions': 'Other deductions cannot be negative.'})

    # Approved, unreimbursed TA/DA expenses up to the end of the payroll month
    month_end = date(year, month, days_in_month)
    approved_claims = []
    reimbursement = Decimal('0.00')
    if include_approved_expenses:
        approved_claims = list(
            ExpenseClaim.objects.select_for_update().filter(
                employee=employee,
                status='approved',
                included_in_payslip__isnull=True,
                claim_date__lte=month_end,
            )
        )
        reimbursement = _q(sum((c.amount for c in approved_claims), Decimal('0.00')))

    fixed_gross = employee.monthly_gross
    lop_deduction = (
        _q((fixed_gross / Decimal(days_in_month)) * lop_days) if lop_days > 0 and fixed_gross > 0 else Decimal('0.00')
    )

    gross_earnings = _q(fixed_gross + bonus + reimbursement)

    # Statutory deductions
    pf_deduction = (
        _q(min(employee.basic_salary, PF_WAGE_CEILING) * PF_RATE)
        if employee.pf_applicable and employee.basic_salary > 0
        else Decimal('0.00')
    )
    esi_deduction = (
        _q(fixed_gross * ESI_EMPLOYEE_RATE)
        if employee.esi_applicable and Decimal('0.00') < fixed_gross <= ESI_GROSS_CEILING
        else Decimal('0.00')
    )
    pt = _q(employee.professional_tax) if fixed_gross > 0 else Decimal('0.00')
    tds = _q(employee.tds_monthly)

    total_deductions = _q(pf_deduction + esi_deduction + pt + tds + lop_deduction + other_ded)
    net_salary = max(Decimal('0.00'), _q(gross_earnings - total_deductions))

    payslip_number = f"PAY/{year}-{str(month).zfill(2)}/{employee.employee_code}"

    payslip = Payslip.objects.create(
        payslip_number=payslip_number,
        employee=employee,
        year=year,
        month=month,
        working_days=days_in_month,
        present_days=present_days,
        paid_leave_days=paid_leave_days,
        lop_days=lop_days,
        basic_salary=employee.basic_salary,
        hra=employee.hra,
        da_allowance=employee.da_allowance,
        conveyance_allowance=employee.conveyance_allowance,
        special_allowance=employee.special_allowance,
        incentive_bonus=bonus,
        expense_reimbursement=reimbursement,
        gross_earnings=gross_earnings,
        pf_deduction=pf_deduction,
        esi_deduction=esi_deduction,
        professional_tax=pt,
        tds_deduction=tds,
        lop_deduction=lop_deduction,
        other_deductions=other_ded,
        total_deductions=total_deductions,
        net_salary=net_salary,
        status='finalized',
        remarks=remarks or '',
        generated_by=user,
    )

    if approved_claims:
        for claim in approved_claims:
            claim.status = 'reimbursed'
            claim.included_in_payslip = payslip
            claim.save(update_fields=['status', 'included_in_payslip', 'updated_at'])

    log_audit(
        user=user,
        action='create',
        instance=payslip,
        after_state={
            'payslip_number': payslip.payslip_number,
            'employee_code': employee.employee_code,
            'gross_earnings': str(gross_earnings),
            'total_deductions': str(total_deductions),
            'net_salary': str(net_salary),
            'reimbursed_claims': len(approved_claims),
        },
        remarks=f'Generated payslip {payslip.payslip_number}',
    )
    return payslip


@transaction.atomic
def run_monthly_payroll(*, user, year: int, month: int) -> dict:
    """Generate payslips for all active employees who do not yet have one for (year, month)."""
    if month < 1 or month > 12:
        raise ValidationError({'month': 'Month must be between 1 and 12.'})

    active_employees = Employee.objects.filter(status='active').order_by('employee_code')
    created = []
    skipped = []
    for emp in active_employees:
        if Payslip.objects.filter(employee=emp, year=year, month=month).exists():
            skipped.append(emp.employee_code)
            continue
        slip = generate_payslip(user=user, employee=emp, year=year, month=month)
        created.append(slip)

    return {'created': created, 'skipped': skipped}


@transaction.atomic
def mark_payslip_paid(*, user, payslip: Payslip, payment_date=None, payment_reference: str = '') -> Payslip:
    """Mark a payslip as paid with bank/NEFT transfer reference."""
    payslip = Payslip.objects.select_for_update().get(pk=payslip.pk)
    if payslip.status == 'paid':
        raise ValidationError({'detail': 'Payslip is already marked as paid.'})

    before = {'status': payslip.status}
    payslip.status = 'paid'
    payslip.payment_date = payment_date or timezone.localdate()
    payslip.payment_reference = payment_reference or ''
    payslip.save(update_fields=['status', 'payment_date', 'payment_reference', 'updated_at'])

    log_audit(
        user=user,
        action='paid',
        instance=payslip,
        before_state=before,
        after_state={
            'status': 'paid',
            'payment_date': payslip.payment_date.isoformat(),
            'payment_reference': payslip.payment_reference,
        },
        remarks=f'Marked payslip {payslip.payslip_number} paid',
    )
    return payslip
