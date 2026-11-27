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
  description?: string;
  category: string;
  hsn_code: string;
  unit: string;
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
  gstin?: string;
}

export interface Customer {
  id: number;
  name: string;
  customer_type: string;
  contact_person?: string;
  phone?: string;
  email?: string;
  address?: string;
  gstin?: string;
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
  remarks?: string;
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

/**
 * Centralized API fetch wrapper:
 * - Attaches JWT Authorization header automatically
 * - Transparently refreshes expired access tokens once on 401
 * - Parses JSON error payloads into typed ApiError
 */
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
    body === undefined
      ? undefined
      : body instanceof FormData
        ? body
        : JSON.stringify(body);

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
      // Best-effort token blacklisting; always clear client session
    }
  }
  clearTokens();
}
