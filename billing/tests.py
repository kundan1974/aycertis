from datetime import timedelta
from decimal import Decimal
import os
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from inventory.integrity import check_data_integrity
from inventory.models import AuditLog, Batch, Customer, InventoryTransaction, Product, SaleOrder
from inventory import services as inv_services

from .models import CompanyProfile, Invoice, PaymentReceipt

User = get_user_model()


class BillingGSTAndReceiptsTests(APITestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.admin = User.objects.create_user(username='b_admin', password='Password123!', role='admin')
        self.sales = User.objects.create_user(username='b_sales', password='Password123!', role='sales')
        self.hr = User.objects.create_user(username='b_hr', password='Password123!', role='hr')

        # Seller in Maharashtra (state 27)
        profile = CompanyProfile.get_solo()
        profile.company_name = 'Aycertis Life Sciences Pvt. Ltd.'
        profile.gstin = '27AAACA1111A1Z5'
        profile.state_code = '27'
        profile.drug_license_number = 'MH-MZ1-20B-123456'
        profile.save()

        self.intrastate_clinic = Customer.objects.create(
            name='Pune Clinic',
            customer_type='clinic',
            gstin='27AABCS2233K1Z8',
            state_code='27',
            drug_license_number='MH-PN-21B-999',
            drug_license_expiry=self.today + timedelta(days=365),
            credit_days=30,
        )
        self.interstate_hospital = Customer.objects.create(
            name='Bengaluru Hospital',
            customer_type='hospital',
            gstin='29AAACA9988H1Z4',
            state_code='29',
            drug_license_number='KA-BLR-20B-888',
            drug_license_expiry=self.today + timedelta(days=365),
            credit_days=15,
        )
        self.expired_dl_hospital = Customer.objects.create(
            name='Expired DL Hospital',
            customer_type='hospital',
            state_code='27',
            drug_license_number='MH-OLD-111',
            drug_license_expiry=self.today - timedelta(days=5),
        )
        self.product = Product.objects.create(
            name='Ceftriaxone 1g IV',
            generic_name='Ceftriaxone Sodium IP',
            hsn_code='30042019',
            unit='vial',
            mrp=Decimal('150.00'),
            gst_rate=Decimal('12.00'),
            drug_schedule='H1',
        )
        self.batch = Batch.objects.create(
            product=self.product,
            batch_number='CEF-101',
            manufacture_date=self.today - timedelta(days=30),
            expiry_date=self.today + timedelta(days=300),
            quantity=100,
            status='active',
            qc_status='approved',
        )
        InventoryTransaction.objects.create(
            batch=self.batch,
            transaction_type='IN',
            quantity=100,
            reference_type='OpeningStock',
            reference_id=self.batch.id,
            user=self.admin,
        )

    def _make_so(self, customer, qty=10, unit_price=Decimal('100.00'), order_date=None, due_date=None):
        return inv_services.create_sale_order(
            user=self.sales,
            validated_order_data={
                'customer': customer,
                'order_date': order_date or self.today,
                'payment_due_date': due_date,
                'status': 'dispatched',
                'payment_status': 'pending',
            },
            validated_items=[
                {'product': self.product, 'batch': self.batch, 'quantity': qty, 'unit_price': unit_price},
            ],
        )

    def test_intrastate_cgst_sgst_invoice_and_receipts_lifecycle(self):
        so = self._make_so(self.intrastate_clinic, qty=10, unit_price=Decimal('100.00'))
        self.client.force_authenticate(user=self.sales)

        # Generate GST invoice: subtotal 1000.00, 12% GST intra-state -> CGST 60.00 + SGST 60.00, total 1120.00
        inv_res = self.client.post(
            '/api/billing/invoices/',
            {'sale_order_id': so.id, 'notes': 'Monthly hospital billing'},
            format='json',
        )
        self.assertEqual(inv_res.status_code, status.HTTP_201_CREATED)
        inv_id = inv_res.data['id']
        self.assertFalse(inv_res.data['is_interstate'])
        self.assertEqual(Decimal(inv_res.data['subtotal']), Decimal('1000.00'))
        self.assertEqual(Decimal(inv_res.data['cgst_amount']), Decimal('60.00'))
        self.assertEqual(Decimal(inv_res.data['sgst_amount']), Decimal('60.00'))
        self.assertEqual(Decimal(inv_res.data['igst_amount']), Decimal('0.00'))
        self.assertEqual(Decimal(inv_res.data['total_amount']), Decimal('1120.00'))
        self.assertEqual(inv_res.data['items'][0]['batch_number'], 'CEF-101')
        self.assertTrue(AuditLog.objects.filter(model_name='Invoice', object_id=inv_id).exists())

        # Duplicate invoice for same SO must be rejected
        dup_res = self.client.post('/api/billing/invoices/', {'sale_order_id': so.id}, format='json')
        self.assertEqual(dup_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Overpayment (> 1120.00) must be blocked
        over_res = self.client.post(
            '/api/billing/receipts/',
            {'invoice_id': inv_id, 'amount': '1200.00', 'payment_date': str(self.today), 'payment_mode': 'upi'},
            format='json',
        )
        self.assertEqual(over_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Partial payment (500.00) -> invoice partially_paid, SO payment_status partial
        rcp1 = self.client.post(
            '/api/billing/receipts/',
            {
                'invoice_id': inv_id,
                'amount': '500.00',
                'payment_date': str(self.today),
                'payment_mode': 'bank_transfer',
                'reference_number': 'UTR-1001',
            },
            format='json',
        )
        self.assertEqual(rcp1.status_code, status.HTTP_201_CREATED)
        inv = Invoice.objects.get(pk=inv_id)
        so.refresh_from_db()
        self.assertEqual(inv.status, 'partially_paid')
        self.assertEqual(inv.balance_due, Decimal('620.00'))
        self.assertEqual(so.payment_status, 'partial')

        # Cannot cancel invoice that already has a receipt
        self.client.force_authenticate(user=self.admin)
        cancel_res = self.client.post(f'/api/billing/invoices/{inv_id}/cancel/', {'reason': 'mistake'}, format='json')
        self.assertEqual(cancel_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Final payment (620.00) -> invoice paid, SO payment_status paid
        self.client.force_authenticate(user=self.sales)
        rcp2 = self.client.post(
            '/api/billing/receipts/',
            {'invoice_id': inv_id, 'amount': '620.00', 'payment_date': str(self.today), 'payment_mode': 'upi'},
            format='json',
        )
        self.assertEqual(rcp2.status_code, status.HTTP_201_CREATED)
        inv.refresh_from_db()
        so.refresh_from_db()
        self.assertEqual(inv.status, 'paid')
        self.assertEqual(inv.balance_due, Decimal('0.00'))
        self.assertEqual(so.payment_status, 'paid')
        self.assertEqual(check_data_integrity(), [])

    def test_interstate_igst_discount_and_expired_dl_block(self):
        so = self._make_so(self.interstate_hospital, qty=10, unit_price=Decimal('100.00'))
        self.client.force_authenticate(user=self.sales)

        # Inter-state (27 -> 29) with ₹100 discount -> taxable 900.00, IGST 12% = 108.00, total = 1008.00
        res = self.client.post(
            '/api/billing/invoices/',
            {'sale_order_id': so.id, 'discount_amount': '100.00'},
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(res.data['is_interstate'])
        self.assertEqual(Decimal(res.data['cgst_amount']), Decimal('0.00'))
        self.assertEqual(Decimal(res.data['sgst_amount']), Decimal('0.00'))
        self.assertEqual(Decimal(res.data['igst_amount']), Decimal('108.00'))
        self.assertEqual(Decimal(res.data['total_amount']), Decimal('1008.00'))

        # Expired B2B drug license must block invoicing
        so_expired = self._make_so(self.expired_dl_hospital, qty=5, unit_price=Decimal('100.00'))
        bad_dl = self.client.post('/api/billing/invoices/', {'sale_order_id': so_expired.id}, format='json')
        self.assertEqual(bad_dl.status_code, status.HTTP_400_BAD_REQUEST)

    def test_receivables_aging_buckets_and_billing_rbac(self):
        # Create 3 unpaid invoices with due dates: future (current), 15 days ago (1-30), 75 days ago (61-90)
        so_curr = self._make_so(self.intrastate_clinic, qty=2, unit_price=Decimal('100.00'), due_date=self.today + timedelta(days=10))
        so_15 = self._make_so(self.intrastate_clinic, qty=3, unit_price=Decimal('100.00'), due_date=self.today - timedelta(days=15))
        so_75 = self._make_so(self.interstate_hospital, qty=5, unit_price=Decimal('100.00'), due_date=self.today - timedelta(days=75))

        self.client.force_authenticate(user=self.sales)
        for so in (so_curr, so_15, so_75):
            r = self.client.post('/api/billing/invoices/', {'sale_order_id': so.id}, format='json')
            self.assertEqual(r.status_code, status.HTTP_201_CREATED)

        aging = self.client.get('/api/billing/reports/receivables-aging/')
        self.assertEqual(aging.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(aging.data['buckets']['current']), Decimal('224.00'))
        self.assertEqual(Decimal(aging.data['buckets']['days_1_30']), Decimal('336.00'))
        self.assertEqual(Decimal(aging.data['buckets']['days_61_90']), Decimal('560.00'))
        self.assertEqual(Decimal(aging.data['total_receivable']), Decimal('1120.00'))

        # HR cannot view invoices, receipts, or aging report
        self.client.force_authenticate(user=self.hr)
        self.assertEqual(self.client.get('/api/billing/invoices/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.get('/api/billing/receipts/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.get('/api/billing/reports/receivables-aging/').status_code, status.HTTP_403_FORBIDDEN)

        # Sales cannot cancel an unpaid invoice (Admin only)
        self.client.force_authenticate(user=self.sales)
        inv_id = Invoice.objects.first().id
        self.assertEqual(
            self.client.post(f'/api/billing/invoices/{inv_id}/cancel/', {}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.admin)
        self.assertEqual(
            self.client.post(f'/api/billing/invoices/{inv_id}/cancel/', {'reason': 'Test cancel'}, format='json').status_code,
            status.HTTP_200_OK,
        )


class GovIntegrationAndEwayBillTests(APITestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.admin = User.objects.create_user(username='g_admin', password='Password123!', role='admin')
        self.sales = User.objects.create_user(username='g_sales', password='Password123!', role='sales')
        self.hr = User.objects.create_user(username='g_hr', password='Password123!', role='hr')

        profile = CompanyProfile.get_solo()
        profile.company_name = 'Aycertis Life Sciences Pvt. Ltd.'
        profile.address = 'Andheri East, Mumbai'
        profile.city = 'Mumbai'
        profile.pincode = '400093'
        profile.gstin = '27AAACA8821B1Z3'
        profile.state_code = '27'
        profile.save()

        self.hospital = Customer.objects.create(
            name='Apollo Care Hospital',
            customer_type='hospital',
            address='MG Road, Bengaluru',
            city='Bengaluru',
            state_name='Karnataka',
            pincode='560001',
            gstin='29AAACA9988H1Z1',
            state_code='29',
            drug_license_number='KA-BLR-20B-77412',
            drug_license_expiry=self.today + timedelta(days=365),
        )
        self.patient = Customer.objects.create(
            name='Ramesh Verma',
            customer_type='patient',
            address='Green Park, New Delhi',
            city='New Delhi',
            state_name='Delhi',
            pincode='110016',
            gstin='',
            state_code='07',
        )
        self.product = Product.objects.create(
            name='Ceftriaxone 1g IV',
            hsn_code='30042019',
            unit='vial',
            mrp=Decimal('150.00'),
            gst_rate=Decimal('12.00'),
        )
        self.batch = Batch.objects.create(
            product=self.product,
            batch_number='CEF-202',
            manufacture_date=self.today - timedelta(days=20),
            expiry_date=self.today + timedelta(days=300),
            quantity=1000,
            status='active',
            qc_status='approved',
        )
        InventoryTransaction.objects.create(
            batch=self.batch,
            transaction_type='IN',
            quantity=1000,
            reference_type='OpeningStock',
            reference_id=self.batch.id,
            user=self.admin,
        )

    def _create_invoice(self, customer, qty=500, unit_price=Decimal('100.00')):
        so = inv_services.create_sale_order(
            user=self.sales,
            validated_order_data={
                'customer': customer,
                'order_date': self.today,
                'status': 'dispatched',
                'payment_status': 'pending',
            },
            validated_items=[
                {'product': self.product, 'batch': self.batch, 'quantity': qty, 'unit_price': unit_price},
            ],
        )
        self.client.force_authenticate(user=self.sales)
        res = self.client.post('/api/billing/invoices/', {'sale_order_id': so.id}, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        return Invoice.objects.get(pk=res.data['id'])

    def test_gstin_checksum_validation_and_local_fallback(self):
        clean_env = {
            'GSP_PROVIDER': '',
            'GSP_CLIENT_ID': '',
            'GSP_CLIENT_SECRET': '',
            'GSP_EMAIL': '',
            'GSP_API_KEY': '',
            'GSP_API_SECRET': '',
            'EWB_USERNAME': '',
            'EWB_PASSWORD': '',
        }
        with patch.dict(os.environ, clean_env):
            self.client.force_authenticate(user=self.sales)
            st = self.client.get('/api/billing/gov/status/')
            self.assertEqual(st.status_code, status.HTTP_200_OK)
            self.assertEqual(st.data['gsp_provider'], 'none')
            self.assertFalse(st.data['gstin_live_enabled'])
            self.assertFalse(st.data['eway_bill_live_enabled'])

            ok = self.client.get('/api/billing/lookup/gstin/27AAACA8821B1Z3/')
            self.assertEqual(ok.status_code, status.HTTP_200_OK)
            self.assertTrue(ok.data['valid'])
            self.assertEqual(ok.data['state_code'], '27')
            self.assertEqual(ok.data['state_name'], 'Maharashtra')
            self.assertEqual(ok.data['pan'], 'AAACA8821B')
            self.assertEqual(ok.data['entity_type'], 'Company')
            self.assertEqual(ok.data['source'], 'local_checksum')
            self.assertFalse(ok.data['live_lookup_configured'])

            # Bad Mod-36 checksum must return 400
            bad_chk = self.client.get('/api/billing/lookup/gstin/27AAACA8821B1Z5/')
            self.assertEqual(bad_chk.status_code, status.HTTP_400_BAD_REQUEST)

            # Bad format must return 400
            bad_fmt = self.client.get('/api/billing/lookup/gstin/INVALID123/')
            self.assertEqual(bad_fmt.status_code, status.HTTP_400_BAD_REQUEST)

            # HR role cannot query GSP status or GSTIN lookup
            self.client.force_authenticate(user=self.hr)
            self.assertEqual(self.client.get('/api/billing/gov/status/').status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(
                self.client.get('/api/billing/lookup/gstin/27AAACA8821B1Z3/').status_code,
                status.HTTP_403_FORBIDDEN,
            )

    @patch('billing.gov_integrations._http_json')
    def test_gstin_live_lookup_mastergst_and_sandbox(self, mock_http):
        self.client.force_authenticate(user=self.sales)

        # MasterGST adapter
        mock_http.return_value = {
            'data': {
                'lgnm': 'APOLLO CARE HOSPITALS PVT LTD',
                'tradeNam': 'Apollo Care Multispecialty',
                'sts': 'Active',
                'dty': 'Regular',
                'pradr': {
                    'addr': {
                        'bno': '12',
                        'st': 'MG Road',
                        'loc': 'Central',
                        'dst': 'Bengaluru',
                        'stcd': 'Karnataka',
                        'pncd': '560001',
                    }
                },
            }
        }
        with patch.dict(
            os.environ,
            {
                'GSP_PROVIDER': 'mastergst',
                'GSP_ENV': 'sandbox',
                'GSP_CLIENT_ID': 'cid_test',
                'GSP_CLIENT_SECRET': 'csec_test',
                'GSP_EMAIL': 'ops@aycertis.example',
            },
        ):
            res = self.client.get('/api/billing/lookup/gstin/29AAACA9988H1Z1/')
            self.assertEqual(res.status_code, status.HTTP_200_OK)
            self.assertEqual(res.data['source'], 'mastergst')
            self.assertTrue(res.data['live_lookup_configured'])
            self.assertEqual(res.data['legal_name'], 'APOLLO CARE HOSPITALS PVT LTD')
            self.assertEqual(res.data['city'], 'Bengaluru')
            self.assertEqual(res.data['pincode'], '560001')
            self.assertEqual(res.data['taxpayer_status'], 'Active')

        # Sandbox.co.in adapter (2 calls: /authenticate then /search)
        mock_http.side_effect = [
            {'access_token': 'sbx_tok_123'},
            {
                'data': {
                    'data': {
                        'lgnm': 'SUNRISE HEART CLINIC LLP',
                        'tradeNam': 'Sunrise Clinic',
                        'sts': 'Active',
                        'dty': 'Regular',
                        'pradr': {'addr': {'st': 'Baner Road', 'dst': 'Pune', 'stcd': 'Maharashtra', 'pncd': '411045'}},
                    }
                }
            },
        ]
        with patch.dict(
            os.environ,
            {
                'GSP_PROVIDER': 'sandbox',
                'GSP_ENV': 'sandbox',
                'GSP_API_KEY': 'key_test_1',
                'GSP_API_SECRET': 'sec_test_1',
            },
        ):
            res = self.client.get('/api/billing/lookup/gstin/27AABCS2233K1ZF/')
            self.assertEqual(res.status_code, status.HTTP_200_OK)
            self.assertEqual(res.data['source'], 'sandbox')
            self.assertEqual(res.data['trade_name'], 'Sunrise Clinic')
            self.assertEqual(res.data['pincode'], '411045')

    @patch('billing.gov_integrations._http_json')
    def test_pincode_and_ifsc_lookups(self, mock_http):
        # HR role is authenticated and allowed to use free PIN & IFSC lookups (e.g., employee bank info)
        self.client.force_authenticate(user=self.hr)

        mock_http.return_value = [
            {
                'Status': 'Success',
                'PostOffice': [
                    {'Name': 'Chakala MIDC', 'District': 'Mumbai', 'State': 'Maharashtra', 'Block': 'Andheri'}
                ],
            }
        ]
        pin_res = self.client.get('/api/billing/lookup/pincode/400093/')
        self.assertEqual(pin_res.status_code, status.HTTP_200_OK)
        self.assertEqual(pin_res.data['city'], 'Mumbai')
        self.assertEqual(pin_res.data['state_name'], 'Maharashtra')
        self.assertEqual(pin_res.data['state_code'], '27')
        self.assertEqual(self.client.get('/api/billing/lookup/pincode/012345/').status_code, status.HTTP_400_BAD_REQUEST)

        mock_http.return_value = {
            'BANK': 'HDFC Bank',
            'BRANCH': 'ANDHERI EAST',
            'CITY': 'MUMBAI',
            'STATE': 'MAHARASHTRA',
            'ADDRESS': 'MIDC Road',
        }
        ifsc_res = self.client.get('/api/billing/lookup/ifsc/HDFC0000142/')
        self.assertEqual(ifsc_res.status_code, status.HTTP_200_OK)
        self.assertEqual(ifsc_res.data['bank_name'], 'HDFC Bank')
        self.assertEqual(ifsc_res.data['branch'], 'ANDHERI EAST')
        self.assertEqual(self.client.get('/api/billing/lookup/ifsc/BADIFSC/').status_code, status.HTTP_400_BAD_REQUEST)

    @patch('billing.gov_integrations._http_json')
    def test_nic_eway_bill_json_live_manual_and_cancel_lifecycle(self, mock_http):
        inv = self._create_invoice(self.hospital, qty=500, unit_price=Decimal('100.00'))
        self.assertTrue(inv.eway_bill_required)

        # Update transport metadata
        tr_res = self.client.patch(
            f'/api/billing/invoices/{inv.id}/transport/',
            {
                'transport_mode': '1',
                'transporter_name': 'BlueDart ColdChain',
                'transporter_id': '27AAACB0446L1Z1',
                'vehicle_number': 'mh 12 ab 4321',
                'distance_km': 980,
            },
            format='json',
        )
        self.assertEqual(tr_res.status_code, status.HTTP_200_OK)
        self.assertEqual(tr_res.data['vehicle_number'], 'MH 12 AB 4321')
        self.assertEqual(tr_res.data['distance_km'], 980)

        # Official NIC v1.03 JSON export
        json_res = self.client.get(f'/api/billing/invoices/{inv.id}/eway-bill-json/')
        self.assertEqual(json_res.status_code, status.HTTP_200_OK)
        self.assertEqual(json_res.data['fromGstin'], '27AAACA8821B1Z3')
        self.assertEqual(json_res.data['toGstin'], '29AAACA9988H1Z1')
        self.assertEqual(json_res.data['fromPincode'], 400093)
        self.assertEqual(json_res.data['toPincode'], 560001)
        self.assertEqual(json_res.data['vehicleNo'], 'MH12AB4321')
        self.assertEqual(json_res.data['igstValue'], 6000.0)
        self.assertEqual(json_res.data['itemList'][0]['hsnCode'], 30042019)

        # B2C patient invoice maps toGstin to "URP"
        b2c_inv = self._create_invoice(self.patient, qty=2, unit_price=Decimal('100.00'))
        self.assertFalse(b2c_inv.eway_bill_required)
        b2c_json = self.client.get(f'/api/billing/invoices/{b2c_inv.id}/eway-bill-json/')
        self.assertEqual(b2c_json.status_code, status.HTTP_200_OK)
        self.assertEqual(b2c_json.data['toGstin'], 'URP')

        # Missing buyer pincode returns 400
        self.hospital.pincode = ''
        self.hospital.save(update_fields=['pincode'])
        self.assertEqual(
            self.client.get(f'/api/billing/invoices/{inv.id}/eway-bill-json/').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.hospital.pincode = '560001'
        self.hospital.save(update_fields=['pincode'])

        # Live GSP generation fails cleanly with 400 when .env GSP keys are blank
        with patch.dict(os.environ, {'GSP_PROVIDER': '', 'EWB_USERNAME': '', 'EWB_PASSWORD': ''}):
            unconf = self.client.post(
                f'/api/billing/invoices/{inv.id}/generate-eway-bill/',
                {'mode': 'live'},
                format='json',
            )
            self.assertEqual(unconf.status_code, status.HTTP_400_BAD_REQUEST)

        # Live GSP generation succeeds when MasterGST + EWB credentials are configured
        mock_http.return_value = {
            'data': {
                'ewayBillNo': '181009988776',
                'ewayBillDate': '29/11/2026 10:15:00 AM',
                'validUpto': '03/12/2026 11:59:00 PM',
            }
        }
        with patch.dict(
            os.environ,
            {
                'GSP_PROVIDER': 'mastergst',
                'GSP_ENV': 'sandbox',
                'GSP_CLIENT_ID': 'cid_test',
                'GSP_CLIENT_SECRET': 'csec_test',
                'GSP_EMAIL': 'ops@aycertis.example',
                'EWB_USERNAME': '27AAACA8821B1Z3_erp',
                'EWB_PASSWORD': 'secret_ewb_password',
            },
        ):
            live_res = self.client.post(
                f'/api/billing/invoices/{inv.id}/generate-eway-bill/',
                {'mode': 'live', 'distance_km': 985},
                format='json',
            )
            self.assertEqual(live_res.status_code, status.HTTP_200_OK)
            self.assertEqual(live_res.data['eway_bill_number'], '181009988776')
            self.assertEqual(live_res.data['eway_bill_status'], 'generated')

            # Duplicate active e-Way Bill must be blocked
            dup_ewb = self.client.post(
                f'/api/billing/invoices/{inv.id}/generate-eway-bill/',
                {'mode': 'manual', 'eway_bill_number': '191001122334'},
                format='json',
            )
            self.assertEqual(dup_ewb.status_code, status.HTTP_400_BAD_REQUEST)

        # Sales cannot cancel e-Way Bill (Admin only)
        self.assertEqual(
            self.client.post(f'/api/billing/invoices/{inv.id}/cancel-eway-bill/', {}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.force_authenticate(user=self.admin)
        cancel_res = self.client.post(
            f'/api/billing/invoices/{inv.id}/cancel-eway-bill/',
            {'reason': 'Vehicle breakdown'},
            format='json',
        )
        self.assertEqual(cancel_res.status_code, status.HTTP_200_OK)
        self.assertEqual(cancel_res.data['eway_bill_status'], 'cancelled')

        # After cancellation, recording a new manual portal EWB # succeeds
        self.client.force_authenticate(user=self.sales)
        manual_res = self.client.post(
            f'/api/billing/invoices/{inv.id}/generate-eway-bill/',
            {'mode': 'manual', 'eway_bill_number': '191001122334'},
            format='json',
        )
        self.assertEqual(manual_res.status_code, status.HTTP_200_OK)
        self.assertEqual(manual_res.data['eway_bill_number'], '191001122334')
        self.assertEqual(manual_res.data['eway_bill_status'], 'generated')
        self.assertGreaterEqual(AuditLog.objects.filter(model_name='Invoice', object_id=inv.id).count(), 4)
        self.assertEqual(check_data_integrity(), [])
