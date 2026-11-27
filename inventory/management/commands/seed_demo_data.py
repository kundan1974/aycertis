"""
Idempotent management command to seed realistic pharmaceutical demo data through
the domain service layer and audit full database integrity afterward.

Usage:
    python manage.py seed_demo_data
    python manage.py seed_demo_data --verify-only
"""

from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from inventory import services
from inventory.integrity import check_data_integrity
from inventory.models import (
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
DEMO_TAG = '[DEMO]'


class Command(BaseCommand):
    help = 'Seed realistic pharma demo data (idempotent) and verify database integrity.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--verify-only',
            action='store_true',
            help='Only run the data integrity audit without inserting demo records.',
        )

    def handle(self, *args, **options):
        if not options['verify_only']:
            self._seed_all()

        errors = check_data_integrity()
        if errors:
            for err in errors:
                self.stderr.write(self.style.ERROR(f'INTEGRITY ERROR: {err}'))
            raise CommandError(f'Data integrity audit failed with {len(errors)} error(s).')

        self.stdout.write(self.style.SUCCESS('Data integrity audit PASSED (0 discrepancies).'))

    @transaction.atomic
    def _seed_all(self):
        today = timezone.localdate()

        # 0. Ensure any existing superuser has role='admin'
        for su in User.objects.filter(is_superuser=True).exclude(role='admin'):
            su.role = 'admin'
            su.save(update_fields=['role'])
            self.stdout.write(f'Updated superuser {su.username} role -> admin')

        # 1. Demo users across all roles
        demo_users = {}
        user_specs = [
            ('demo_admin', 'admin@aycertis.local', 'Aarav', 'Mehta', 'admin', 'Management'),
            ('demo_invmgr', 'inventory@aycertis.local', 'Priya', 'Sharma', 'inventory_manager', 'Supply Chain'),
            ('demo_sales', 'sales@aycertis.local', 'Rohan', 'Kapoor', 'sales', 'Hospital Sales'),
            ('demo_hr', 'hr@aycertis.local', 'Neha', 'Iyer', 'hr', 'Human Resources'),
        ]
        for username, email, first, last, role, dept in user_specs:
            user, created = User.objects.get_or_create(
                username=username,
                defaults={
                    'email': email,
                    'first_name': first,
                    'last_name': last,
                    'role': role,
                    'department': dept,
                },
            )
            if created:
                user.set_password('DemoPass@123')
                user.save()
            demo_users[role] = user

        inv_user = demo_users['inventory_manager']
        sales_user = demo_users['sales']

        # 2. Contract Manufacturers
        manufacturer_specs = [
            {
                'name': 'Acme Pharma Labs',
                'contact_person': 'Vikram Desai',
                'phone': '+91-9820112233',
                'email': 'orders@acmepharma.example',
                'address': 'Plot 14, Pharma SEZ, Baddi, Himachal Pradesh 173205',
                'gstin': '02AAACA1234B1Z5',
            },
            {
                'name': 'MedCore Formulations Pvt. Ltd.',
                'contact_person': 'Sunita Rao',
                'phone': '+91-9811223344',
                'email': 'dispatch@medcore.example',
                'address': 'Sector 8, SIDCUL Industrial Area, Haridwar, Uttarakhand 249403',
                'gstin': '05AABCM4567D1Z2',
            },
            {
                'name': 'BioVax Sterile Labs',
                'contact_person': 'Dr. Kiran Reddy',
                'phone': '+91-9848011223',
                'email': 'qa@biovax.example',
                'address': 'Genome Valley, Phase II, Hyderabad, Telangana 500078',
                'gstin': '36AAACB7890E1Z9',
            },
            {
                'name': 'Zenith Nutraceuticals',
                'contact_person': 'Manish Patel',
                'phone': '+91-9825099887',
                'email': 'sales@zenithnutra.example',
                'address': 'Changodar GIDC, Sanand, Ahmedabad, Gujarat 382213',
                'gstin': '24AAICZ3456F1Z1',
            },
        ]
        manufacturers = {}
        for spec in manufacturer_specs:
            mfg, _ = Manufacturer.objects.get_or_create(name=spec['name'], defaults=spec)
            # Fill blank fields on pre-existing manufacturer without overwriting non-empty user data
            changed = False
            for field in ('contact_person', 'phone', 'email', 'address', 'gstin'):
                if not getattr(mfg, field) and spec[field]:
                    setattr(mfg, field, spec[field])
                    changed = True
            if changed:
                mfg.save()
            manufacturers[spec['name']] = mfg

        # 3. Customers (Hospitals, Clinics, Distributor, Direct Patient)
        customer_specs = [
            {
                'name': 'Apollo Care Multispecialty Hospital',
                'customer_type': 'hospital',
                'contact_person': 'Dr. Ananya Nair (Chief Pharmacist)',
                'phone': '+91-9810044556',
                'email': 'pharmacy@apollocare.example',
                'address': 'MG Road, Bengaluru, Karnataka 560001',
                'gstin': '29AAACA9988H1Z4',
            },
            {
                'name': 'Sunrise Heart & Neuro Clinic',
                'customer_type': 'clinic',
                'contact_person': 'Dr. Rajesh Kulkarni',
                'phone': '+91-9822055667',
                'email': 'procurement@sunriseclinic.example',
                'address': 'Baner Road, Pune, Maharashtra 411045',
                'gstin': '27AABCS2233K1Z8',
            },
            {
                'name': 'MedLink Regional Distributors',
                'customer_type': 'distributor',
                'contact_person': 'Suresh Agarwal',
                'phone': '+91-9830066778',
                'email': 'orders@medlinkdist.example',
                'address': 'Dawa Bazar, Indore, Madhya Pradesh 452001',
                'gstin': '23AAACM6677L1Z3',
            },
            {
                'name': 'GreenCross Polyclinic & Diagnostics',
                'customer_type': 'clinic',
                'contact_person': 'Meera Joshi',
                'phone': '+91-9818077889',
                'email': 'store@greencross.example',
                'address': 'Sector 18, Noida, Uttar Pradesh 201301',
                'gstin': '09AAACG8899M1Z6',
            },
            {
                'name': 'Ramesh Verma (Direct Patient)',
                'customer_type': 'retail',
                'contact_person': 'Ramesh Verma',
                'phone': '+91-9899112233',
                'email': 'ramesh.verma@example.com',
                'address': '42 Green Park Extension, New Delhi 110016',
                'gstin': '',
            },
        ]
        customers = {}
        for spec in customer_specs:
            cust, _ = Customer.objects.get_or_create(name=spec['name'], defaults=spec)
            customers[spec['name']] = cust

        # 4. Products (reuses existing products if already present)
        product_specs = [
            ('Paracetamol 500mg', 'Analgesic', '30049099', 'strip', 'Antipyretic & analgesic tablets (10x15 pack)'),
            ('Amoxycillin 250mg', 'Antibiotics', '30041020', 'box', 'Broad-spectrum penicillin antibiotic capsules'),
            ('Cusyp', 'Supportive care', '30049011', 'bottle', 'Soothing cough & throat syrup 100ml'),
            ('Azithromycin 500mg', 'Antibiotics', '30042099', 'strip', 'Macrolide antibiotic tablets (3-tab strip)'),
            ('Pantoprazole 40mg IV', 'Gastroenterology', '30049099', 'vial', 'Lyophilized PPI injection for hospital ICU use'),
            ('Ceftriaxone 1g Injection', 'Antibiotics', '30042019', 'vial', '3rd-generation cephalosporin IV/IM vial'),
            ('Vitamin D3 60000 IU', 'Supplements', '30045090', 'box', 'Cholecalciferol softgel capsules (4-cap strip)'),
            ('Metformin 500mg SR', 'Diabetology', '30049099', 'strip', 'Sustained-release oral antidiabetic tablets'),
            ('Ondansetron 4mg Syrup', 'Supportive care', '30049099', 'bottle', 'Pediatric antiemetic oral solution 30ml (0-stock alert test)'),
        ]
        products = {}
        for name, category, hsn, unit, desc in product_specs:
            prod, _ = Product.objects.get_or_create(
                name=name,
                defaults={
                    'category': category,
                    'hsn_code': hsn,
                    'unit': unit,
                    'description': desc,
                    'is_active': True,
                },
            )
            products[name] = prod

        # Skip transactional seeding if demo orders already exist (keeps command strictly idempotent)
        if PurchaseOrder.objects.filter(remarks__contains=DEMO_TAG).exists():
            self.stdout.write(self.style.WARNING('Demo orders & batches already seeded; skipping duplicate creation.'))
            return

        # 5. Purchase Orders + Batch Receiving (via services for full stock & audit integrity)
        po_a = services.create_purchase_order(
            user=inv_user,
            validated_order_data={
                'manufacturer': manufacturers['MedCore Formulations Pvt. Ltd.'],
                'order_date': today - timedelta(days=40),
                'payment_due_date': today - timedelta(days=10),
                'status': 'pending',
                'payment_status': 'paid',
                'remarks': f'{DEMO_TAG} Monthly oral solid replenishment',
            },
            validated_items=[
                {'product': products['Paracetamol 500mg'], 'quantity': 300, 'unit_price': Decimal('18.50')},
                {'product': products['Azithromycin 500mg'], 'quantity': 150, 'unit_price': Decimal('62.00')},
                {'product': products['Metformin 500mg SR'], 'quantity': 250, 'unit_price': Decimal('24.00')},
            ],
        )
        po_a_items = {i.product.name: i for i in po_a.items.select_related('product')}
        services.receive_purchase_order(
            user=inv_user,
            po=po_a,
            validated_items_data=[
                {
                    'purchase_order_item_id': po_a_items['Paracetamol 500mg'].id,
                    'batches': [
                        {
                            'batch_number': 'PCM-26A',
                            'manufacture_date': today - timedelta(days=340),
                            'expiry_date': today + timedelta(days=18),  # Expiring soon (<30d)
                            'quantity': 100,
                        },
                        {
                            'batch_number': 'PCM-26B',
                            'manufacture_date': today - timedelta(days=45),
                            'expiry_date': today + timedelta(days=420),
                            'quantity': 200,
                        },
                    ],
                },
                {
                    'purchase_order_item_id': po_a_items['Azithromycin 500mg'].id,
                    'batches': [
                        {
                            'batch_number': 'AZI-26A',
                            'manufacture_date': today - timedelta(days=50),
                            'expiry_date': today + timedelta(days=330),
                            'quantity': 150,
                        }
                    ],
                },
                {
                    'purchase_order_item_id': po_a_items['Metformin 500mg SR'].id,
                    'batches': [
                        {
                            'batch_number': 'MET-26A',
                            'manufacture_date': today - timedelta(days=40),
                            'expiry_date': today + timedelta(days=480),
                            'quantity': 250,
                        }
                    ],
                },
            ],
        )

        po_b = services.create_purchase_order(
            user=inv_user,
            validated_order_data={
                'manufacturer': manufacturers['BioVax Sterile Labs'],
                'order_date': today - timedelta(days=25),
                'payment_due_date': today + timedelta(days=5),
                'status': 'pending',
                'payment_status': 'pending',
                'remarks': f'{DEMO_TAG} Hospital injectable sterile lot',
            },
            validated_items=[
                {'product': products['Pantoprazole 40mg IV'], 'quantity': 120, 'unit_price': Decimal('48.00')},
                {'product': products['Ceftriaxone 1g Injection'], 'quantity': 80, 'unit_price': Decimal('75.00')},
            ],
        )
        po_b_items = {i.product.name: i for i in po_b.items.select_related('product')}
        services.receive_purchase_order(
            user=inv_user,
            po=po_b,
            validated_items_data=[
                {
                    'purchase_order_item_id': po_b_items['Pantoprazole 40mg IV'].id,
                    'batches': [
                        {
                            'batch_number': 'PAN-26A',
                            'manufacture_date': today - timedelta(days=30),
                            'expiry_date': today + timedelta(days=300),
                            'quantity': 120,
                        }
                    ],
                },
                {
                    'purchase_order_item_id': po_b_items['Ceftriaxone 1g Injection'].id,
                    'batches': [
                        {
                            'batch_number': 'CEF-26A',
                            'manufacture_date': today - timedelta(days=330),
                            'expiry_date': today + timedelta(days=24),  # Expiring soon (<30d)
                            'quantity': 80,
                        }
                    ],
                },
            ],
        )

        po_c = services.create_purchase_order(
            user=inv_user,
            validated_order_data={
                'manufacturer': manufacturers['Zenith Nutraceuticals'],
                'order_date': today - timedelta(days=15),
                'payment_due_date': today + timedelta(days=15),
                'status': 'pending',
                'payment_status': 'pending',
                'remarks': f'{DEMO_TAG} Supplements and syrup batch',
            },
            validated_items=[
                {'product': products['Vitamin D3 60000 IU'], 'quantity': 100, 'unit_price': Decimal('95.00')},
                {'product': products['Cusyp'], 'quantity': 60, 'unit_price': Decimal('55.00')},
            ],
        )
        po_c_items = {i.product.name: i for i in po_c.items.select_related('product')}
        services.receive_purchase_order(
            user=inv_user,
            po=po_c,
            validated_items_data=[
                {
                    'purchase_order_item_id': po_c_items['Vitamin D3 60000 IU'].id,
                    'batches': [
                        {
                            'batch_number': 'VIT-26A',
                            'manufacture_date': today - timedelta(days=20),
                            'expiry_date': today + timedelta(days=540),
                            'quantity': 100,
                        }
                    ],
                },
                {
                    'purchase_order_item_id': po_c_items['Cusyp'].id,
                    'batches': [
                        {
                            'batch_number': 'CUS-26A',
                            'manufacture_date': today - timedelta(days=20),
                            'expiry_date': today + timedelta(days=360),
                            'quantity': 60,
                        }
                    ],
                },
            ],
        )

        # Pending PO ready to test the "Receive" workflow directly in the UI
        services.create_purchase_order(
            user=inv_user,
            validated_order_data={
                'manufacturer': manufacturers['Acme Pharma Labs'],
                'order_date': today - timedelta(days=2),
                'payment_due_date': today + timedelta(days=28),
                'status': 'pending',
                'payment_status': 'pending',
                'remarks': f'{DEMO_TAG} Awaiting manufacturer shipment — click Receive to test intake',
            },
            validated_items=[
                {'product': products['Ondansetron 4mg Syrup'], 'quantity': 100, 'unit_price': Decimal('42.00')},
                {'product': products['Amoxycillin 250mg'], 'quantity': 120, 'unit_price': Decimal('85.00')},
            ],
        )

        # Seed one historical expired batch (with matching IN transaction) to surface in Expired Stock reports
        expired_batch = Batch.objects.create(
            product=products['Amoxycillin 250mg'],
            batch_number='AMX-24EXP',
            manufacture_date=today - timedelta(days=600),
            expiry_date=today - timedelta(days=15),
            quantity=15,
            status='expired',
        )
        InventoryTransaction.objects.create(
            batch=expired_batch,
            transaction_type='IN',
            quantity=15,
            reference_type='OpeningStock',
            reference_id=expired_batch.id,
            user=inv_user,
            remarks=f'{DEMO_TAG} Historical batch now expired (quarantine/write-off candidate)',
        )

        # Fetch created batches by batch_number
        batches = {b.batch_number: b for b in Batch.objects.filter(
            batch_number__in=['PCM-26A', 'PCM-26B', 'AZI-26A', 'MET-26A', 'PAN-26A', 'CEF-26A', 'VIT-26A', 'CUS-26A']
        )}

        # 6. Sales Orders (through services so batch deduction, OUT ledger, and audit logs are verified)
        so_1 = services.create_sale_order(
            user=sales_user,
            validated_order_data={
                'customer': customers['Apollo Care Multispecialty Hospital'],
                'order_date': today - timedelta(days=12),
                'payment_due_date': today - timedelta(days=2),
                'status': 'dispatched',
                'payment_status': 'paid',
                'remarks': f'{DEMO_TAG} Hospital ICU & pharmacy monthly supply',
            },
            validated_items=[
                {'product': products['Paracetamol 500mg'], 'batch': batches['PCM-26A'], 'quantity': 94, 'unit_price': Decimal('32.00')},
                {'product': products['Pantoprazole 40mg IV'], 'batch': batches['PAN-26A'], 'quantity': 70, 'unit_price': Decimal('85.00')},
                {'product': products['Ceftriaxone 1g Injection'], 'batch': batches['CEF-26A'], 'quantity': 72, 'unit_price': Decimal('125.00')},
            ],
        )

        so_2 = services.create_sale_order(
            user=sales_user,
            validated_order_data={
                'customer': customers['MedLink Regional Distributors'],
                'order_date': today - timedelta(days=6),
                'payment_due_date': today + timedelta(days=24),
                'status': 'dispatched',
                'payment_status': 'pending',
                'remarks': f'{DEMO_TAG} Regional distributor wholesale order',
            },
            validated_items=[
                {'product': products['Azithromycin 500mg'], 'batch': batches['AZI-26A'], 'quantity': 90, 'unit_price': Decimal('98.00')},
                {'product': products['Metformin 500mg SR'], 'batch': batches['MET-26A'], 'quantity': 150, 'unit_price': Decimal('42.00')},
            ],
        )

        so_3 = services.create_sale_order(
            user=sales_user,
            validated_order_data={
                'customer': customers['Sunrise Heart & Neuro Clinic'],
                'order_date': today - timedelta(days=3),
                'payment_due_date': today + timedelta(days=12),
                'status': 'pending',
                'payment_status': 'pending',
                'remarks': f'{DEMO_TAG} Clinic OPD restock',
            },
            validated_items=[
                {'product': products['Vitamin D3 60000 IU'], 'batch': batches['VIT-26A'], 'quantity': 40, 'unit_price': Decimal('155.00')},
                {'product': products['Cusyp'], 'batch': batches['CUS-26A'], 'quantity': 53, 'unit_price': Decimal('90.00')},
            ],
        )

        so_4 = services.create_sale_order(
            user=sales_user,
            validated_order_data={
                'customer': customers['Ramesh Verma (Direct Patient)'],
                'order_date': today - timedelta(days=1),
                'payment_due_date': today - timedelta(days=1),
                'status': 'paid',
                'payment_status': 'paid',
                'remarks': f'{DEMO_TAG} Direct-to-patient chronic care refill',
            },
            validated_items=[
                {'product': products['Metformin 500mg SR'], 'batch': batches['MET-26A'], 'quantity': 5, 'unit_price': Decimal('48.00')},
            ],
        )

        # Create and cancel SO-5 via service layer to exercise stock restoration & reversal ledger
        so_5 = services.create_sale_order(
            user=sales_user,
            validated_order_data={
                'customer': customers['GreenCross Polyclinic & Diagnostics'],
                'order_date': today - timedelta(days=4),
                'payment_due_date': today + timedelta(days=10),
                'status': 'pending',
                'payment_status': 'pending',
                'remarks': f'{DEMO_TAG} Duplicate order cancelled by clinic',
            },
            validated_items=[
                {'product': products['Vitamin D3 60000 IU'], 'batch': batches['VIT-26A'], 'quantity': 10, 'unit_price': Decimal('155.00')},
            ],
        )
        services.update_sale_order(
            user=sales_user,
            sale_order=so_5,
            validated_order_data={'status': 'cancelled', 'payment_status': 'cancelled'},
        )

        # 7. Controlled Stock Adjustment (breakage write-off)
        services.adjust_batch_stock(
            user=inv_user,
            batch=batches['PAN-26A'],
            delta=-2,
            remarks=f'{DEMO_TAG} 2 vials broken during cold-storage handling',
        )

        # 8. Payments (Payables & Receivables)
        po_ct = ContentType.objects.get_for_model(PurchaseOrder)
        so_ct = ContentType.objects.get_for_model(SaleOrder)

        payment_specs = [
            ('payable', po_a.total_amount, today - timedelta(days=12), 'paid', po_ct, po_a.id, f'{DEMO_TAG} Settled PO-{po_a.id}'),
            ('payable', po_b.total_amount, today + timedelta(days=5), 'pending', po_ct, po_b.id, f'{DEMO_TAG} Due for PO-{po_b.id}'),
            ('payable', po_c.total_amount, today + timedelta(days=15), 'pending', po_ct, po_c.id, f'{DEMO_TAG} Due for PO-{po_c.id}'),
            ('receivable', so_1.total_amount, today - timedelta(days=3), 'paid', so_ct, so_1.id, f'{DEMO_TAG} Received from Apollo Care'),
            ('receivable', so_2.total_amount, today + timedelta(days=24), 'pending', so_ct, so_2.id, f'{DEMO_TAG} Receivable from MedLink Distributors'),
            ('receivable', so_3.total_amount, today + timedelta(days=12), 'pending', so_ct, so_3.id, f'{DEMO_TAG} Receivable from Sunrise Clinic'),
            ('receivable', so_4.total_amount, today - timedelta(days=1), 'paid', so_ct, so_4.id, f'{DEMO_TAG} UPI payment from direct patient'),
        ]
        for ptype, amount, pdate, pstatus, ct, obj_id, remarks in payment_specs:
            Payment.objects.create(
                payment_type=ptype,
                amount=amount,
                payment_date=pdate,
                status=pstatus,
                content_type=ct,
                object_id=obj_id,
                remarks=remarks,
            )

        self.stdout.write(self.style.SUCCESS('Seeded realistic pharma demo data successfully.'))
