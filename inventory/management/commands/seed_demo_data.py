"""
Idempotent management command to seed realistic pharmaceutical demo data through
the domain service layer (inventory + billing) and audit full database integrity.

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

from billing import services as billing_services
from billing.models import CompanyProfile, Invoice
from hr import services as hr_services
from hr.models import AttendanceRecord, Employee, ExpenseClaim, LeaveRequest, Payslip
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

        # 0b. Seller CompanyProfile for GST Tax Invoices & Receipts
        company = CompanyProfile.get_solo()
        company_changed = False
        if not company.gstin:
            company.company_name = 'Aycertis Life Sciences Pvt. Ltd.'
            company.address = 'Unit 402, HealthTech Park, Andheri East, Mumbai, Maharashtra 400093'
            company.city = 'Mumbai'
            company.pincode = '400093'
            company.phone = '+91-22-40123456'
            company.email = 'billing@aycertis.example'
            company.gstin = '27AAACA8821B1Z3'
            company.state_code = '27'
            company.drug_license_number = 'MH-MZ1-20B-554321 / 21B-554322'
            company.bank_name = 'HDFC Bank Ltd.'
            company.bank_account_number = '50200045891234'
            company.bank_ifsc = 'HDFC0000142'
            company_changed = True
        else:
            if not company.city:
                company.city = 'Mumbai'
                company_changed = True
            if not company.pincode:
                company.pincode = '400093'
                company_changed = True
            if company.gstin == '27AAACA8821B1Z5':
                company.gstin = '27AAACA8821B1Z3'
                company_changed = True
        if company_changed:
            company.save()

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
                'city': 'Baddi',
                'state_name': 'Himachal Pradesh',
                'pincode': '173205',
                'gstin': '02AAACA1234B1ZU',
                'state_code': '02',
                'drug_license_number': 'HP-MFG-25-2021/441',
                'gmp_certified': True,
            },
            {
                'name': 'MedCore Formulations Pvt. Ltd.',
                'contact_person': 'Sunita Rao',
                'phone': '+91-9811223344',
                'email': 'dispatch@medcore.example',
                'address': 'Sector 8, SIDCUL Industrial Area, Haridwar, Uttarakhand 249403',
                'city': 'Haridwar',
                'state_name': 'Uttarakhand',
                'pincode': '249403',
                'gstin': '05AABCM4567D1ZP',
                'state_code': '05',
                'drug_license_number': 'UK-MFG-28-2022/119',
                'gmp_certified': True,
            },
            {
                'name': 'BioVax Sterile Labs',
                'contact_person': 'Dr. Kiran Reddy',
                'phone': '+91-9848011223',
                'email': 'qa@biovax.example',
                'address': 'Genome Valley, Phase II, Hyderabad, Telangana 500078',
                'city': 'Hyderabad',
                'state_name': 'Telangana',
                'pincode': '500078',
                'gstin': '36AAACB7890E1ZM',
                'state_code': '36',
                'drug_license_number': 'TS-MFG-28A-2023/808',
                'gmp_certified': True,
            },
            {
                'name': 'Zenith Nutraceuticals',
                'contact_person': 'Manish Patel',
                'phone': '+91-9825099887',
                'email': 'sales@zenithnutra.example',
                'address': 'Changodar GIDC, Sanand, Ahmedabad, Gujarat 382213',
                'city': 'Ahmedabad',
                'state_name': 'Gujarat',
                'pincode': '382213',
                'gstin': '24AAICZ3456F1Z7',
                'state_code': '24',
                'drug_license_number': 'GJ-MFG-25-2020/302',
                'gmp_certified': True,
            },
        ]
        legacy_mfg_gstins = {
            '02AAACA1234B1Z5': '02AAACA1234B1ZU',
            '05AABCM4567D1Z2': '05AABCM4567D1ZP',
            '36AAACB7890E1Z9': '36AAACB7890E1ZM',
            '24AAICZ3456F1Z1': '24AAICZ3456F1Z7',
        }
        manufacturers = {}
        for spec in manufacturer_specs:
            mfg, _ = Manufacturer.objects.get_or_create(name=spec['name'], defaults=spec)
            changed = False
            for field in ('contact_person', 'phone', 'email', 'address', 'city', 'state_name', 'pincode', 'gstin', 'state_code', 'drug_license_number'):
                if not getattr(mfg, field) and spec[field]:
                    setattr(mfg, field, spec[field])
                    changed = True
            if mfg.gstin in legacy_mfg_gstins:
                mfg.gstin = legacy_mfg_gstins[mfg.gstin]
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
                'city': 'Bengaluru',
                'state_name': 'Karnataka',
                'pincode': '560001',
                'gstin': '29AAACA9988H1Z1',
                'state_code': '29',
                'drug_license_number': 'KA-BLR-20B-77412',
                'drug_license_expiry': today + timedelta(days=540),
                'credit_limit': Decimal('500000.00'),
                'credit_days': 30,
            },
            {
                'name': 'Sunrise Heart & Neuro Clinic',
                'customer_type': 'clinic',
                'contact_person': 'Dr. Rajesh Kulkarni',
                'phone': '+91-9822055667',
                'email': 'procurement@sunriseclinic.example',
                'address': 'Baner Road, Pune, Maharashtra 411045',
                'city': 'Pune',
                'state_name': 'Maharashtra',
                'pincode': '411045',
                'gstin': '27AABCS2233K1ZF',
                'state_code': '27',
                'drug_license_number': 'MH-PN-21B-33901',
                'drug_license_expiry': today + timedelta(days=400),
                'credit_limit': Decimal('150000.00'),
                'credit_days': 15,
            },
            {
                'name': 'MedLink Regional Distributors',
                'customer_type': 'distributor',
                'contact_person': 'Suresh Agarwal',
                'phone': '+91-9830066778',
                'email': 'orders@medlinkdist.example',
                'address': 'Dawa Bazar, Indore, Madhya Pradesh 452001',
                'city': 'Indore',
                'state_name': 'Madhya Pradesh',
                'pincode': '452001',
                'gstin': '23AAACM6677L1Z4',
                'state_code': '23',
                'drug_license_number': 'MP-IND-20B-90124',
                'drug_license_expiry': today + timedelta(days=600),
                'credit_limit': Decimal('750000.00'),
                'credit_days': 45,
            },
            {
                'name': 'GreenCross Polyclinic & Diagnostics',
                'customer_type': 'clinic',
                'contact_person': 'Meera Joshi',
                'phone': '+91-9818077889',
                'email': 'store@greencross.example',
                'address': 'Sector 18, Noida, Uttar Pradesh 201301',
                'city': 'Noida',
                'state_name': 'Uttar Pradesh',
                'pincode': '201301',
                'gstin': '09AAACG8899M1ZM',
                'state_code': '09',
                'drug_license_number': 'UP-NOI-21B-51120',
                'drug_license_expiry': today + timedelta(days=300),
                'credit_limit': Decimal('100000.00'),
                'credit_days': 30,
            },
            {
                'name': 'Ramesh Verma (Direct Patient)',
                'customer_type': 'patient',
                'contact_person': 'Ramesh Verma',
                'phone': '+91-9899112233',
                'email': 'ramesh.verma@example.com',
                'address': '42 Green Park Extension, New Delhi 110016',
                'city': 'New Delhi',
                'state_name': 'Delhi',
                'pincode': '110016',
                'gstin': '',
                'state_code': '07',
                'drug_license_number': '',
                'drug_license_expiry': None,
                'credit_limit': Decimal('0.00'),
                'credit_days': 0,
            },
        ]
        legacy_cust_gstins = {
            '29AAACA9988H1Z4': '29AAACA9988H1Z1',
            '27AABCS2233K1Z8': '27AABCS2233K1ZF',
            '23AAACM6677L1Z3': '23AAACM6677L1Z4',
            '09AAACG8899M1Z6': '09AAACG8899M1ZM',
        }
        customers = {}
        for spec in customer_specs:
            cust, _ = Customer.objects.get_or_create(name=spec['name'], defaults=spec)
            changed = False
            for field in ('city', 'state_name', 'pincode', 'state_code', 'drug_license_number', 'drug_license_expiry', 'credit_limit', 'credit_days'):
                cur = getattr(cust, field)
                if (cur in ('', None, 0, Decimal('0.00'))) and spec[field] not in ('', None, 0):
                    setattr(cust, field, spec[field])
                    changed = True
            if cust.gstin in legacy_cust_gstins:
                cust.gstin = legacy_cust_gstins[cust.gstin]
                changed = True
            if spec['name'].endswith('(Direct Patient)') and cust.customer_type != 'patient':
                cust.customer_type = 'patient'
                changed = True
            if changed:
                cust.save()
            customers[spec['name']] = cust

        # 4. Products (with pharma metadata)
        product_specs = [
            ('Paracetamol 500mg', 'Paracetamol IP 500mg', 'Analgesic', 'tablet', '10x15 strips', '30049099', 'strip', Decimal('42.00'), Decimal('12.00'), 'OTC', 'ambient', 20, 'Antipyretic & analgesic tablets'),
            ('Amoxycillin 250mg', 'Amoxycillin Trihydrate IP 250mg', 'Antibiotics', 'capsule', '10x10 caps', '30041020', 'box', Decimal('125.00'), Decimal('12.00'), 'H', 'ambient', 15, 'Broad-spectrum penicillin antibiotic capsules'),
            ('Cusyp', 'Dextromethorphan + Chlorpheniramine', 'Supportive care', 'syrup', '100ml bottle', '30049011', 'bottle', Decimal('115.00'), Decimal('12.00'), 'H', 'ambient', 15, 'Soothing cough & throat syrup'),
            ('Azithromycin 500mg', 'Azithromycin Dihydrate IP 500mg', 'Antibiotics', 'tablet', '3-tab strip', '30042099', 'strip', Decimal('132.00'), Decimal('12.00'), 'H1', 'ambient', 20, 'Macrolide antibiotic tablets'),
            ('Pantoprazole 40mg IV', 'Pantoprazole Sodium IP 40mg', 'Gastroenterology', 'injection', '1 vial + WFI', '30049099', 'vial', Decimal('110.00'), Decimal('12.00'), 'H', 'controlled', 20, 'Lyophilized PPI injection for hospital ICU use'),
            ('Ceftriaxone 1g Injection', 'Ceftriaxone Sodium IP 1000mg', 'Antibiotics', 'injection', '1g vial + WFI', '30042019', 'vial', Decimal('165.00'), Decimal('12.00'), 'H1', 'cold_chain', 15, '3rd-generation cephalosporin IV/IM vial'),
            ('Vitamin D3 60000 IU', 'Cholecalciferol 60000 IU', 'Supplements', 'capsule', '4-softgel strip', '30045090', 'box', Decimal('195.00'), Decimal('18.00'), 'OTC', 'ambient', 15, 'Vitamin D3 softgel capsules'),
            ('Metformin 500mg SR', 'Metformin HCl IP 500mg SR', 'Diabetology', 'tablet', '10-tab strip', '30049099', 'strip', Decimal('58.00'), Decimal('5.00'), 'H', 'ambient', 25, 'Sustained-release oral antidiabetic tablets'),
            ('Ondansetron 4mg Syrup', 'Ondansetron HCl IP 2mg/5ml', 'Supportive care', 'syrup', '30ml bottle', '30049099', 'bottle', Decimal('68.00'), Decimal('12.00'), 'H', 'ambient', 10, 'Pediatric antiemetic oral solution'),
        ]
        products = {}
        for name, generic, category, form, pack, hsn, unit, mrp, gst, sched, storage, reorder, desc in product_specs:
            prod, _ = Product.objects.get_or_create(
                name=name,
                defaults={
                    'generic_name': generic,
                    'category': category,
                    'dosage_form': form,
                    'pack_size': pack,
                    'hsn_code': hsn,
                    'unit': unit,
                    'mrp': mrp,
                    'gst_rate': gst,
                    'drug_schedule': sched,
                    'storage_condition': storage,
                    'reorder_level': reorder,
                    'description': desc,
                    'is_active': True,
                },
            )
            changed = False
            if not prod.generic_name:
                prod.generic_name = generic
                prod.dosage_form = form
                prod.pack_size = pack
                prod.mrp = mrp
                prod.gst_rate = gst
                prod.drug_schedule = sched
                prod.storage_condition = storage
                prod.reorder_level = reorder
                changed = True
            if changed:
                prod.save()
            products[name] = prod

        # 5-7. Transactional orders & stock (only seeded once)
        if not PurchaseOrder.objects.filter(remarks__contains=DEMO_TAG).exists():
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
                                'expiry_date': today + timedelta(days=18),
                                'quantity': 100,
                                'coa_reference': 'COA-MC-2026-011',
                            },
                            {
                                'batch_number': 'PCM-26B',
                                'manufacture_date': today - timedelta(days=45),
                                'expiry_date': today + timedelta(days=420),
                                'quantity': 200,
                                'coa_reference': 'COA-MC-2026-042',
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
                                'coa_reference': 'COA-MC-2026-043',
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
                                'coa_reference': 'COA-MC-2026-044',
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
                                'coa_reference': 'COA-BV-2026-109',
                            }
                        ],
                    },
                    {
                        'purchase_order_item_id': po_b_items['Ceftriaxone 1g Injection'].id,
                        'batches': [
                            {
                                'batch_number': 'CEF-26A',
                                'manufacture_date': today - timedelta(days=330),
                                'expiry_date': today + timedelta(days=24),
                                'quantity': 80,
                                'coa_reference': 'COA-BV-2026-014',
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
                                'coa_reference': 'COA-ZN-2026-088',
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
                                'coa_reference': 'COA-ZN-2026-089',
                            }
                        ],
                    },
                ],
            )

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

            expired_batch = Batch.objects.create(
                product=products['Amoxycillin 250mg'],
                batch_number='AMX-24EXP',
                manufacture_date=today - timedelta(days=600),
                expiry_date=today - timedelta(days=15),
                quantity=15,
                status='expired',
                qc_status='approved',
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

            batches = {b.batch_number: b for b in Batch.objects.filter(
                batch_number__in=['PCM-26A', 'PCM-26B', 'AZI-26A', 'MET-26A', 'PAN-26A', 'CEF-26A', 'VIT-26A', 'CUS-26A']
            )}

            services.create_sale_order(
                user=sales_user,
                validated_order_data={
                    'customer': customers['Apollo Care Multispecialty Hospital'],
                    'order_date': today - timedelta(days=45),
                    'payment_due_date': today - timedelta(days=15),
                    'status': 'dispatched',
                    'payment_status': 'pending',
                    'remarks': f'{DEMO_TAG} Hospital ICU & pharmacy monthly supply',
                },
                validated_items=[
                    {'product': products['Paracetamol 500mg'], 'batch': batches['PCM-26A'], 'quantity': 94, 'unit_price': Decimal('32.00')},
                    {'product': products['Pantoprazole 40mg IV'], 'batch': batches['PAN-26A'], 'quantity': 70, 'unit_price': Decimal('85.00')},
                    {'product': products['Ceftriaxone 1g Injection'], 'batch': batches['CEF-26A'], 'quantity': 72, 'unit_price': Decimal('125.00')},
                ],
            )

            services.create_sale_order(
                user=sales_user,
                validated_order_data={
                    'customer': customers['MedLink Regional Distributors'],
                    'order_date': today - timedelta(days=38),
                    'payment_due_date': today - timedelta(days=12),
                    'status': 'dispatched',
                    'payment_status': 'pending',
                    'remarks': f'{DEMO_TAG} Regional distributor wholesale order',
                },
                validated_items=[
                    {'product': products['Azithromycin 500mg'], 'batch': batches['AZI-26A'], 'quantity': 90, 'unit_price': Decimal('98.00')},
                    {'product': products['Metformin 500mg SR'], 'batch': batches['MET-26A'], 'quantity': 150, 'unit_price': Decimal('42.00')},
                ],
            )

            services.create_sale_order(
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

            services.create_sale_order(
                user=sales_user,
                validated_order_data={
                    'customer': customers['Ramesh Verma (Direct Patient)'],
                    'order_date': today - timedelta(days=1),
                    'payment_due_date': today - timedelta(days=1),
                    'status': 'paid',
                    'payment_status': 'pending',
                    'prescribing_doctor': 'Dr. S. K. Banerjee (Reg: DMC-44821)',
                    'prescription_reference': 'RX-2026-88412',
                    'remarks': f'{DEMO_TAG} Direct-to-patient chronic care refill',
                },
                validated_items=[
                    {'product': products['Metformin 500mg SR'], 'batch': batches['MET-26A'], 'quantity': 5, 'unit_price': Decimal('48.00')},
                ],
            )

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

            services.adjust_batch_stock(
                user=inv_user,
                batch=batches['PAN-26A'],
                delta=-2,
                remarks=f'{DEMO_TAG} 2 vials broken during cold-storage handling',
            )

            po_ct = ContentType.objects.get_for_model(PurchaseOrder)
            for ptype, amount, pdate, pstatus, obj_id, remarks in [
                ('payable', po_a.total_amount, today - timedelta(days=12), 'paid', po_a.id, f'{DEMO_TAG} Settled PO-{po_a.id}'),
                ('payable', po_b.total_amount, today + timedelta(days=5), 'pending', po_b.id, f'{DEMO_TAG} Due for PO-{po_b.id}'),
                ('payable', po_c.total_amount, today + timedelta(days=15), 'pending', po_c.id, f'{DEMO_TAG} Due for PO-{po_c.id}'),
            ]:
                Payment.objects.create(
                    payment_type=ptype,
                    amount=amount,
                    payment_date=pdate,
                    status=pstatus,
                    content_type=po_ct,
                    object_id=obj_id,
                    remarks=remarks,
                )

        # 8. Phase 2 Billing: Generate GST Invoices & Official Payment Receipts (idempotent)
        if not Invoice.objects.exists():
            # Clean up any legacy demo receivable Payment rows so invoice balances aren't double-counted
            Payment.objects.filter(payment_type='receivable', remarks__contains=DEMO_TAG).delete()

            demo_sos = list(
                SaleOrder.objects.filter(remarks__contains=DEMO_TAG)
                .exclude(status='cancelled')
                .select_related('customer')
                .order_by('id')
            )
            for so in demo_sos:
                # Attach sample prescription details to direct patient order if missing
                if so.customer.customer_type == 'patient' and not so.prescribing_doctor:
                    so.prescribing_doctor = 'Dr. S. K. Banerjee (Reg: DMC-44821)'
                    so.prescription_reference = 'RX-2026-88412'
                    so.save(update_fields=['prescribing_doctor', 'prescription_reference'])

                # Keep Sunrise Clinic order un-invoiced? Actually invoice 3 of 4 so user can ALSO test "Generate Invoice" on SO-3!
                if so.customer.name == 'Sunrise Heart & Neuro Clinic':
                    continue

                inv = billing_services.generate_invoice_for_sale_order(
                    user=sales_user,
                    sale_order_id=so.id,
                    invoice_date=so.order_date,
                    due_date=so.payment_due_date,
                    notes=f'{DEMO_TAG} GST Tax Invoice',
                )
                if so.customer.name == 'Apollo Care Multispecialty Hospital':
                    billing_services.record_payment_receipt(
                        user=sales_user,
                        invoice_id=inv.id,
                        amount=inv.total_amount,
                        payment_date=today - timedelta(days=3),
                        payment_mode='bank_transfer',
                        reference_number='HDFCN2026112400182',
                        remarks=f'{DEMO_TAG} Full NEFT settlement from Apollo Care',
                    )
                elif so.customer.name == 'MedLink Regional Distributors':
                    # Partial payment (50%) -> exercises partially_paid status & receivables aging!
                    partial = (inv.total_amount / Decimal('2')).quantize(Decimal('0.01'))
                    billing_services.record_payment_receipt(
                        user=sales_user,
                        invoice_id=inv.id,
                        amount=partial,
                        payment_date=today - timedelta(days=2),
                        payment_mode='cheque',
                        reference_number='CHQ-774821',
                        remarks=f'{DEMO_TAG} Part payment received against wholesale bill',
                    )
                elif so.customer.name == 'Ramesh Verma (Direct Patient)':
                    billing_services.record_payment_receipt(
                        user=sales_user,
                        invoice_id=inv.id,
                        amount=inv.total_amount,
                        payment_date=today - timedelta(days=1),
                        payment_mode='upi',
                        reference_number='UPI/433199821044',
                        remarks=f'{DEMO_TAG} Direct patient UPI payment',
                    )

        # 9. Phase 3 HR: Employees, Attendance, Leaves, TA/DA Expenses & Previous Month Payroll (idempotent)
        if not Employee.objects.exists():
            hr_user = demo_users['hr']
            admin_user = demo_users['admin']
            primary_su = User.objects.filter(is_superuser=True).order_by('id').first()

            emp_specs = [
                {
                    'employee_code': 'EMP-001',
                    'user': primary_su or admin_user,
                    'first_name': (primary_su.first_name if primary_su and primary_su.first_name else 'Kundan'),
                    'last_name': (primary_su.last_name if primary_su and primary_su.last_name else 'Director'),
                    'email': (primary_su.email if primary_su and primary_su.email else 'director@aycertis.local'),
                    'phone': '+91-9811100001',
                    'department': 'Management',
                    'designation': 'Managing Director',
                    'territory': 'Pan-India HQ',
                    'employment_type': 'full_time',
                    'date_of_joining': today - timedelta(days=900),
                    'basic_salary': Decimal('60000.00'),
                    'hra': Decimal('24000.00'),
                    'da_allowance': Decimal('8000.00'),
                    'conveyance_allowance': Decimal('5000.00'),
                    'special_allowance': Decimal('13000.00'),
                    'pf_applicable': True,
                    'esi_applicable': False,
                    'professional_tax': Decimal('200.00'),
                    'tds_monthly': Decimal('8500.00'),
                    'pan_number': 'AAAPK1234A',
                    'uan_number': '100982341101',
                    'bank_name': 'HDFC Bank',
                    'bank_account_number': '50100123456789',
                    'bank_ifsc': 'HDFC0000142',
                },
                {
                    'employee_code': 'EMP-002',
                    'user': inv_user,
                    'first_name': 'Priya',
                    'last_name': 'Sharma',
                    'email': 'inventory@aycertis.local',
                    'phone': '+91-9811100002',
                    'department': 'Supply Chain',
                    'designation': 'Inventory & QA Manager',
                    'territory': 'Mumbai Central Depot',
                    'employment_type': 'full_time',
                    'date_of_joining': today - timedelta(days=520),
                    'basic_salary': Decimal('30000.00'),
                    'hra': Decimal('12000.00'),
                    'da_allowance': Decimal('4000.00'),
                    'conveyance_allowance': Decimal('3000.00'),
                    'special_allowance': Decimal('6000.00'),
                    'pf_applicable': True,
                    'esi_applicable': False,
                    'professional_tax': Decimal('200.00'),
                    'tds_monthly': Decimal('2000.00'),
                    'pan_number': 'BCHPS4421D',
                    'uan_number': '100982341102',
                    'bank_name': 'ICICI Bank',
                    'bank_account_number': '001201554433',
                    'bank_ifsc': 'ICIC0000012',
                },
                {
                    'employee_code': 'EMP-003',
                    'user': sales_user,
                    'first_name': 'Rohan',
                    'last_name': 'Kapoor',
                    'email': 'sales@aycertis.local',
                    'phone': '+91-9811100003',
                    'department': 'Hospital Sales',
                    'designation': 'Senior Medical Representative',
                    'territory': 'Pune & Bengaluru Hospitals',
                    'employment_type': 'field_rep',
                    'date_of_joining': today - timedelta(days=340),
                    'basic_salary': Decimal('20000.00'),
                    'hra': Decimal('8000.00'),
                    'da_allowance': Decimal('3000.00'),
                    'conveyance_allowance': Decimal('4500.00'),
                    'special_allowance': Decimal('4500.00'),
                    'pf_applicable': True,
                    'esi_applicable': False,
                    'professional_tax': Decimal('200.00'),
                    'tds_monthly': Decimal('500.00'),
                    'pan_number': 'DERTK7788F',
                    'uan_number': '100982341103',
                    'bank_name': 'SBI',
                    'bank_account_number': '30112299887',
                    'bank_ifsc': 'SBIN0001234',
                },
                {
                    'employee_code': 'EMP-004',
                    'user': hr_user,
                    'first_name': 'Neha',
                    'last_name': 'Iyer',
                    'email': 'hr@aycertis.local',
                    'phone': '+91-9811100004',
                    'department': 'Human Resources',
                    'designation': 'HR & Payroll Executive',
                    'territory': 'Mumbai HQ',
                    'employment_type': 'full_time',
                    'date_of_joining': today - timedelta(days=260),
                    'basic_salary': Decimal('11000.00'),
                    'hra': Decimal('4400.00'),
                    'da_allowance': Decimal('1600.00'),
                    'conveyance_allowance': Decimal('1500.00'),
                    'special_allowance': Decimal('1500.00'),
                    'pf_applicable': True,
                    'esi_applicable': True,  # Gross = 20,000 <= 21,000 -> exercises ESI calculation!
                    'professional_tax': Decimal('200.00'),
                    'tds_monthly': Decimal('0.00'),
                    'pan_number': 'FGHIY9900M',
                    'uan_number': '100982341104',
                    'esic_number': '31-00-445566-000-0001',
                    'bank_name': 'Axis Bank',
                    'bank_account_number': '9180100334455',
                    'bank_ifsc': 'UTIB0000099',
                },
            ]
            emps = {}
            for spec in emp_specs:
                e = Employee.objects.create(**spec)
                emps[e.employee_code] = e

            # Recent attendance records
            for delta in range(1, 5):
                d = today - timedelta(days=delta)
                AttendanceRecord.objects.update_or_create(
                    employee=emps['EMP-002'],
                    date=d,
                    defaults={'status': 'present', 'location_note': 'Mumbai Depot'},
                )
                AttendanceRecord.objects.update_or_create(
                    employee=emps['EMP-003'],
                    date=d,
                    defaults={'status': 'field_visit', 'location_note': 'Apollo Care & Sunrise Clinic visits'},
                )

            # 1 approved leave + 1 pending leave (for HR/Admin review in UI)
            approved_lv = hr_services.submit_leave_request(
                user=inv_user,
                employee=emps['EMP-002'],
                leave_type='CL',
                start_date=today - timedelta(days=8),
                end_date=today - timedelta(days=7),
                reason=f'{DEMO_TAG} Family function',
            )
            hr_services.review_leave_request(
                reviewer=hr_user, leave_request=approved_lv, decision='approved', remarks='Approved by HR'
            )

            hr_services.submit_leave_request(
                user=sales_user,
                employee=emps['EMP-003'],
                leave_type='SL',
                start_date=today + timedelta(days=2),
                end_date=today + timedelta(days=3),
                reason=f'{DEMO_TAG} Dental procedure follow-up',
            )

            # Previous month payroll calculation
            prev_month_end = today.replace(day=1) - timedelta(days=1)
            prev_year, prev_month = prev_month_end.year, prev_month_end.month

            # Approved TA/DA claim from previous month -> auto-reimbursed during previous month payroll
            prev_claim = ExpenseClaim.objects.create(
                employee=emps['EMP-003'],
                claim_date=prev_month_end - timedelta(days=5),
                category='travel',
                amount=Decimal('2450.00'),
                description=f'{DEMO_TAG} Pune-Bengaluru hospital visit travel & fuel',
                bill_reference='TA-2026-091',
                status='pending',
            )
            hr_services.review_expense_claim(
                reviewer=hr_user, claim=prev_claim, decision='approved', remarks='Verified bills'
            )

            # Current month claims: 1 approved (will auto-include when user runs this month's payroll!) + 1 pending
            curr_claim = ExpenseClaim.objects.create(
                employee=emps['EMP-003'],
                claim_date=today - timedelta(days=3),
                category='daily_allowance',
                amount=Decimal('1200.00'),
                description=f'{DEMO_TAG} Outstation field DA (3 days @ ₹400)',
                bill_reference='DA-2026-112',
                status='pending',
            )
            hr_services.review_expense_claim(
                reviewer=hr_user, claim=curr_claim, decision='approved', remarks='Approved for upcoming payroll'
            )

            ExpenseClaim.objects.create(
                employee=emps['EMP-003'],
                claim_date=today - timedelta(days=1),
                category='client_meeting',
                amount=Decimal('1850.00'),
                description=f'{DEMO_TAG} CME discussion lunch with hospital procurement doctors',
                bill_reference='INV-REST-449',
                status='pending',
            )

            # Generate & mark Paid previous month's payroll for all 4 employees
            payroll_res = hr_services.run_monthly_payroll(user=hr_user, year=prev_year, month=prev_month)
            for idx, slip in enumerate(payroll_res['created'], start=1):
                hr_services.mark_payslip_paid(
                    user=hr_user,
                    payslip=slip,
                    payment_date=prev_month_end + timedelta(days=1),
                    payment_reference=f'NEFT-SAL-{prev_year}{str(prev_month).zfill(2)}-{idx:03d}',
                )

        self.stdout.write(self.style.SUCCESS('Seeded realistic pharma demo data (inventory + billing + hr) successfully.'))
