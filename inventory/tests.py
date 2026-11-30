from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from .models import (
    AuditLog,
    Batch,
    Customer,
    InventoryTransaction,
    Manufacturer,
    Payment,
    Product,
    PurchaseOrder,
    SaleOrder,
)

User = get_user_model()


class InventoryWorkflowAndRBACTests(APITestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.admin = User.objects.create_user(username='admin', password='Password123!', role='admin')
        self.inv_mgr = User.objects.create_user(username='invmgr', password='Password123!', role='inventory_manager')
        self.sales = User.objects.create_user(username='sales', password='Password123!', role='sales')
        self.hr = User.objects.create_user(username='hr', password='Password123!', role='hr')

        self.manufacturer = Manufacturer.objects.create(name='Acme Pharma Labs', gstin='27ABCDE1234F1Z5')
        self.customer = Customer.objects.create(name='City Hospital', customer_type='hospital')
        self.product_a = Product.objects.create(name='Paracetamol 500mg', category='Analgesic', hsn_code='3004', unit='strip')
        self.product_b = Product.objects.create(name='Amoxicillin 250mg', category='Antibiotic', hsn_code='3004', unit='box')

    def test_rbac_enforcement_across_roles(self):
        # HR has no access to inventory or audit logs
        self.client.force_authenticate(user=self.hr)
        self.assertEqual(self.client.get('/api/inventory/products/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.get('/api/inventory/audit-logs/').status_code, status.HTTP_403_FORBIDDEN)

        # Sales can read products, cannot create/delete products or create POs
        self.client.force_authenticate(user=self.sales)
        self.assertEqual(self.client.get('/api/inventory/products/').status_code, status.HTTP_200_OK)
        self.assertEqual(
            self.client.post('/api/inventory/products/', {'name': 'X', 'unit': 'pcs'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(self.client.delete(f'/api/inventory/products/{self.product_a.id}/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.get('/api/inventory/purchase-orders/').status_code, status.HTTP_403_FORBIDDEN)

        # Inventory manager can create products, cannot delete products or view audit logs
        self.client.force_authenticate(user=self.inv_mgr)
        create_res = self.client.post('/api/inventory/products/', {'name': 'Vitamin D3', 'unit': 'bottle'}, format='json')
        self.assertEqual(create_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(
            self.client.delete(f"/api/inventory/products/{create_res.data['id']}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(self.client.get('/api/inventory/audit-logs/').status_code, status.HTTP_403_FORBIDDEN)

        # Admin can read audit logs and inventory-transactions ledger is strictly read-only
        self.client.force_authenticate(user=self.admin)
        self.assertEqual(self.client.get('/api/inventory/audit-logs/').status_code, status.HTTP_200_OK)
        self.assertEqual(
            self.client.post('/api/inventory/inventory-transactions/', {}, format='json').status_code,
            status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    def test_purchase_order_create_edit_receive_and_audit(self):
        self.client.force_authenticate(user=self.inv_mgr)

        # Client sends tampered total_amount=1; server must compute 100 * 12.50 = 1250.00
        create_res = self.client.post(
            '/api/inventory/purchase-orders/',
            {
                'manufacturer_id': self.manufacturer.id,
                'order_date': str(self.today),
                'payment_due_date': '',
                'status': 'pending',
                'payment_status': 'pending',
                'total_amount': '1.00',
                'items': [
                    {'product_id': self.product_a.id, 'quantity': 100, 'unit_price': '12.50'},
                ],
            },
            format='json',
        )
        self.assertEqual(create_res.status_code, status.HTTP_201_CREATED)
        po_id = create_res.data['id']
        self.assertEqual(Decimal(create_res.data['total_amount']), Decimal('1250.00'))
        self.assertTrue(AuditLog.objects.filter(model_name='PurchaseOrder', object_id=po_id, action='create').exists())

        # Single atomic PUT updates items and recalculates total_amount
        update_res = self.client.put(
            f'/api/inventory/purchase-orders/{po_id}/',
            {
                'manufacturer_id': self.manufacturer.id,
                'order_date': str(self.today),
                'payment_due_date': None,
                'status': 'pending',
                'payment_status': 'pending',
                'items': [
                    {'product_id': self.product_a.id, 'quantity': 50, 'unit_price': '10.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(update_res.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(update_res.data['total_amount']), Decimal('500.00'))
        poi_id = update_res.data['items'][0]['id']

        # PurchaseOrderItem endpoint works without removed batch_number filter crash
        poi_list = self.client.get(f'/api/inventory/purchase-order-items/?purchase_order={po_id}')
        self.assertEqual(poi_list.status_code, status.HTTP_200_OK)

        # Receiving with expiry <= manufacture date must fail cleanly with 400
        bad_receive = self.client.post(
            f'/api/inventory/purchase-orders/{po_id}/receive/',
            {
                'items': [
                    {
                        'purchase_order_item_id': poi_id,
                        'batches': [
                            {
                                'batch_number': 'B-BAD',
                                'manufacture_date': str(self.today),
                                'expiry_date': str(self.today),
                                'quantity': 50,
                            }
                        ],
                    }
                ]
            },
            format='json',
        )
        self.assertEqual(bad_receive.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(PurchaseOrder.objects.get(pk=po_id).status, 'pending')

        # Valid receive creates batch + IN transaction + marks PO received
        ok_receive = self.client.post(
            f'/api/inventory/purchase-orders/{po_id}/receive/',
            {
                'items': [
                    {
                        'purchase_order_item_id': poi_id,
                        'batches': [
                            {
                                'batch_number': 'B-100',
                                'manufacture_date': str(self.today - timedelta(days=10)),
                                'expiry_date': str(self.today + timedelta(days=180)),
                                'quantity': 50,
                            }
                        ],
                    }
                ]
            },
            format='json',
        )
        self.assertEqual(ok_receive.status_code, status.HTTP_200_OK)
        self.assertEqual(ok_receive.data['status'], 'received')
        self.assertEqual(Batch.objects.filter(batch_number='B-100').first().quantity, 50)
        self.assertTrue(
            InventoryTransaction.objects.filter(transaction_type='IN', reference_id=po_id, quantity=50).exists()
        )

        # Admin cannot delete an already-received PO
        self.client.force_authenticate(user=self.admin)
        del_res = self.client.delete(f'/api/inventory/purchase-orders/{po_id}/')
        self.assertEqual(del_res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_sale_order_stock_validation_deduction_edit_and_restore(self):
        active_batch = Batch.objects.create(
            product=self.product_a,
            batch_number='A-ACT-1',
            manufacture_date=self.today - timedelta(days=30),
            expiry_date=self.today + timedelta(days=120),
            quantity=30,
            status='active',
        )
        expired_batch = Batch.objects.create(
            product=self.product_a,
            batch_number='A-EXP-1',
            manufacture_date=self.today - timedelta(days=400),
            expiry_date=self.today - timedelta(days=1),
            quantity=10,
            status='active',  # Even if DB status wasn't flipped yet, expiry_date check blocks it
        )
        InventoryTransaction.objects.create(
            batch=active_batch,
            transaction_type='IN',
            quantity=30,
            reference_type='PurchaseOrder',
            reference_id=999,
            user=self.inv_mgr,
        )

        self.client.force_authenticate(user=self.sales)

        # 1. Cannot sell expired batch
        res_exp = self.client.post(
            '/api/inventory/sale-orders/',
            {
                'customer_id': self.customer.id,
                'order_date': str(self.today),
                'items': [{'product_id': self.product_a.id, 'batch_id': expired_batch.id, 'quantity': 2, 'unit_price': '20.00'}],
            },
            format='json',
        )
        self.assertEqual(res_exp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(SaleOrder.objects.count(), 0)

        # 2. Cannot sell batch belonging to a different product
        res_mismatch = self.client.post(
            '/api/inventory/sale-orders/',
            {
                'customer_id': self.customer.id,
                'order_date': str(self.today),
                'items': [{'product_id': self.product_b.id, 'batch_id': active_batch.id, 'quantity': 2, 'unit_price': '20.00'}],
            },
            format='json',
        )
        self.assertEqual(res_mismatch.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(SaleOrder.objects.count(), 0)

        # 3. Cannot oversell stock
        res_over = self.client.post(
            '/api/inventory/sale-orders/',
            {
                'customer_id': self.customer.id,
                'order_date': str(self.today),
                'items': [{'product_id': self.product_a.id, 'batch_id': active_batch.id, 'quantity': 31, 'unit_price': '20.00'}],
            },
            format='json',
        )
        self.assertEqual(res_over.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(SaleOrder.objects.count(), 0)
        active_batch.refresh_from_db()
        self.assertEqual(active_batch.quantity, 30)

        # 4. Valid sale deducts stock, records OUT txn, computes total server-side
        res_ok = self.client.post(
            '/api/inventory/sale-orders/',
            {
                'customer_id': self.customer.id,
                'order_date': str(self.today),
                'total_amount': '0.01',
                'items': [{'product_id': self.product_a.id, 'batch_id': active_batch.id, 'quantity': 12, 'unit_price': '25.00'}],
            },
            format='json',
        )
        self.assertEqual(res_ok.status_code, status.HTTP_201_CREATED)
        so_id = res_ok.data['id']
        self.assertEqual(Decimal(res_ok.data['total_amount']), Decimal('300.00'))
        active_batch.refresh_from_db()
        self.assertEqual(active_batch.quantity, 18)
        self.assertTrue(
            InventoryTransaction.objects.filter(transaction_type='OUT', reference_id=so_id, quantity=12).exists()
        )

        # Product inventory-stats must still show total_quantity_received=30 while current_stock=18
        stats_res = self.client.get(f'/api/inventory/products/{self.product_a.id}/inventory-stats/')
        self.assertEqual(stats_res.status_code, status.HTTP_200_OK)
        self.assertEqual(stats_res.data['current_stock'], 18)
        self.assertEqual(stats_res.data['total_quantity_received'], 30)
        self.assertEqual(stats_res.data['total_quantity_sold'], 12)

        # 5. Editing quantity from 12 -> 20 adjusts stock to 10
        edit_res = self.client.put(
            f'/api/inventory/sale-orders/{so_id}/',
            {
                'customer_id': self.customer.id,
                'order_date': str(self.today),
                'status': 'dispatched',
                'payment_status': 'pending',
                'items': [{'product_id': self.product_a.id, 'batch_id': active_batch.id, 'quantity': 20, 'unit_price': '25.00'}],
            },
            format='json',
        )
        self.assertEqual(edit_res.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(edit_res.data['total_amount']), Decimal('500.00'))
        active_batch.refresh_from_db()
        self.assertEqual(active_batch.quantity, 10)

        # 6. Deleting order as admin restores stock back to 30
        self.client.force_authenticate(user=self.admin)
        del_res = self.client.delete(f'/api/inventory/sale-orders/{so_id}/')
        self.assertEqual(del_res.status_code, status.HTTP_204_NO_CONTENT)
        active_batch.refresh_from_db()
        self.assertEqual(active_batch.quantity, 30)

    def test_smart_reports_accuracy_and_validation(self):
        # Product A has 1 expired batch (qty 5) and 1 expiring-in-15-days batch (qty 8)
        # Product B has 0 batches -> MUST appear in low-stock report!
        Batch.objects.create(
            product=self.product_a,
            batch_number='EXP-1',
            manufacture_date=self.today - timedelta(days=365),
            expiry_date=self.today - timedelta(days=5),
            quantity=5,
            status='active',
        )
        Batch.objects.create(
            product=self.product_a,
            batch_number='SOON-1',
            manufacture_date=self.today - timedelta(days=100),
            expiry_date=self.today + timedelta(days=15),
            quantity=8,
            status='active',
        )

        ct = ContentType.objects.get_for_model(Customer)
        Payment.objects.create(payment_type='payable', amount=Decimal('400.00'), status='pending', content_type=ct, object_id=1)
        Payment.objects.create(payment_type='receivable', amount=Decimal('650.50'), status='pending', content_type=ct, object_id=2)

        self.client.force_authenticate(user=self.inv_mgr)

        # Expired stock report
        exp_res = self.client.get('/api/inventory/reports/expired-stock/?days=30')
        self.assertEqual(exp_res.status_code, status.HTTP_200_OK)
        self.assertEqual(exp_res.data['expired_count'], 1)
        self.assertEqual(exp_res.data['expiring_soon_count'], 1)
        self.assertEqual(exp_res.data['total_count'], 2)

        bad_exp = self.client.get('/api/inventory/reports/expired-stock/?days=abc')
        self.assertEqual(bad_exp.status_code, status.HTTP_400_BAD_REQUEST)

        # Low stock report (threshold=10): both product_a (usable=8, ignoring expired 5) and product_b (usable=0)
        low_res = self.client.get('/api/inventory/reports/low-stock/?threshold=10')
        self.assertEqual(low_res.status_code, status.HTTP_200_OK)
        by_id = {row['product__id']: row['total_quantity'] for row in low_res.data}
        self.assertEqual(by_id[self.product_a.id], 8)
        self.assertEqual(by_id[self.product_b.id], 0)

        # Outstanding payments report includes totals
        pay_res = self.client.get('/api/inventory/reports/outstanding-payments/')
        self.assertEqual(pay_res.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(pay_res.data['total_payables']), Decimal('400.00'))
        self.assertEqual(Decimal(pay_res.data['total_receivables']), Decimal('650.50'))
        self.assertEqual(Decimal(pay_res.data['total']), Decimal('1050.50'))

        # Available-only batches excludes expired batch
        avail_res = self.client.get('/api/inventory/batches/?available_only=true')
        self.assertEqual(avail_res.status_code, status.HTTP_200_OK)
        self.assertEqual([b['batch_number'] for b in avail_res.data], ['SOON-1'])

    def test_batch_stock_adjustment_and_cancel_reversal_integrity(self):
        from .integrity import check_data_integrity

        batch = Batch.objects.create(
            product=self.product_a,
            batch_number='ADJ-01',
            manufacture_date=self.today - timedelta(days=30),
            expiry_date=self.today + timedelta(days=180),
            quantity=25,
            status='active',
        )
        InventoryTransaction.objects.create(
            batch=batch,
            transaction_type='IN',
            quantity=25,
            reference_type='PurchaseOrder',
            reference_id=10,
            user=self.inv_mgr,
        )

        # Inventory manager can adjust stock downward but not below zero
        self.client.force_authenticate(user=self.inv_mgr)
        bad_adj = self.client.post(
            f'/api/inventory/batches/{batch.id}/adjust-stock/',
            {'delta': -30, 'remarks': 'Too large'},
            format='json',
        )
        self.assertEqual(bad_adj.status_code, status.HTTP_400_BAD_REQUEST)

        ok_adj = self.client.post(
            f'/api/inventory/batches/{batch.id}/adjust-stock/',
            {'delta': -5, 'remarks': 'Breakage'},
            format='json',
        )
        self.assertEqual(ok_adj.status_code, status.HTTP_200_OK)
        self.assertEqual(ok_adj.data['quantity'], 20)

        # Sales creates an order for 8 -> stock drops to 12, then cancels -> stock restores to 20
        self.client.force_authenticate(user=self.sales)
        so_res = self.client.post(
            '/api/inventory/sale-orders/',
            {
                'customer_id': self.customer.id,
                'order_date': str(self.today),
                'items': [{'product_id': self.product_a.id, 'batch_id': batch.id, 'quantity': 8, 'unit_price': '15.00'}],
            },
            format='json',
        )
        self.assertEqual(so_res.status_code, status.HTTP_201_CREATED)
        so_id = so_res.data['id']
        batch.refresh_from_db()
        self.assertEqual(batch.quantity, 12)

        cancel_res = self.client.patch(
            f'/api/inventory/sale-orders/{so_id}/',
            {'status': 'cancelled'},
            format='json',
        )
        self.assertEqual(cancel_res.status_code, status.HTTP_200_OK)
        batch.refresh_from_db()
        self.assertEqual(batch.quantity, 20)

        # Reopening a cancelled order must be blocked
        reopen_res = self.client.patch(
            f'/api/inventory/sale-orders/{so_id}/',
            {'status': 'pending'},
            format='json',
        )
        self.assertEqual(reopen_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Ledger reconciliation & integrity check must pass cleanly
        self.assertEqual(check_data_integrity(), [])

    def test_seed_demo_data_idempotency_integrity_and_dashboard_apis(self):
        from django.core.management import call_command
        from .integrity import check_data_integrity

        # Run twice to verify full idempotency
        call_command('seed_demo_data')
        counts_after_first = (
            Product.objects.count(),
            PurchaseOrder.objects.count(),
            SaleOrder.objects.count(),
            Batch.objects.count(),
            InventoryTransaction.objects.count(),
            Payment.objects.count(),
        )
        call_command('seed_demo_data')
        counts_after_second = (
            Product.objects.count(),
            PurchaseOrder.objects.count(),
            SaleOrder.objects.count(),
            Batch.objects.count(),
            InventoryTransaction.objects.count(),
            Payment.objects.count(),
        )
        self.assertEqual(counts_after_first, counts_after_second)
        self.assertEqual(check_data_integrity(), [])

        # Verify every dashboard endpoint returns rich, accurate data on the seeded set
        self.client.force_authenticate(user=self.admin)

        low_stock = self.client.get('/api/inventory/reports/low-stock/').data
        low_names = {row['product__name'] for row in low_stock}
        self.assertIn('Ondansetron 4mg Syrup', low_names)  # 0 stock
        self.assertIn('Ceftriaxone 1g Injection', low_names)  # 8 stock
        self.assertIn('Cusyp', low_names)  # 7 stock

        exp_report = self.client.get('/api/inventory/reports/expired-stock/?days=30').data
        self.assertGreaterEqual(exp_report['expired_count'], 1)
        self.assertGreaterEqual(exp_report['expiring_soon_count'], 2)
        self.assertEqual(exp_report['total_count'], exp_report['expired_count'] + exp_report['expiring_soon_count'])

        pay_report = self.client.get('/api/inventory/reports/outstanding-payments/').data
        self.assertGreater(Decimal(pay_report['total_payables']), Decimal('0'))
        self.assertGreater(Decimal(pay_report['total_receivables']), Decimal('0'))
        self.assertEqual(
            Decimal(pay_report['total']),
            Decimal(pay_report['total_payables']) + Decimal(pay_report['total_receivables']),
        )

        # Verify ?limit=5 pagination & newest-first ordering on recent inventory movements
        txns_res = self.client.get('/api/inventory/inventory-transactions/?limit=5')
        self.assertEqual(txns_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(txns_res.data['results']), 5)
        self.assertTrue(all(row.get('product_name') and row.get('batch_number') for row in txns_res.data['results']))

        # Audit logs were populated by service-layer seeding
        audit_res = self.client.get('/api/inventory/audit-logs/')
        self.assertEqual(audit_res.status_code, status.HTTP_200_OK)
        self.assertGreater(len(audit_res.data), 0)

    def test_qc_quarantined_batch_blocked_and_per_product_reorder_level(self):
        # Product with custom reorder_level=50 and usable stock=30 should appear in low-stock report
        high_reorder = Product.objects.create(
            name='Insulin Glargine',
            category='Diabetology',
            unit='pen',
            reorder_level=50,
            storage_condition='cold_chain',
        )
        Batch.objects.create(
            product=high_reorder,
            batch_number='INS-01',
            manufacture_date=self.today - timedelta(days=10),
            expiry_date=self.today + timedelta(days=180),
            quantity=30,
            status='active',
            qc_status='approved',
        )
        quarantined = Batch.objects.create(
            product=self.product_a,
            batch_number='QUAR-01',
            manufacture_date=self.today - timedelta(days=5),
            expiry_date=self.today + timedelta(days=200),
            quantity=50,
            status='active',
            qc_status='quarantined',
        )

        # Quarantined batch cannot be sold
        self.client.force_authenticate(user=self.sales)
        bad_sale = self.client.post(
            '/api/inventory/sale-orders/',
            {
                'customer_id': self.customer.id,
                'order_date': str(self.today),
                'items': [{'product_id': self.product_a.id, 'batch_id': quarantined.id, 'quantity': 5, 'unit_price': '10.00'}],
            },
            format='json',
        )
        self.assertEqual(bad_sale.status_code, status.HTTP_400_BAD_REQUEST)

        # Quarantined batch excluded from ?available_only=true
        avail = self.client.get('/api/inventory/batches/?available_only=true').data
        self.assertNotIn('QUAR-01', [b['batch_number'] for b in avail])

        # Default low-stock report uses each product's reorder_level
        low_default = self.client.get('/api/inventory/reports/low-stock/').data
        low_map = {row['product__name']: row for row in low_default}
        self.assertIn('Insulin Glargine', low_map)
        self.assertEqual(low_map['Insulin Glargine']['reorder_level'], 50)
        self.assertEqual(low_map['Insulin Glargine']['total_quantity'], 30)
