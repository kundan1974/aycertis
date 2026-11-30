export interface UserProfile {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  role: "admin" | "inventory_manager" | "hr" | "sales" | string;
  department?: string | null;
}

export interface Product {
  id: number;
  name: string;
  generic_name?: string;
  description?: string;
  category: string;
  dosage_form?: string;
  pack_size?: string;
  hsn_code: string;
  unit: string;
  mrp?: string;
  gst_rate?: string;
  drug_schedule?: "OTC" | "H" | "H1" | "X" | string;
  storage_condition?: "ambient" | "cold_chain" | "controlled" | string;
  reorder_level?: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Manufacturer {
  id: number;
  name: string;
  contact_person?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  state_name?: string;
  pincode?: string;
  gstin?: string;
  state_code?: string;
  drug_license_number?: string;
  gmp_certified?: boolean;
}

export interface Customer {
  id: number;
  name: string;
  customer_type: "hospital" | "clinic" | "distributor" | "retail" | "patient" | "other" | string;
  contact_person?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  state_name?: string;
  pincode?: string;
  gstin?: string;
  state_code?: string;
  drug_license_number?: string;
  drug_license_expiry?: string | null;
  credit_limit?: string;
  credit_days?: number;
}

export interface Batch {
  id: number;
  product: Product;
  batch_number: string;
  manufacture_date: string;
  expiry_date: string;
  quantity: number;
  purchase_order_item?: number | null;
  status: "active" | "expired" | string;
  qc_status?: "approved" | "quarantined" | "recalled" | string;
  coa_reference?: string;
  is_expired?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface PurchaseOrderItem {
  id?: number;
  product?: Product;
  product_id?: number | string;
  quantity: number | string;
  unit_price: number | string;
  batches?: Batch[];
}

export interface PurchaseOrder {
  id: number;
  manufacturer: Manufacturer;
  manufacturer_name?: string;
  order_date: string;
  total_amount: string;
  status: "pending" | "received" | "paid" | "cancelled" | string;
  payment_due_date?: string | null;
  payment_status: string;
  remarks?: string;
  created_at?: string;
  updated_at?: string;
  items: PurchaseOrderItem[];
}

export interface SaleOrderItem {
  id?: number;
  product?: Product;
  product_id?: number | string;
  batch?: Batch;
  batch_id?: number | string;
  quantity: number | string;
  unit_price: number | string;
}

export interface SaleOrder {
  id: number;
  customer: Customer;
  customer_name?: string;
  order_date: string;
  total_amount: string;
  status: "pending" | "dispatched" | "paid" | "cancelled" | string;
  payment_due_date?: string | null;
  payment_status: string;
  prescribing_doctor?: string;
  prescription_reference?: string;
  remarks?: string;
  invoice_id?: number | null;
  invoice_number?: string | null;
  created_at?: string;
  updated_at?: string;
  items: SaleOrderItem[];
}

export interface InventoryTransaction {
  id: number;
  batch?: Batch;
  batch_number?: string;
  product_name?: string;
  transaction_type: "IN" | "OUT" | "ADJUST" | string;
  quantity: number;
  date: string;
  reference_type?: string;
  reference_id?: number | null;
  remarks?: string;
}

export interface CompanyProfile {
  id: number;
  company_name: string;
  address: string;
  city?: string;
  pincode?: string;
  phone: string;
  email: string;
  gstin: string;
  state_code: string;
  drug_license_number: string;
  bank_name: string;
  bank_account_number: string;
  bank_ifsc: string;
  invoice_terms: string;
  updated_at?: string;
}

export interface InvoiceItem {
  id: number;
  product: number;
  product_name: string;
  hsn_code: string;
  batch_number: string;
  expiry_date: string;
  quantity: number;
  unit_price: string;
  gst_rate: string;
  taxable_amount: string;
  cgst_amount: string;
  sgst_amount: string;
  igst_amount: string;
  line_total: string;
}

export interface PaymentReceipt {
  id: number;
  receipt_number: string;
  invoice: number;
  invoice_number: string;
  customer_name: string;
  payment_date: string;
  amount: string;
  payment_mode: "bank_transfer" | "upi" | "cheque" | "cash" | "card" | string;
  reference_number: string;
  remarks: string;
  received_by?: number | null;
  received_by_username?: string;
  created_at: string;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  sale_order: number;
  customer: Customer;
  customer_name: string;
  invoice_date: string;
  due_date?: string | null;
  place_of_supply_state: string;
  is_interstate: boolean;
  subtotal: string;
  discount_amount: string;
  cgst_amount: string;
  sgst_amount: string;
  igst_amount: string;
  total_amount: string;
  amount_paid: string;
  balance_due: string;
  transport_mode?: string;
  transporter_name?: string;
  transporter_id?: string;
  vehicle_number?: string;
  distance_km?: number;
  eway_bill_number?: string;
  eway_bill_date?: string | null;
  eway_bill_valid_upto?: string | null;
  eway_bill_status?: "not_generated" | "generated" | "cancelled" | string;
  eway_bill_required?: boolean;
  irn?: string;
  ack_number?: string;
  status: "issued" | "partially_paid" | "paid" | "cancelled" | string;
  prescribing_doctor?: string;
  prescription_reference?: string;
  notes?: string;
  created_at: string;
  items: InvoiceItem[];
  receipts: PaymentReceipt[];
}

export interface GspStatus {
  gsp_provider: string;
  gsp_env: string;
  gstin_live_enabled: boolean;
  eway_bill_live_enabled: boolean;
  missing_gstin_vars: string[];
  missing_ewb_vars: string[];
}

export interface GstinLookupResult {
  gstin: string;
  valid: boolean;
  state_code: string;
  state_name: string;
  pan: string;
  entity_type: string;
  legal_name: string;
  trade_name: string;
  taxpayer_status: string;
  taxpayer_type: string;
  address: string;
  city: string;
  pincode: string;
  live_lookup_configured: boolean;
  source: string;
  message?: string;
}

export interface PincodeLookupResult {
  pincode: string;
  city: string;
  district: string;
  state_name: string;
  state_code: string;
  post_office: string;
  source: string;
}

export interface IfscLookupResult {
  ifsc: string;
  bank_name: string;
  branch: string;
  city: string;
  state: string;
  address: string;
  source: string;
}

export interface AuditLogEntry {
  id: number;
  user: number | null;
  username?: string;
  action: string;
  model_name: string;
  object_id: number;
  before_state?: Record<string, unknown> | null;
  after_state?: Record<string, unknown> | null;
  timestamp: string;
  remarks?: string;
}

export interface LeaveTypeQuota {
  quota: number | null;
  used: number;
  pending: number;
  remaining: number | null;
}

export interface LeaveBalance {
  year: number;
  CL: LeaveTypeQuota;
  SL: LeaveTypeQuota;
  EL: LeaveTypeQuota;
  LOP: LeaveTypeQuota;
}

export interface Employee {
  id: number;
  employee_code: string;
  user?: number | null;
  username?: string;
  first_name: string;
  last_name: string;
  full_name: string;
  email: string;
  phone: string;
  department: string;
  designation: string;
  territory: string;
  employment_type: "full_time" | "field_rep" | "part_time" | "contract" | string;
  date_of_joining: string;
  date_of_exit?: string | null;
  status: "active" | "on_leave" | "resigned" | "terminated" | string;
  basic_salary: string;
  hra: string;
  da_allowance: string;
  conveyance_allowance: string;
  special_allowance: string;
  monthly_gross: string;
  pf_applicable: boolean;
  esi_applicable: boolean;
  professional_tax: string;
  tds_monthly: string;
  pan_number: string;
  uan_number: string;
  esic_number: string;
  bank_name: string;
  bank_account_number: string;
  bank_ifsc: string;
  annual_cl_quota: number;
  annual_sl_quota: number;
  annual_el_quota: number;
  leave_balance?: LeaveBalance;
}

export interface AttendanceRecord {
  id: number;
  employee: number;
  employee_code: string;
  employee_name: string;
  date: string;
  status: "present" | "field_visit" | "half_day" | "on_leave" | "absent" | "holiday" | string;
  check_in_time?: string | null;
  check_out_time?: string | null;
  location_note: string;
  remarks: string;
}

export interface LeaveRequest {
  id: number;
  employee: number;
  employee_code: string;
  employee_name: string;
  leave_type: "CL" | "SL" | "EL" | "LOP" | string;
  start_date: string;
  end_date: string;
  days_count: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled" | string;
  reviewed_by_username?: string;
  review_remarks?: string;
  created_at: string;
}

export interface ExpenseClaim {
  id: number;
  employee: number;
  employee_code: string;
  employee_name: string;
  claim_date: string;
  category: string;
  amount: string;
  description: string;
  bill_reference: string;
  status: "pending" | "approved" | "rejected" | "reimbursed" | string;
  payslip_number?: string;
  review_remarks?: string;
}

export interface Payslip {
  id: number;
  payslip_number: string;
  employee: number;
  employee_code: string;
  employee_name: string;
  designation: string;
  department: string;
  pan_number: string;
  uan_number: string;
  bank_name: string;
  bank_account_number: string;
  year: number;
  month: number;
  working_days: number;
  present_days: string;
  paid_leave_days: string;
  lop_days: string;
  basic_salary: string;
  hra: string;
  da_allowance: string;
  conveyance_allowance: string;
  special_allowance: string;
  incentive_bonus: string;
  expense_reimbursement: string;
  gross_earnings: string;
  pf_deduction: string;
  esi_deduction: string;
  professional_tax: string;
  tds_deduction: string;
  lop_deduction: string;
  other_deductions: string;
  total_deductions: string;
  net_salary: string;
  status: "draft" | "finalized" | "paid" | string;
  payment_date?: string | null;
  payment_reference?: string;
  remarks?: string;
}

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

// ponytail: JWT tokens live in localStorage for local dev simplicity -> migrate refresh token to HttpOnly SameSite cookie before public SaaS launch
const ACCESS_KEY = "access_token";
const REFRESH_KEY = "refresh_token";

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_KEY);
}

export function setTokens(access: string, refresh?: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(ACCESS_KEY, access);
  if (refresh) {
    localStorage.setItem(REFRESH_KEY, refresh);
  }
}

export function clearTokens(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export function extractErrorMessage(data: unknown, fallback = "Request failed"): string {
  if (!data) return fallback;
  if (typeof data === "string") return data;
  if (typeof data === "object") {
    const record = data as Record<string, unknown>;
    if (typeof record.detail === "string") return record.detail;
    if (typeof record.message === "string") return record.message;
    for (const [key, val] of Object.entries(record)) {
      if (typeof val === "string") return `${key}: ${val}`;
      if (Array.isArray(val) && val.length > 0) {
        const first = val[0];
        if (typeof first === "string") return `${key}: ${first}`;
        if (typeof first === "object" && first !== null) {
          return extractErrorMessage(first, fallback);
        }
      }
    }
  }
  return fallback;
}

export function unwrapList<T>(data: T[] | { results?: T[] } | null | undefined): T[] {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  return Array.isArray(data.results) ? data.results : [];
}

let activeRefreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (activeRefreshPromise) return activeRefreshPromise;

  const refresh = getRefreshToken();
  if (!refresh) return null;

  activeRefreshPromise = (async () => {
    try {
      const res = await fetch("/api/auth/token/refresh/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh }),
      });
      if (!res.ok) {
        clearTokens();
        return null;
      }
      const data = await res.json();
      if (data?.access) {
        setTokens(data.access, data.refresh);
        return data.access as string;
      }
      clearTokens();
      return null;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export interface ApiFetchOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  skipAuth?: boolean;
}

export async function apiFetch<T = unknown>(url: string, options: ApiFetchOptions = {}): Promise<T> {
  const { body, skipAuth = false, headers: customHeaders, ...rest } = options;

  const buildHeaders = (token: string | null): Record<string, string> => {
    const hdrs: Record<string, string> = {};
    if (body !== undefined && !(body instanceof FormData)) {
      hdrs["Content-Type"] = "application/json";
    }
    if (!skipAuth && token) {
      hdrs["Authorization"] = `Bearer ${token}`;
    }
    if (customHeaders) {
      Object.assign(hdrs, customHeaders);
    }
    return hdrs;
  };

  const payload =
    body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body);

  let token = getAccessToken();
  let res = await fetch(url, {
    ...rest,
    headers: buildHeaders(token),
    body: payload,
  });

  if (res.status === 401 && !skipAuth) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      res = await fetch(url, {
        ...rest,
        headers: buildHeaders(refreshed),
        body: payload,
      });
    } else {
      clearTokens();
      if (typeof window !== "undefined" && window.location.pathname !== "/login") {
        window.location.replace("/login");
      }
      throw new ApiError("Session expired. Please sign in again.", 401);
    }
  }

  if (res.status === 204 || res.status === 205) {
    return undefined as T;
  }

  const contentType = res.headers.get("content-type") || "";
  const parsed = contentType.includes("application/json")
    ? await res.json().catch(() => null)
    : await res.text().catch(() => null);

  if (!res.ok) {
    throw new ApiError(extractErrorMessage(parsed, `Request failed (${res.status})`), res.status, parsed);
  }

  return parsed as T;
}

export async function logoutSession(): Promise<void> {
  const refresh = getRefreshToken();
  const access = getAccessToken();
  if (refresh && access) {
    try {
      await fetch("/api/auth/logout/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${access}`,
        },
        body: JSON.stringify({ refresh }),
      });
    } catch {
      // Always clear local tokens even if logout request fails
    }
  }
  clearTokens();
}
