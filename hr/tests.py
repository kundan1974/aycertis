from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from inventory.integrity import check_data_integrity
from inventory.models import AuditLog

from .models import AttendanceRecord, Employee, ExpenseClaim, LeaveRequest, Payslip

User = get_user_model()


class HRLeavesExpensesPayrollTests(APITestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.admin = User.objects.create_user(username='hr_admin', password='Password123!', role='admin')
        self.hr = User.objects.create_user(username='hr_mgr', password='Password123!', role='hr')
        self.sales = User.objects.create_user(username='mr_sales', password='Password123!', role='sales')
        self.other_sales = User.objects.create_user(username='mr_other', password='Password123!', role='sales')

        # High-earner MR (PF capped at 12% of 15,000 = 1,800; ESI not applicable)
        self.emp_mr = Employee.objects.create(
            employee_code='EMP-101',
            user=self.sales,
            first_name='Rohan',
            last_name='Kapoor',
            department='Hospital Sales',
            designation='Medical Representative',
            employment_type='field_rep',
            date_of_joining=date(2025, 1, 10),
            basic_salary=Decimal('20000.00'),
            hra=Decimal('6000.00'),
            da_allowance=Decimal('2000.00'),
            conveyance_allowance=Decimal('2000.00'),
            special_allowance=Decimal('0.00'),  # Monthly gross = 30,000
            pf_applicable=True,
            esi_applicable=False,
            professional_tax=Decimal('200.00'),
            tds_monthly=Decimal('500.00'),
            annual_cl_quota=5,
            annual_sl_quota=5,
            annual_el_quota=10,
        )
        # ESI-eligible employee (Monthly gross = 20,000 <= 21,000 -> ESI = 150.00; PF = 12% of 10,000 = 1,200)
        self.emp_exec = Employee.objects.create(
            employee_code='EMP-102',
            user=self.other_sales,
            first_name='Asha',
            last_name='Verma',
            department='Operations',
            designation='Billing Executive',
            date_of_joining=date(2025, 4, 1),
            basic_salary=Decimal('10000.00'),
            hra=Decimal('5000.00'),
            da_allowance=Decimal('2000.00'),
            conveyance_allowance=Decimal('1500.00'),
            special_allowance=Decimal('1500.00'),  # Gross = 20,000
            pf_applicable=True,
            esi_applicable=True,
            professional_tax=Decimal('200.00'),
            tds_monthly=Decimal('0.00'),
        )

    def test_hr_rbac_and_self_service_isolation(self):
        # Regular sales user cannot list all employees or run payroll
        self.client.force_authenticate(user=self.sales)
        self.assertEqual(self.client.get('/api/hr/employees/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            self.client.post('/api/hr/payslips/run-payroll/', {'year': 2026, 'month': 10}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Regular user CAN read their own /employees/me/ profile
        me_res = self.client.get('/api/hr/employees/me/')
        self.assertEqual(me_res.status_code, status.HTTP_200_OK)
        self.assertEqual(me_res.data['employee_code'], 'EMP-101')

        # Regular user CANNOT submit leave for another employee
        spoof_res = self.client.post(
            '/api/hr/leaves/',
            {
                'employee_id': self.emp_exec.id,
                'leave_type': 'CL',
                'start_date': '2026-10-05',
                'end_date': '2026-10-05',
                'reason': 'Spoof attempt',
            },
            format='json',
        )
        self.assertEqual(spoof_res.status_code, status.HTTP_403_FORBIDDEN)

        # HR can list employees and create an employee, but cannot delete (Admin only)
        self.client.force_authenticate(user=self.hr)
        self.assertEqual(self.client.get('/api/hr/employees/').status_code, status.HTTP_200_OK)
        self.assertEqual(
            self.client.delete(f'/api/hr/employees/{self.emp_exec.id}/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_leave_quota_overlap_approval_and_attendance_sync(self):
        self.client.force_authenticate(user=self.sales)

        # Exceeding CL quota (6 days > 5 quota) must be rejected
        too_many = self.client.post(
            '/api/hr/leaves/',
            {
                'leave_type': 'CL',
                'start_date': '2026-10-01',
                'end_date': '2026-10-06',
                'reason': 'Long trip',
            },
            format='json',
        )
        self.assertEqual(too_many.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid 2-day CL request
        lv_res = self.client.post(
            '/api/hr/leaves/',
            {
                'leave_type': 'CL',
                'start_date': '2026-10-10',
                'end_date': '2026-10-11',
                'reason': 'Family event',
            },
            format='json',
        )
        self.assertEqual(lv_res.status_code, status.HTTP_201_CREATED)
        lv_id = lv_res.data['id']
        self.assertEqual(Decimal(lv_res.data['days_count']), Decimal('2.0'))

        # Overlapping leave request must be blocked
        overlap = self.client.post(
            '/api/hr/leaves/',
            {
                'leave_type': 'SL',
                'start_date': '2026-10-11',
                'end_date': '2026-10-12',
                'reason': 'Overlap',
            },
            format='json',
        )
        self.assertEqual(overlap.status_code, status.HTTP_400_BAD_REQUEST)

        # Employee cannot self-approve their own leave
        self_approve = self.client.post(
            f'/api/hr/leaves/{lv_id}/review/',
            {'decision': 'approved'},
            format='json',
        )
        self.assertEqual(self_approve.status_code, status.HTTP_403_FORBIDDEN)

        # HR approves -> attendance records auto-created as on_leave
        self.client.force_authenticate(user=self.hr)
        ok_approve = self.client.post(
            f'/api/hr/leaves/{lv_id}/review/',
            {'decision': 'approved', 'remarks': 'Enjoy'},
            format='json',
        )
        self.assertEqual(ok_approve.status_code, status.HTTP_200_OK)
        self.assertEqual(
            AttendanceRecord.objects.filter(employee=self.emp_mr, status='on_leave', date__month=10).count(),
            2,
        )

    def test_payroll_statutory_deductions_lop_expenses_and_integrity(self):
        # 1. MR submits a TA/DA claim of ₹1,500 and HR approves it
        self.client.force_authenticate(user=self.sales)
        claim_res = self.client.post(
            '/api/hr/expenses/',
            {
                'claim_date': '2026-09-12',
                'category': 'travel',
                'amount': '1500.00',
                'description': 'Hospital field travel',
                'bill_reference': 'FUEL-99',
            },
            format='json',
        )
        self.assertEqual(claim_res.status_code, status.HTTP_201_CREATED)
        claim_id = claim_res.data['id']

        self.client.force_authenticate(user=self.hr)
        self.assertEqual(
            self.client.post(f'/api/hr/expenses/{claim_id}/review/', {'decision': 'approved'}, format='json').status_code,
            status.HTTP_200_OK,
        )

        # 2. Record 3 LOP absent days in Sept 2026 (30-day month -> LOP = 30,000 / 30 * 3 = 3,000.00)
        for day in (2, 3, 4):
            AttendanceRecord.objects.create(employee=self.emp_mr, date=date(2026, 9, day), status='absent')

        # 3. Run monthly payroll for Sept 2026
        run_res = self.client.post('/api/hr/payslips/run-payroll/', {'year': 2026, 'month': 9}, format='json')
        self.assertEqual(run_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(run_res.data['created_count'], 2)

        # Check MR payslip math:
        # Fixed gross = 30,000 + expense 1,500 = 31,500 gross_earnings
        # PF = 12% of min(20000, 15000) = 1,800; ESI = 0; PT = 200; TDS = 500; LOP = 3,000 -> total_ded = 5,500
        # Net = 31,500 - 5,500 = 26,000.00
        mr_slip = Payslip.objects.get(employee=self.emp_mr, year=2026, month=9)
        self.assertEqual(mr_slip.gross_earnings, Decimal('31500.00'))
        self.assertEqual(mr_slip.pf_deduction, Decimal('1800.00'))
        self.assertEqual(mr_slip.esi_deduction, Decimal('0.00'))
        self.assertEqual(mr_slip.lop_deduction, Decimal('3000.00'))
        self.assertEqual(mr_slip.total_deductions, Decimal('5500.00'))
        self.assertEqual(mr_slip.net_salary, Decimal('26000.00'))

        # Approved expense claim must now be marked reimbursed and linked to mr_slip
        claim = ExpenseClaim.objects.get(pk=claim_id)
        self.assertEqual(claim.status, 'reimbursed')
        self.assertEqual(claim.included_in_payslip_id, mr_slip.id)

        # Check ESI-eligible employee payslip math:
        # Gross = 20,000; PF = 12% of 10,000 = 1,200; ESI = 0.75% of 20,000 = 150; PT = 200; total_ded = 1,550; Net = 18,450
        exec_slip = Payslip.objects.get(employee=self.emp_exec, year=2026, month=9)
        self.assertEqual(exec_slip.pf_deduction, Decimal('1200.00'))
        self.assertEqual(exec_slip.esi_deduction, Decimal('150.00'))
        self.assertEqual(exec_slip.net_salary, Decimal('18450.00'))

        # Re-running same month skips already-generated employees cleanly
        rerun = self.client.post('/api/hr/payslips/run-payroll/', {'year': 2026, 'month': 9}, format='json')
        self.assertEqual(rerun.data['created_count'], 0)
        self.assertEqual(len(rerun.data['skipped_employee_codes']), 2)

        # Mark MR payslip paid
        paid_res = self.client.post(
            f'/api/hr/payslips/{mr_slip.id}/mark-paid/',
            {'payment_reference': 'NEFT-998877'},
            format='json',
        )
        self.assertEqual(paid_res.status_code, status.HTTP_200_OK)
        self.assertEqual(paid_res.data['status'], 'paid')

        # Sales employee sees ONLY their own payslip (not emp_exec's)
        self.client.force_authenticate(user=self.sales)
        my_slips = self.client.get('/api/hr/payslips/').data
        self.assertEqual(len(my_slips), 1)
        self.assertEqual(my_slips[0]['employee_code'], 'EMP-101')

        # AuditLog + full data integrity check
        self.assertTrue(AuditLog.objects.filter(model_name='Payslip', object_id=mr_slip.id).exists())
        self.assertEqual(check_data_integrity(), [])
