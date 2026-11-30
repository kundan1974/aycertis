"""
Indian Government & GST Suvidha Provider (GSP) integration layer for Aycertis.

Uses Python stdlib (`urllib.request`, `json`) — zero extra third-party SDK dependencies.
Supports:
  1. Offline GSTIN regex + ISO/IEC 7064 Mod 36 checksum validation & State/PAN extraction.
  2. Pluggable live GSTIN Taxpayer Search via MasterGST or Sandbox.co.in (configured via `.env`).
  3. Free public lookups: India Post PIN Code API & Razorpay/RBI IFSC API.
  4. Official NIC e-Way Bill v1.03 JSON generation (works free on Day 1) + live GSP submission/cancel.
"""

from datetime import datetime
from decimal import Decimal
import json
import os
import re
from urllib import error as urlerror
from urllib import parse as urlparse
from urllib import request as urlrequest

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import CompanyProfile, Invoice

GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
GSTIN_REGEX = re.compile(r'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$')
PINCODE_REGEX = re.compile(r'^[1-9][0-9]{5}$')
IFSC_REGEX = re.compile(r'^[A-Z]{4}0[A-Z0-9]{6}$')

INDIAN_GST_STATES: dict[str, str] = {
    '01': 'Jammu and Kashmir',
    '02': 'Himachal Pradesh',
    '03': 'Punjab',
    '04': 'Chandigarh',
    '05': 'Uttarakhand',
    '06': 'Haryana',
    '07': 'Delhi',
    '08': 'Rajasthan',
    '09': 'Uttar Pradesh',
    '10': 'Bihar',
    '11': 'Sikkim',
    '12': 'Arunachal Pradesh',
    '13': 'Nagaland',
    '14': 'Manipur',
    '15': 'Mizoram',
    '16': 'Tripura',
    '17': 'Meghalaya',
    '18': 'Assam',
    '19': 'West Bengal',
    '20': 'Jharkhand',
    '21': 'Odisha',
    '22': 'Chhattisgarh',
    '23': 'Madhya Pradesh',
    '24': 'Gujarat',
    '26': 'Dadra and Nagar Haveli and Daman and Diu',
    '27': 'Maharashtra',
    '29': 'Karnataka',
    '30': 'Goa',
    '31': 'Lakshadweep',
    '32': 'Kerala',
    '33': 'Tamil Nadu',
    '34': 'Puducherry',
    '35': 'Andaman and Nicobar Islands',
    '36': 'Telangana',
    '37': 'Andhra Pradesh',
    '38': 'Ladakh',
    '97': 'Other Territory',
}

STATE_NAME_TO_CODE: dict[str, str] = {name.lower(): code for code, name in INDIAN_GST_STATES.items()}
STATE_NAME_TO_CODE.update({
    'nct of delhi': '07',
    'orissa': '21',
    'pondicherry': '34',
    'uttaranchal': '05',
    'jammu & kashmir': '01',
})

PAN_ENTITY_TYPES: dict[str, str] = {
    'C': 'Company',
    'P': 'Proprietor / Individual',
    'F': 'Partnership Firm / LLP',
    'H': 'HUF',
    'T': 'Trust (Hospital / Charitable)',
    'A': 'Association of Persons',
    'B': 'Body of Individuals',
    'G': 'Government',
    'L': 'Local Authority',
}


def _http_json(
    url: str,
    *,
    method: str = 'GET',
    headers: dict[str, str] | None = None,
    payload: dict | None = None,
    timeout: int = 8,
):
    """Minimal stdlib JSON HTTP helper with clean timeout and error wrapping."""
    data = json.dumps(payload).encode('utf-8') if payload is not None else None
    req_headers = {'Accept': 'application/json', 'User-Agent': 'Aycertis-ERP/1.0'}
    if data is not None:
        req_headers['Content-Type'] = 'application/json'
    if headers:
        req_headers.update(headers)

    req = urlrequest.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urlrequest.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode('utf-8')
            return json.loads(raw) if raw else {}
    except urlerror.HTTPError as exc:
        body = exc.read().decode('utf-8', errors='replace')
        try:
            err_json = json.loads(body)
            msg = err_json.get('message') or err_json.get('error') or err_json.get('detail') or body[:240]
        except ValueError:
            msg = body[:240] or str(exc)
        raise ValidationError({'detail': f'External API error ({exc.code}): {msg}'})
    except (urlerror.URLError, TimeoutError, OSError) as exc:
        raise ValidationError({'detail': f'Could not reach external service: {exc}'})


def get_gsp_status() -> dict:
    """Report which GSP features are active based on `.env` (never leaks secrets)."""
    provider = os.environ.get('GSP_PROVIDER', '').strip().lower()
    env = os.environ.get('GSP_ENV', 'sandbox').strip().lower() or 'sandbox'

    missing_gstin: list[str] = []
    missing_ewb: list[str] = []

    if provider == 'mastergst':
        for key in ('GSP_CLIENT_ID', 'GSP_CLIENT_SECRET', 'GSP_EMAIL'):
            if not os.environ.get(key, '').strip():
                missing_gstin.append(key)
    elif provider == 'sandbox':
        for key in ('GSP_API_KEY', 'GSP_API_SECRET'):
            if not os.environ.get(key, '').strip():
                missing_gstin.append(key)
    else:
        missing_gstin.append('GSP_PROVIDER')

    missing_ewb.extend(missing_gstin)
    for key in ('EWB_USERNAME', 'EWB_PASSWORD'):
        if not os.environ.get(key, '').strip():
            missing_ewb.append(key)

    return {
        'gsp_provider': provider or 'none',
        'gsp_env': env,
        'gstin_live_enabled': provider in ('mastergst', 'sandbox') and len(missing_gstin) == 0,
        'eway_bill_live_enabled': provider in ('mastergst', 'sandbox') and len(missing_ewb) == 0,
        'missing_gstin_vars': missing_gstin,
        'missing_ewb_vars': missing_ewb,
    }


def _gstin_checksum_char(first_14: str) -> str:
    """Compute official GSTN Mod-36 checksum character for the first 14 characters of a GSTIN."""
    total = 0
    for idx, ch in enumerate(first_14):
        code_point = GSTIN_CHARS.index(ch)
        factor = 1 if idx % 2 == 0 else 2
        product = code_point * factor
        total += (product // 36) + (product % 36)
    check_val = (36 - (total % 36)) % 36
    return GSTIN_CHARS[check_val]


def validate_and_parse_gstin(raw_gstin: str) -> dict:
    """Validate GSTIN format + Mod-36 checksum and extract State Code, State Name, PAN, and Entity Type."""
    gstin = (raw_gstin or '').strip().upper()
    if not GSTIN_REGEX.match(gstin):
        raise ValidationError(
            {'gstin': 'Invalid GSTIN format. Expected 15 characters like 27AAACA8821B1Z5.'}
        )

    state_code = gstin[:2]
    if state_code not in INDIAN_GST_STATES:
        raise ValidationError({'gstin': f'Unknown Indian GST state code "{state_code}".'})

    expected_check = _gstin_checksum_char(gstin[:14])
    if gstin[14] != expected_check:
        raise ValidationError(
            {'gstin': f'Invalid GSTIN checksum digit (got "{gstin[14]}", expected "{expected_check}"). Please verify the GSTIN.'}
        )

    pan = gstin[2:12]
    return {
        'gstin': gstin,
        'valid': True,
        'state_code': state_code,
        'state_name': INDIAN_GST_STATES[state_code],
        'pan': pan,
        'entity_type': PAN_ENTITY_TYPES.get(pan[3], 'Taxpayer'),
    }


def _compose_gstn_address(addr_obj: dict) -> tuple[str, str, str]:
    """Flatten GSTN `pradr.addr` object into (formatted_address, city, pincode)."""
    if not isinstance(addr_obj, dict):
        return '', '', ''
    parts = [
        addr_obj.get('bno'),
        addr_obj.get('flno'),
        addr_obj.get('bnm'),
        addr_obj.get('st'),
        addr_obj.get('loc'),
        addr_obj.get('dst'),
        addr_obj.get('stcd'),
        addr_obj.get('pncd'),
    ]
    cleaned = [str(p).strip() for p in parts if p and str(p).strip()]
    city = str(addr_obj.get('dst') or addr_obj.get('loc') or '').strip()
    pincode = str(addr_obj.get('pncd') or '').strip()
    return ', '.join(cleaned), city, pincode


def _lookup_gstin_mastergst(gstin: str, parsed: dict) -> dict:
    env = os.environ.get('GSP_ENV', 'sandbox').strip().lower()
    base = 'https://sandbox-api.mastergst.com' if env == 'sandbox' else 'https://api.mastergst.com'
    query = urlparse.urlencode({'email': os.environ['GSP_EMAIL'].strip(), 'gstin': gstin})
    url = f'{base}/public/search?{query}'
    headers = {
        'client_id': os.environ['GSP_CLIENT_ID'].strip(),
        'client_secret': os.environ['GSP_CLIENT_SECRET'].strip(),
    }
    resp = _http_json(url, headers=headers)
    data = resp.get('data') if isinstance(resp, dict) else {}
    if not isinstance(data, dict) or not data:
        raise ValidationError({'gstin': resp.get('status_desc') or 'GSTIN not found on MasterGST.'})

    addr, city, pincode = _compose_gstn_address((data.get('pradr') or {}).get('addr') or {})
    return {
        **parsed,
        'legal_name': data.get('lgnm', ''),
        'trade_name': data.get('tradeNam') or data.get('lgnm', ''),
        'taxpayer_status': data.get('sts', ''),
        'taxpayer_type': data.get('dty', ''),
        'address': addr,
        'city': city,
        'pincode': pincode,
        'live_lookup_configured': True,
        'source': 'mastergst',
    }


def _sandbox_auth_token(base: str) -> str:
    resp = _http_json(
        f'{base}/authenticate',
        method='POST',
        headers={
            'x-api-key': os.environ['GSP_API_KEY'].strip(),
            'x-api-secret': os.environ['GSP_API_SECRET'].strip(),
            'x-api-version': '1.0',
        },
    )
    token = resp.get('access_token') or (resp.get('data') or {}).get('access_token')
    if not token:
        raise ValidationError({'detail': 'Sandbox.co.in authentication failed. Check GSP_API_KEY / GSP_API_SECRET.'})
    return token


def _lookup_gstin_sandbox(gstin: str, parsed: dict) -> dict:
    env = os.environ.get('GSP_ENV', 'sandbox').strip().lower()
    base = 'https://test-api.sandbox.co.in' if env == 'sandbox' else 'https://api.sandbox.co.in'
    token = _sandbox_auth_token(base)
    resp = _http_json(
        f'{base}/gst/compliance/public/gstin/search',
        method='POST',
        headers={
            'Authorization': token,
            'x-api-key': os.environ['GSP_API_KEY'].strip(),
            'x-api-version': '1.0',
        },
        payload={'gstin': gstin},
    )
    data = (resp.get('data') or {}).get('data') or resp.get('data') or {}
    if not isinstance(data, dict) or not data:
        raise ValidationError({'gstin': resp.get('message') or 'GSTIN not found on Sandbox.co.in.'})

    addr, city, pincode = _compose_gstn_address((data.get('pradr') or {}).get('addr') or {})
    return {
        **parsed,
        'legal_name': data.get('lgnm', ''),
        'trade_name': data.get('tradeNam') or data.get('lgnm', ''),
        'taxpayer_status': data.get('sts', ''),
        'taxpayer_type': data.get('dty', ''),
        'address': addr,
        'city': city,
        'pincode': pincode,
        'live_lookup_configured': True,
        'source': 'sandbox',
    }


def lookup_gstin(raw_gstin: str) -> dict:
    """
    Validate GSTIN locally and, if a GSP is configured in `.env`, fetch live
    Taxpayer Name, Registered Address, PIN Code, and Active/Cancelled status.
    """
    parsed = validate_and_parse_gstin(raw_gstin)
    status_info = get_gsp_status()

    if not status_info['gstin_live_enabled']:
        return {
            **parsed,
            'legal_name': '',
            'trade_name': '',
            'taxpayer_status': '',
            'taxpayer_type': '',
            'address': '',
            'city': '',
            'pincode': '',
            'live_lookup_configured': False,
            'source': 'local_checksum',
            'message': (
                'GSTIN checksum verified and State/PAN extracted locally. '
                'Add GSP credentials in .env (see docs/GSP_SETUP_GUIDE.md) to autofill legal name & address.'
            ),
        }

    provider = status_info['gsp_provider']
    if provider == 'mastergst':
        return _lookup_gstin_mastergst(parsed['gstin'], parsed)
    if provider == 'sandbox':
        return _lookup_gstin_sandbox(parsed['gstin'], parsed)
    return parsed


def lookup_pincode(raw_pincode: str) -> dict:
    """Free official India Post PIN Code lookup -> returns city, district, state_name, and GST state_code."""
    pincode = (raw_pincode or '').strip()
    if not PINCODE_REGEX.match(pincode):
        raise ValidationError({'pincode': 'Invalid Indian PIN code. Expected 6 digits (e.g. 400093).'})

    resp = _http_json(f'https://api.postalpincode.in/pincode/{pincode}')
    if not isinstance(resp, list) or not resp or resp[0].get('Status') != 'Success':
        raise ValidationError({'pincode': f'PIN code {pincode} not found in India Post directory.'})

    offices = resp[0].get('PostOffice') or []
    if not offices:
        raise ValidationError({'pincode': f'No post office details found for PIN code {pincode}.'})

    first = offices[0]
    state_name = (first.get('State') or '').strip()
    district = (first.get('District') or '').strip()
    city = district or (first.get('Block') or first.get('Name') or '').strip()
    state_code = STATE_NAME_TO_CODE.get(state_name.lower(), '')

    return {
        'pincode': pincode,
        'city': city,
        'district': district,
        'state_name': state_name,
        'state_code': state_code,
        'post_office': first.get('Name', ''),
        'source': 'india_post',
    }


def lookup_ifsc(raw_ifsc: str) -> dict:
    """Free RBI / Razorpay IFSC lookup -> returns bank name, branch, city, and state."""
    ifsc = (raw_ifsc or '').strip().upper()
    if not IFSC_REGEX.match(ifsc):
        raise ValidationError({'ifsc': 'Invalid IFSC format. Expected 11 characters like HDFC0000142.'})

    data = _http_json(f'https://ifsc.razorpay.com/{ifsc}')
    if not isinstance(data, dict) or not data.get('BANK'):
        raise ValidationError({'ifsc': f'IFSC {ifsc} not found.'})

    return {
        'ifsc': ifsc,
        'bank_name': data.get('BANK', ''),
        'branch': data.get('BRANCH', ''),
        'city': data.get('CITY', ''),
        'state': data.get('STATE', ''),
        'address': data.get('ADDRESS', ''),
        'source': 'razorpay_rbi',
    }


def _clean_pin_int(raw_pin: str, label: str) -> int:
    pin = (raw_pin or '').strip()
    if not PINCODE_REGEX.match(pin):
        raise ValidationError({label: f'Valid 6-digit PIN code is required for {label} before generating e-Way Bill.'})
    return int(pin)


def build_nic_eway_bill_json(invoice: Invoice) -> dict:
    """
    Build an official NIC e-Way Bill (v1.03) JSON payload from an Aycertis Invoice.
    This JSON can either be downloaded & uploaded directly to `ewaybillgst.gov.in` (free)
    or submitted automatically via a configured GSP API.
    """
    if invoice.status == 'cancelled':
        raise ValidationError({'invoice': 'Cannot generate an e-Way Bill for a cancelled invoice.'})

    company = CompanyProfile.get_solo()
    customer = invoice.customer

    if not company.gstin:
        raise ValidationError({'company': 'Seller GSTIN must be configured in Company Profile first.'})

    from_pin = _clean_pin_int(company.pincode, 'company_pincode')
    to_pin = _clean_pin_int(customer.pincode, 'customer_pincode')

    from_state = int((company.state_code or company.gstin[:2]))
    to_state_str = customer.state_code or (customer.gstin[:2] if customer.gstin else company.state_code)
    to_state = int(to_state_str)
    to_gstin = customer.gstin.strip().upper() if customer.gstin and customer.gstin.strip() else 'URP'

    item_list = []
    for idx, item in enumerate(invoice.items.all(), start=1):
        gst_rate = float(item.gst_rate or 0)
        item_list.append({
            'itemNo': idx,
            'productName': item.product_name[:100],
            'productDesc': f'{item.product_name} (Batch: {item.batch_number}, Exp: {item.expiry_date})'[:100],
            'hsnCode': int(re.sub(r'\D', '', item.hsn_code or '3004')[:8] or '3004'),
            'quantity': float(item.quantity),
            'qtyUnit': 'NOS',
            'taxableAmount': float(item.taxable_amount),
            'cgstRate': 0 if invoice.is_interstate else round(gst_rate / 2, 2),
            'sgstRate': 0 if invoice.is_interstate else round(gst_rate / 2, 2),
            'igstRate': gst_rate if invoice.is_interstate else 0,
            'cessRate': 0,
        })

    if not item_list:
        raise ValidationError({'invoice': 'Invoice has no line items to include in e-Way Bill.'})

    payload = {
        'supplyType': 'O',  # Outward
        'subSupplyType': '1',  # Supply
        'docType': 'INV',
        'docNo': invoice.invoice_number[:16],
        'docDate': invoice.invoice_date.strftime('%d/%m/%Y'),
        'fromGstin': company.gstin.strip().upper(),
        'fromTrdName': company.company_name[:100],
        'fromAddr1': (company.address or '')[:120],
        'fromPlace': (company.city or 'Mumbai')[:50],
        'fromPincode': from_pin,
        'fromStateCode': from_state,
        'actFromStateCode': from_state,
        'toGstin': to_gstin,
        'toTrdName': customer.name[:100],
        'toAddr1': (customer.address or '')[:120],
        'toPlace': (customer.city or 'City')[:50],
        'toPincode': to_pin,
        'toStateCode': to_state,
        'actToStateCode': to_state,
        'transactionType': 1,  # Regular
        'totalValue': float((invoice.subtotal - invoice.discount_amount).quantize(Decimal('0.01'))),
        'cgstValue': float(invoice.cgst_amount),
        'sgstValue': float(invoice.sgst_amount),
        'igstValue': float(invoice.igst_amount),
        'cessValue': 0.0,
        'totInvValue': float(invoice.total_amount),
        'transMode': invoice.transport_mode or '1',
        'transDistance': str(invoice.distance_km or 0),
        'transporterName': (invoice.transporter_name or '')[:100],
        'transporterId': (invoice.transporter_id or '').strip().upper(),
        'vehicleNo': re.sub(r'\s+', '', (invoice.vehicle_number or '').upper()),
        'vehicleType': 'R',
        'itemList': item_list,
    }
    return payload


def _parse_nic_datetime(raw: str | None):
    if not raw:
        return None
    for fmt in ('%d/%m/%Y %I:%M:%S %p', '%d/%m/%Y %H:%M:%S', '%Y-%m-%d %H:%M:%S', '%Y-%m-%dT%H:%M:%S'):
        try:
            return timezone.make_aware(datetime.strptime(raw.strip(), fmt))
        except ValueError:
            continue
    return None


def submit_live_eway_bill(invoice: Invoice) -> dict:
    """
    Submit NIC e-Way Bill JSON directly to the configured GSP (`mastergst` or `sandbox`).
    Raises a clear 400 error if GSP credentials are still blank in `.env`.
    """
    status_info = get_gsp_status()
    if not status_info['eway_bill_live_enabled']:
        missing = ', '.join(status_info['missing_ewb_vars'])
        raise ValidationError({
            'detail': (
                f'Live GSP e-Way Bill is not configured yet (missing in .env: {missing}). '
                'Use "Download NIC JSON" to upload on ewaybillgst.gov.in for free, or complete docs/GSP_SETUP_GUIDE.md.'
            )
        })

    payload = build_nic_eway_bill_json(invoice)
    company = CompanyProfile.get_solo()
    provider = status_info['gsp_provider']
    env = status_info['gsp_env']

    if provider == 'mastergst':
        base = 'https://sandbox-api.mastergst.com' if env == 'sandbox' else 'https://api.mastergst.com'
        query = urlparse.urlencode({'email': os.environ['GSP_EMAIL'].strip()})
        resp = _http_json(
            f'{base}/ewaybillapi/v1.03/ewayapi/genewaybill?{query}',
            method='POST',
            headers={
                'client_id': os.environ['GSP_CLIENT_ID'].strip(),
                'client_secret': os.environ['GSP_CLIENT_SECRET'].strip(),
                'gstin': company.gstin.strip().upper(),
                'username': os.environ['EWB_USERNAME'].strip(),
                'password': os.environ['EWB_PASSWORD'].strip(),
            },
            payload=payload,
        )
        data = resp.get('data') or {}
    elif provider == 'sandbox':
        base = 'https://test-api.sandbox.co.in' if env == 'sandbox' else 'https://api.sandbox.co.in'
        token = _sandbox_auth_token(base)
        resp = _http_json(
            f'{base}/gst/compliance/e-way-bill/tax-payer/bills',
            method='POST',
            headers={
                'Authorization': token,
                'x-api-key': os.environ['GSP_API_KEY'].strip(),
                'x-api-version': '1.0',
                'x-source-gstin': company.gstin.strip().upper(),
                'x-ewb-username': os.environ['EWB_USERNAME'].strip(),
                'x-ewb-password': os.environ['EWB_PASSWORD'].strip(),
            },
            payload=payload,
        )
        data = resp.get('data') or {}
    else:
        raise ValidationError({'detail': f'Unsupported GSP_PROVIDER: {provider}'})

    ewb_no = str(data.get('ewayBillNo') or data.get('ewbNo') or '').strip()
    if not ewb_no:
        raise ValidationError({'detail': f'GSP did not return an e-Way Bill number: {resp}'})

    return {
        'eway_bill_number': ewb_no,
        'eway_bill_date': _parse_nic_datetime(data.get('ewayBillDate') or data.get('ewbDt')) or timezone.now(),
        'eway_bill_valid_upto': _parse_nic_datetime(data.get('validUpto') or data.get('ewbValidTill')),
        'provider': provider,
    }
