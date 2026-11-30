import { useCallback, useEffect, useState } from "react";
import MainLayout from "../components/MainLayout";
import { Modal, StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import {
  apiFetch,
  getAccessToken,
  unwrapList,
  type CompanyProfile,
  type GspStatus,
  type IfscLookupResult,
  type Invoice,
  type PaymentReceipt,
  type PincodeLookupResult,
  type SaleOrder,
} from "../lib/api";

const TRANSPORT_MODES = [
  { value: "1", label: "Road" },
  { value: "2", label: "Rail" },
  { value: "3", label: "Air" },
  { value: "4", label: "Ship" },
];

const PAYMENT_MODES = [
  { value: "bank_transfer", label: "Bank Transfer (NEFT/RTGS/IMPS)" },
  { value: "upi", label: "UPI" },
  { value: "cheque", label: "Cheque" },
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
];

export default function Billing() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const canCreateInvoice = user?.role === "admin" || user?.role === "sales";
  const canRecordReceipt = user?.role === "admin" || user?.role === "sales" || user?.role === "inventory_manager";

  const [activeTab, setActiveTab] = useState<"invoices" | "receipts">("invoices");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [company, setCompany] = useState<CompanyProfile | null>(null);
  const [govStatus, setGovStatus] = useState<GspStatus | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [receipts, setReceipts] = useState<PaymentReceipt[]>([]);
  const [unbilledOrders, setUnbilledOrders] = useState<SaleOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Generate invoice modal
  const [genOpen, setGenOpen] = useState(false);
  const [genForm, setGenForm] = useState({ sale_order_id: "", discount_amount: "0", notes: "" });
  const [genError, setGenError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Record payment receipt modal
  const [payInvoice, setPayInvoice] = useState<Invoice | null>(null);
  const [payForm, setPayForm] = useState({
    amount: "",
    payment_date: new Date().toISOString().slice(0, 10),
    payment_mode: "bank_transfer",
    reference_number: "",
    remarks: "",
  });
  const [payError, setPayError] = useState("");

  // Printable document modals
  const [viewInvoice, setViewInvoice] = useState<Invoice | null>(null);
  const [viewReceipt, setViewReceipt] = useState<PaymentReceipt | null>(null);

  // Cancel invoice modal
  const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState("");

  // Company profile modal (Admin)
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [companyForm, setCompanyForm] = useState<Partial<CompanyProfile>>({});
  const [companyError, setCompanyError] = useState("");
  const [companyLookupNotice, setCompanyLookupNotice] = useState("");

  // e-Way Bill modal
  const [ewbInvoice, setEwbInvoice] = useState<Invoice | null>(null);
  const [ewbForm, setEwbForm] = useState({
    transport_mode: "1",
    transporter_name: "",
    transporter_id: "",
    vehicle_number: "",
    distance_km: "0",
    manual_ewb_number: "",
    manual_valid_upto: "",
  });
  const [ewbError, setEwbError] = useState("");
  const [ewbSuccess, setEwbSuccess] = useState("");
  const [ewbBusy, setEwbBusy] = useState(false);

  const fetchAll = useCallback(async () => {
    if (!getAccessToken()) return;
    setLoading(true);
    setError("");
    try {
      const [compRes, invRes, rcpRes, soRes, govRes] = await Promise.all([
        apiFetch<CompanyProfile>("/api/billing/company-profile/"),
        apiFetch<Invoice[] | { results: Invoice[] }>("/api/billing/invoices/"),
        apiFetch<PaymentReceipt[] | { results: PaymentReceipt[] }>("/api/billing/receipts/"),
        apiFetch<SaleOrder[] | { results: SaleOrder[] }>("/api/inventory/sale-orders/"),
        apiFetch<GspStatus>("/api/billing/gov/status/").catch(() => null),
      ]);
      setCompany(compRes);
      setGovStatus(govRes);
      setInvoices(unwrapList(invRes));
      setReceipts(unwrapList(rcpRes));
      setUnbilledOrders(unwrapList(soRes).filter((so) => so.status !== "cancelled" && !so.invoice_id));
    } catch (err: any) {
      setError(err?.message || "Could not load billing data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  async function handleGenerateInvoice(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setGenError("");
    try {
      const created = await apiFetch<Invoice>("/api/billing/invoices/", {
        method: "POST",
        body: {
          sale_order_id: Number(genForm.sale_order_id),
          discount_amount: Number(genForm.discount_amount || 0),
          notes: genForm.notes,
        },
      });
      setGenOpen(false);
      setGenForm({ sale_order_id: "", discount_amount: "0", notes: "" });
      await fetchAll();
      setViewInvoice(created);
    } catch (err: any) {
      setGenError(err?.message || "Failed to generate invoice");
    } finally {
      setSubmitting(false);
    }
  }

  function openPayModal(inv: Invoice) {
    setPayInvoice(inv);
    setPayForm({
      amount: inv.balance_due,
      payment_date: new Date().toISOString().slice(0, 10),
      payment_mode: "bank_transfer",
      reference_number: "",
      remarks: "",
    });
    setPayError("");
  }

  async function handleRecordReceipt(e: React.FormEvent) {
    e.preventDefault();
    if (!payInvoice) return;
    setSubmitting(true);
    setPayError("");
    try {
      const receipt = await apiFetch<PaymentReceipt>("/api/billing/receipts/", {
        method: "POST",
        body: {
          invoice_id: payInvoice.id,
          amount: Number(payForm.amount),
          payment_date: payForm.payment_date,
          payment_mode: payForm.payment_mode,
          reference_number: payForm.reference_number,
          remarks: payForm.remarks,
        },
      });
      setPayInvoice(null);
      await fetchAll();
      setViewReceipt(receipt);
    } catch (err: any) {
      setPayError(err?.message || "Failed to record payment receipt");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelInvoice() {
    if (!cancelTarget) return;
    setSubmitting(true);
    setCancelError("");
    try {
      await apiFetch(`/api/billing/invoices/${cancelTarget.id}/cancel/`, {
        method: "POST",
        body: { reason: cancelReason },
      });
      setCancelTarget(null);
      setCancelReason("");
      fetchAll();
    } catch (err: any) {
      setCancelError(err?.message || "Could not cancel invoice");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveCompany(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setCompanyError("");
    try {
      const updated = await apiFetch<CompanyProfile>("/api/billing/company-profile/", {
        method: "PUT",
        body: companyForm,
      });
      setCompany(updated);
      setCompanyModalOpen(false);
    } catch (err: any) {
      setCompanyError(err?.message || "Failed to save company profile");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompanyPinLookup() {
    const pin = (companyForm.pincode || "").trim();
    if (!pin) return;
    setCompanyError("");
    setCompanyLookupNotice("");
    try {
      const data = await apiFetch<PincodeLookupResult>(`/api/billing/lookup/pincode/${encodeURIComponent(pin)}/`);
      setCompanyForm((prev) => ({
        ...prev,
        pincode: data.pincode,
        city: data.city || prev.city,
        state_code: data.state_code || prev.state_code,
      }));
      setCompanyLookupNotice(`India Post: ${data.city}, ${data.state_name} (State ${data.state_code || "--"})`);
    } catch (err: any) {
      setCompanyError(err?.message || "PIN lookup failed");
    }
  }

  async function handleCompanyIfscLookup() {
    const ifsc = (companyForm.bank_ifsc || "").trim().toUpperCase();
    if (!ifsc) return;
    setCompanyError("");
    setCompanyLookupNotice("");
    try {
      const data = await apiFetch<IfscLookupResult>(`/api/billing/lookup/ifsc/${encodeURIComponent(ifsc)}/`);
      setCompanyForm((prev) => ({
        ...prev,
        bank_ifsc: data.ifsc,
        bank_name: `${data.bank_name}${data.branch ? ` (${data.branch})` : ""}`,
      }));
      setCompanyLookupNotice(`RBI IFSC verified: ${data.bank_name}, ${data.branch}, ${data.city}`);
    } catch (err: any) {
      setCompanyError(err?.message || "IFSC lookup failed");
    }
  }

  function openEwbModal(inv: Invoice) {
    setEwbInvoice(inv);
    setEwbForm({
      transport_mode: inv.transport_mode || "1",
      transporter_name: inv.transporter_name || "",
      transporter_id: inv.transporter_id || "",
      vehicle_number: inv.vehicle_number || "",
      distance_km: String(inv.distance_km ?? 0),
      manual_ewb_number: "",
      manual_valid_upto: "",
    });
    setEwbError("");
    setEwbSuccess("");
  }

  function buildTransportBody() {
    return {
      transport_mode: ewbForm.transport_mode,
      transporter_name: ewbForm.transporter_name,
      transporter_id: ewbForm.transporter_id,
      vehicle_number: ewbForm.vehicle_number,
      distance_km: Number(ewbForm.distance_km || 0),
    };
  }

  async function handleSaveTransport() {
    if (!ewbInvoice) return;
    setEwbBusy(true);
    setEwbError("");
    setEwbSuccess("");
    try {
      const updated = await apiFetch<Invoice>(`/api/billing/invoices/${ewbInvoice.id}/transport/`, {
        method: "PATCH",
        body: buildTransportBody(),
      });
      setEwbInvoice(updated);
      setEwbSuccess("Transport details saved.");
      fetchAll();
    } catch (err: any) {
      setEwbError(err?.message || "Failed to save transport details");
    } finally {
      setEwbBusy(false);
    }
  }

  async function handleDownloadNicJson() {
    if (!ewbInvoice) return;
    setEwbBusy(true);
    setEwbError("");
    setEwbSuccess("");
    try {
      await apiFetch<Invoice>(`/api/billing/invoices/${ewbInvoice.id}/transport/`, {
        method: "PATCH",
        body: buildTransportBody(),
      });
      const nicPayload = await apiFetch<Record<string, unknown>>(
        `/api/billing/invoices/${ewbInvoice.id}/eway-bill-json/`
      );
      const blob = new Blob([JSON.stringify(nicPayload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `EWB_${ewbInvoice.invoice_number.replace(/[^A-Za-z0-9_-]/g, "_")}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setEwbSuccess("Downloaded NIC v1.03 JSON. Upload it on ewaybillgst.gov.in (Generate Bulk), then record the 12-digit EWB # below.");
      fetchAll();
    } catch (err: any) {
      setEwbError(err?.message || "Could not build NIC e-Way Bill JSON");
    } finally {
      setEwbBusy(false);
    }
  }

  async function handleGenerateEwb(mode: "live" | "manual") {
    if (!ewbInvoice) return;
    setEwbBusy(true);
    setEwbError("");
    setEwbSuccess("");
    try {
      const updated = await apiFetch<Invoice>(`/api/billing/invoices/${ewbInvoice.id}/generate-eway-bill/`, {
        method: "POST",
        body: {
          mode,
          ...buildTransportBody(),
          eway_bill_number: mode === "manual" ? ewbForm.manual_ewb_number : "",
          eway_bill_valid_upto: mode === "manual" && ewbForm.manual_valid_upto ? ewbForm.manual_valid_upto : null,
        },
      });
      setEwbInvoice(updated);
      setEwbSuccess(
        mode === "live"
          ? `Live e-Way Bill ${updated.eway_bill_number} generated via GSP.`
          : `Portal e-Way Bill ${updated.eway_bill_number} recorded on invoice.`
      );
      fetchAll();
    } catch (err: any) {
      setEwbError(err?.message || "e-Way Bill generation failed");
    } finally {
      setEwbBusy(false);
    }
  }

  async function handleCancelEwb() {
    if (!ewbInvoice) return;
    setEwbBusy(true);
    setEwbError("");
    setEwbSuccess("");
    try {
      const updated = await apiFetch<Invoice>(`/api/billing/invoices/${ewbInvoice.id}/cancel-eway-bill/`, {
        method: "POST",
        body: { reason: "Cancelled by admin in Billing" },
      });
      setEwbInvoice(updated);
      setEwbSuccess("e-Way Bill marked cancelled. You can now generate or record a new EWB #.");
      fetchAll();
    } catch (err: any) {
      setEwbError(err?.message || "Could not cancel e-Way Bill");
    } finally {
      setEwbBusy(false);
    }
  }

  const filteredInvoices = invoices.filter((inv) => {
    const q = search.trim().toLowerCase();
    const matchesQ =
      !q ||
      inv.invoice_number.toLowerCase().includes(q) ||
      inv.customer_name.toLowerCase().includes(q) ||
      String(inv.sale_order).includes(q);
    const matchesStatus = !statusFilter || inv.status === statusFilter;
    return matchesQ && matchesStatus;
  });

  const filteredReceipts = receipts.filter((r) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      r.receipt_number.toLowerCase().includes(q) ||
      r.invoice_number.toLowerCase().includes(q) ||
      r.customer_name.toLowerCase().includes(q) ||
      (r.reference_number || "").toLowerCase().includes(q)
    );
  });

  const totalBilled = invoices
    .filter((i) => i.status !== "cancelled")
    .reduce((sum, i) => sum + Number.parseFloat(i.total_amount || "0"), 0);
  const totalCollected = invoices
    .filter((i) => i.status !== "cancelled")
    .reduce((sum, i) => sum + Number.parseFloat(i.amount_paid || "0"), 0);
  const totalBalance = invoices
    .filter((i) => i.status !== "cancelled")
    .reduce((sum, i) => sum + Number.parseFloat(i.balance_due || "0"), 0);

  return (
    <MainLayout active="billing">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
          <div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 to-blue-700 bg-clip-text text-transparent">
              Billing, GST Invoices & Receipts
            </h1>
            <p className="text-slate-600 mt-2">
              Generate GST tax invoices (CGST/SGST & IGST), e-Way Bills, payment receipts, and printable PDFs.
            </p>
            {govStatus && (
              <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold border bg-white/80">
                <span
                  className={`h-2 w-2 rounded-full ${
                    govStatus.eway_bill_live_enabled ? "bg-emerald-500" : "bg-blue-500"
                  }`}
                />
                {govStatus.eway_bill_live_enabled ? (
                  <span className="text-emerald-700">
                    Live GSP: {govStatus.gsp_provider.toUpperCase()} ({govStatus.gsp_env})
                  </span>
                ) : (
                  <span className="text-slate-600">
                    NIC e-Way Bill JSON Mode (Free) · Add GSP keys in .env for 1-click live API
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="flex gap-3">
            {isAdmin && (
              <button
                onClick={() => {
                  setCompanyForm(company || {});
                  setCompanyError("");
                  setCompanyLookupNotice("");
                  setCompanyModalOpen(true);
                }}
                className="px-4 py-3 bg-white border border-blue-200 text-slate-700 rounded-xl shadow hover:bg-blue-50 font-medium text-sm"
              >
                Company Profile
              </button>
            )}
            {canCreateInvoice && (
              <button
                onClick={() => {
                  setGenError("");
                  setGenOpen(true);
                }}
                className="px-6 py-3 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-xl shadow-lg hover:from-blue-600 hover:to-green-600 font-semibold"
              >
                + Generate GST Invoice
              </button>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <div className="bg-white/70 rounded-2xl shadow border border-blue-100/50 p-5">
            <div className="text-xs font-semibold uppercase text-slate-500">Total Billed (Active Invoices)</div>
            <div className="text-3xl font-bold text-slate-800 mt-1">
              ₹{totalBilled.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
            </div>
          </div>
          <div className="bg-white/70 rounded-2xl shadow border border-emerald-100/50 p-5">
            <div className="text-xs font-semibold uppercase text-slate-500">Total Collected</div>
            <div className="text-3xl font-bold text-emerald-600 mt-1">
              ₹{totalCollected.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
            </div>
          </div>
          <div className="bg-white/70 rounded-2xl shadow border border-amber-100/50 p-5">
            <div className="text-xs font-semibold uppercase text-slate-500">Outstanding Receivables</div>
            <div className="text-3xl font-bold text-amber-600 mt-1">
              ₹{totalBalance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 mb-6">
          <button
            className={`px-6 py-3 rounded-t-xl font-semibold border-b-2 ${
              activeTab === "invoices"
                ? "bg-gradient-to-r from-blue-100 to-green-100 text-blue-700 border-blue-500 shadow"
                : "bg-white/70 text-slate-600 border-transparent hover:bg-blue-50"
            }`}
            onClick={() => setActiveTab("invoices")}
          >
            GST Tax Invoices ({invoices.length})
          </button>
          <button
            className={`px-6 py-3 rounded-t-xl font-semibold border-b-2 ${
              activeTab === "receipts"
                ? "bg-gradient-to-r from-blue-100 to-green-100 text-blue-700 border-blue-500 shadow"
                : "bg-white/70 text-slate-600 border-transparent hover:bg-blue-50"
            }`}
            onClick={() => setActiveTab("receipts")}
          >
            Payment Receipts ({receipts.length})
          </button>
        </div>

        {/* Search & Filter */}
        <div className="bg-white/70 rounded-2xl shadow border border-blue-100/50 p-5 mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by invoice #, receipt #, customer, or reference #..."
            className="w-full px-4 py-2.5 border border-blue-200/50 rounded-xl bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
          {activeTab === "invoices" && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-4 py-2.5 border border-blue-200/50 rounded-xl bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
            >
              <option value="">All Statuses</option>
              <option value="issued">Issued</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="paid">Paid</option>
              <option value="cancelled">Cancelled</option>
            </select>
          )}
        </div>

        {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700">{error}</div>}

        {/* Data Table */}
        <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
          <div className="overflow-x-auto">
            {activeTab === "invoices" ? (
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-gradient-to-r from-slate-50/80 to-blue-50/80">
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Invoice #</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Customer</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Date / Due</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">GST Split</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Total</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Balance Due</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Status</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">Loading...</td></tr>
                  ) : filteredInvoices.length === 0 ? (
                    <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">No invoices found</td></tr>
                  ) : (
                    filteredInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-blue-50/30">
                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-blue-700">{inv.invoice_number}</div>
                          <div className="text-xs text-slate-500">SO#{inv.sale_order}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{inv.customer_name}</div>
                          <div className="text-xs text-slate-500 capitalize">{inv.customer?.customer_type}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          <div>{inv.invoice_date}</div>
                          <div className="text-slate-500">Due: {inv.due_date || "--"}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {inv.is_interstate ? (
                            <span>IGST: ₹{inv.igst_amount}</span>
                          ) : (
                            <span>CGST ₹{inv.cgst_amount} + SGST ₹{inv.sgst_amount}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">₹{inv.total_amount}</td>
                        <td className="px-4 py-3 font-semibold text-amber-700">₹{inv.balance_due}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col gap-1 items-start">
                            <StatusBadge status={inv.status} />
                            {inv.eway_bill_status === "generated" && inv.eway_bill_number && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                EWB #{inv.eway_bill_number}
                              </span>
                            )}
                            {inv.eway_bill_required && inv.eway_bill_status !== "generated" && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                EWB Req (≥₹50k)
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              onClick={() => setViewInvoice(inv)}
                              className="px-3 py-1 bg-blue-100 text-blue-700 rounded-md hover:bg-blue-200 text-xs font-semibold"
                            >
                              View / Print
                            </button>
                            {canCreateInvoice && inv.status !== "cancelled" && (
                              <button
                                onClick={() => openEwbModal(inv)}
                                className="px-3 py-1 bg-indigo-100 text-indigo-700 rounded-md hover:bg-indigo-200 text-xs font-semibold"
                              >
                                e-Way Bill
                              </button>
                            )}
                            {canRecordReceipt && (inv.status === "issued" || inv.status === "partially_paid") && (
                              <button
                                onClick={() => openPayModal(inv)}
                                className="px-3 py-1 bg-emerald-100 text-emerald-700 rounded-md hover:bg-emerald-200 text-xs font-semibold"
                              >
                                Record Payment
                              </button>
                            )}
                            {isAdmin && inv.status === "issued" && Number.parseFloat(inv.amount_paid) === 0 && (
                              <button
                                onClick={() => {
                                  setCancelTarget(inv);
                                  setCancelReason("");
                                  setCancelError("");
                                }}
                                className="px-3 py-1 bg-red-100 text-red-700 rounded-md hover:bg-red-200 text-xs font-semibold"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-gradient-to-r from-slate-50/80 to-blue-50/80">
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Receipt #</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Invoice #</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Customer</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Payment Date</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Mode & Reference</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Amount</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">Loading...</td></tr>
                  ) : filteredReceipts.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No payment receipts found</td></tr>
                  ) : (
                    filteredReceipts.map((r) => (
                      <tr key={r.id} className="hover:bg-blue-50/30">
                        <td className="px-4 py-3 font-mono font-semibold text-emerald-700">{r.receipt_number}</td>
                        <td className="px-4 py-3 font-mono text-blue-700">{r.invoice_number}</td>
                        <td className="px-4 py-3 font-medium text-slate-800">{r.customer_name}</td>
                        <td className="px-4 py-3 text-slate-700">{r.payment_date}</td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          <div className="uppercase font-medium">{r.payment_mode.replace("_", " ")}</div>
                          <div className="text-slate-500 font-mono">{r.reference_number || "--"}</div>
                        </td>
                        <td className="px-4 py-3 font-bold text-emerald-700">₹{r.amount}</td>
                        <td className="px-4 py-3">
                          <button
                            onClick={() => setViewReceipt(r)}
                            className="px-3 py-1 bg-blue-100 text-blue-700 rounded-md hover:bg-blue-200 text-xs font-semibold"
                          >
                            View / Print
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Generate Invoice Modal */}
      {genOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-8 relative">
            <button onClick={() => setGenOpen(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-2xl font-bold text-slate-800 mb-4">Generate GST Tax Invoice</h2>
            {genError && <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-sm">{genError}</div>}
            {unbilledOrders.length === 0 ? (
              <div className="text-sm text-slate-600 py-4">
                All active sales orders already have invoices. Create a new Sales Order in the Orders tab first.
              </div>
            ) : (
              <form onSubmit={handleGenerateInvoice} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Sales Order *</label>
                  <select
                    required
                    value={genForm.sale_order_id}
                    onChange={(e) => setGenForm({ ...genForm, sale_order_id: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  >
                    <option value="">Select unbilled sales order</option>
                    {unbilledOrders.map((so) => (
                      <option key={so.id} value={so.id}>
                        SO#{so.id} — {so.customer_name || so.customer?.name} (₹{so.total_amount})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Discount Amount (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={genForm.discount_amount}
                    onChange={(e) => setGenForm({ ...genForm, discount_amount: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Invoice Notes</label>
                  <textarea
                    rows={2}
                    value={genForm.notes}
                    onChange={(e) => setGenForm({ ...genForm, notes: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-3 pt-3">
                  <button type="button" onClick={() => setGenOpen(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                  <button type="submit" disabled={submitting} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50">
                    {submitting ? "Generating..." : "Generate Invoice"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Record Payment Receipt Modal */}
      {payInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-md p-8 relative">
            <button onClick={() => setPayInvoice(null)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-2xl font-bold text-slate-800 mb-1">Record Payment Receipt</h2>
            <p className="text-sm text-slate-500 mb-4">
              {payInvoice.invoice_number} · Balance Due: <span className="font-bold text-amber-700">₹{payInvoice.balance_due}</span>
            </p>
            {payError && <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-sm">{payError}</div>}
            <form onSubmit={handleRecordReceipt} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Amount (₹) *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    max={payInvoice.balance_due}
                    step="0.01"
                    value={payForm.amount}
                    onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Payment Date *</label>
                  <input
                    required
                    type="date"
                    value={payForm.payment_date}
                    onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Payment Mode *</label>
                <select
                  value={payForm.payment_mode}
                  onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg"
                >
                  {PAYMENT_MODES.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">UTR / UPI / Cheque Reference #</label>
                <input
                  value={payForm.reference_number}
                  onChange={(e) => setPayForm({ ...payForm, reference_number: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Remarks</label>
                <input
                  value={payForm.remarks}
                  onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-3">
                <button type="button" onClick={() => setPayInvoice(null)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                <button type="submit" disabled={submitting} className="px-5 py-2 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50">
                  {submitting ? "Recording..." : "Save Receipt"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable GST Tax Invoice Modal */}
      {viewInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="printable-document bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-4xl p-8 relative max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-start border-b pb-4 mb-6">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-blue-700">Tax Invoice (GST)</div>
                <h2 className="text-2xl font-bold text-slate-900 mt-1">{company?.company_name || "Aycertis Life Sciences"}</h2>
                <div className="text-xs text-slate-600 mt-1 max-w-md">{company?.address}</div>
                <div className="text-xs text-slate-600 mt-1">
                  GSTIN: <span className="font-mono font-semibold">{company?.gstin || "--"}</span> · State: {company?.state_code || "--"} · DL#: {company?.drug_license_number || "--"}
                </div>
              </div>
              <div className="text-right">
                <div className="text-lg font-mono font-bold text-slate-900">{viewInvoice.invoice_number}</div>
                <div className="text-xs text-slate-600">Invoice Date: {viewInvoice.invoice_date}</div>
                <div className="text-xs text-slate-600">Due Date: {viewInvoice.due_date || "--"}</div>
                <div className="text-xs text-slate-600">Ref: Sales Order #{viewInvoice.sale_order}</div>
                <div className="mt-2 flex gap-2 justify-end print:hidden">
                  <button
                    onClick={() => window.print()}
                    className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-700"
                  >
                    Print / Save PDF
                  </button>
                  <button
                    onClick={() => setViewInvoice(null)}
                    className="px-3 py-1.5 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>

            {/* Buyer & Prescription Info */}
            <div className="grid grid-cols-2 gap-6 mb-6 text-xs bg-slate-50 p-4 rounded-xl">
              <div>
                <div className="font-bold uppercase text-slate-500 mb-1">Billed To</div>
                <div className="text-sm font-bold text-slate-800">{viewInvoice.customer?.name}</div>
                <div className="text-slate-600">{viewInvoice.customer?.address}</div>
                <div className="text-slate-600 mt-1">
                  GSTIN: <span className="font-mono">{viewInvoice.customer?.gstin || "Unregistered (B2C)"}</span> · Place of Supply: State {viewInvoice.place_of_supply_state || "--"}
                </div>
                {viewInvoice.customer?.drug_license_number && (
                  <div className="text-slate-600">Drug License #: {viewInvoice.customer.drug_license_number}</div>
                )}
              </div>
              <div>
                <div className="font-bold uppercase text-slate-500 mb-1">Tax & Regulatory Details</div>
                <div className="text-slate-700">Supply Type: <span className="font-semibold">{viewInvoice.is_interstate ? "Inter-State (IGST)" : "Intra-State (CGST + SGST)"}</span></div>
                <div className="text-slate-700">Status: <span className="font-semibold uppercase">{viewInvoice.status.replace("_", " ")}</span></div>
                {viewInvoice.prescribing_doctor && (
                  <div className="text-slate-700 mt-1">Prescribing Doctor: <span className="font-semibold">{viewInvoice.prescribing_doctor}</span></div>
                )}
                {viewInvoice.prescription_reference && (
                  <div className="text-slate-700">Rx Ref #: <span className="font-mono">{viewInvoice.prescription_reference}</span></div>
                )}
                {viewInvoice.eway_bill_number && (
                  <div className="text-slate-700 mt-1">
                    e-Way Bill #:{" "}
                    <span className="font-mono font-semibold">{viewInvoice.eway_bill_number}</span>
                    {viewInvoice.eway_bill_status === "cancelled" && (
                      <span className="ml-1 text-red-600 font-semibold">(Cancelled)</span>
                    )}
                  </div>
                )}
                {(viewInvoice.transporter_name || viewInvoice.vehicle_number) && (
                  <div className="text-slate-700">
                    Dispatch: {viewInvoice.transporter_name || "Road"}
                    {viewInvoice.vehicle_number ? ` · Veh ${viewInvoice.vehicle_number}` : ""}
                  </div>
                )}
              </div>
            </div>

            {/* Items Table */}
            <table className="min-w-full text-xs border mb-6">
              <thead>
                <tr className="bg-slate-100 border-b">
                  <th className="p-2 text-left">Product</th>
                  <th className="p-2 text-left">HSN</th>
                  <th className="p-2 text-left">Batch / Exp</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Rate</th>
                  <th className="p-2 text-right">Taxable</th>
                  <th className="p-2 text-right">GST %</th>
                  {viewInvoice.is_interstate ? (
                    <th className="p-2 text-right">IGST</th>
                  ) : (
                    <>
                      <th className="p-2 text-right">CGST</th>
                      <th className="p-2 text-right">SGST</th>
                    </>
                  )}
                  <th className="p-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {viewInvoice.items.map((item) => (
                  <tr key={item.id}>
                    <td className="p-2 font-medium text-slate-800">{item.product_name}</td>
                    <td className="p-2 font-mono">{item.hsn_code || "--"}</td>
                    <td className="p-2 font-mono">
                      <div>{item.batch_number}</div>
                      <div className="text-slate-500">Exp: {item.expiry_date}</div>
                    </td>
                    <td className="p-2 text-right">{item.quantity}</td>
                    <td className="p-2 text-right">₹{item.unit_price}</td>
                    <td className="p-2 text-right">₹{item.taxable_amount}</td>
                    <td className="p-2 text-right">{item.gst_rate}%</td>
                    {viewInvoice.is_interstate ? (
                      <td className="p-2 text-right">₹{item.igst_amount}</td>
                    ) : (
                      <>
                        <td className="p-2 text-right">₹{item.cgst_amount}</td>
                        <td className="p-2 text-right">₹{item.sgst_amount}</td>
                      </>
                    )}
                    <td className="p-2 text-right font-semibold">₹{item.line_total}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals & Bank Info */}
            <div className="grid grid-cols-2 gap-6 text-xs">
              <div className="bg-slate-50 p-4 rounded-xl">
                <div className="font-bold text-slate-600 mb-1">Bank Details for NEFT / RTGS</div>
                <div>Bank: {company?.bank_name || "--"}</div>
                <div>Account #: <span className="font-mono">{company?.bank_account_number || "--"}</span></div>
                <div>IFSC: <span className="font-mono">{company?.bank_ifsc || "--"}</span></div>
                {company?.invoice_terms && (
                  <div className="mt-3 text-[11px] text-slate-500 border-t pt-2">{company.invoice_terms}</div>
                )}
              </div>
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between"><span>Subtotal:</span><span>₹{viewInvoice.subtotal}</span></div>
                {Number.parseFloat(viewInvoice.discount_amount) > 0 && (
                  <div className="flex justify-between text-green-700"><span>Discount:</span><span>-₹{viewInvoice.discount_amount}</span></div>
                )}
                {viewInvoice.is_interstate ? (
                  <div className="flex justify-between"><span>IGST:</span><span>₹{viewInvoice.igst_amount}</span></div>
                ) : (
                  <>
                    <div className="flex justify-between"><span>CGST:</span><span>₹{viewInvoice.cgst_amount}</span></div>
                    <div className="flex justify-between"><span>SGST:</span><span>₹{viewInvoice.sgst_amount}</span></div>
                  </>
                )}
                <div className="flex justify-between text-base font-bold border-t pt-2 text-slate-900">
                  <span>Grand Total:</span><span>₹{viewInvoice.total_amount}</span>
                </div>
                <div className="flex justify-between text-emerald-700"><span>Amount Paid:</span><span>₹{viewInvoice.amount_paid}</span></div>
                <div className="flex justify-between font-bold text-amber-700"><span>Balance Due:</span><span>₹{viewInvoice.balance_due}</span></div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Printable Payment Receipt Modal */}
      {viewReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="printable-document bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-xl p-8 relative">
            <div className="flex justify-between items-start border-b pb-4 mb-6">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">Official Payment Receipt</div>
                <h2 className="text-xl font-bold text-slate-900 mt-1">{company?.company_name || "Aycertis Life Sciences"}</h2>
                <div className="text-xs text-slate-600">{company?.address}</div>
              </div>
              <div className="text-right">
                <div className="font-mono font-bold text-lg text-emerald-700">{viewReceipt.receipt_number}</div>
                <div className="text-xs text-slate-500">Date: {viewReceipt.payment_date}</div>
                <div className="mt-2 flex gap-2 justify-end print:hidden">
                  <button onClick={() => window.print()} className="px-3 py-1 bg-blue-600 text-white rounded text-xs font-semibold">Print / PDF</button>
                  <button onClick={() => setViewReceipt(null)} className="px-3 py-1 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded text-xs font-semibold">Close</button>
                </div>
              </div>
            </div>
            <div className="space-y-3 text-sm mb-6">
              <div className="flex justify-between p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-600">Received From:</span>
                <span className="font-bold text-slate-900">{viewReceipt.customer_name}</span>
              </div>
              <div className="flex justify-between p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-600">Against Invoice:</span>
                <span className="font-mono font-semibold text-blue-700">{viewReceipt.invoice_number}</span>
              </div>
              <div className="flex justify-between p-3 bg-emerald-50 rounded-lg">
                <span className="text-emerald-800 font-medium">Amount Received:</span>
                <span className="text-xl font-bold text-emerald-700">₹{viewReceipt.amount}</span>
              </div>
              <div className="flex justify-between p-3 bg-slate-50 rounded-lg">
                <span className="text-slate-600">Payment Mode / Ref:</span>
                <span className="font-medium uppercase">{viewReceipt.payment_mode.replace("_", " ")} {viewReceipt.reference_number ? `(${viewReceipt.reference_number})` : ""}</span>
              </div>
              {viewReceipt.remarks && (
                <div className="p-3 bg-slate-50 rounded-lg text-xs text-slate-600">Remarks: {viewReceipt.remarks}</div>
              )}
            </div>
            <div className="text-xs text-slate-500 text-right border-t pt-4">
              Authorized Signatory · {company?.company_name}
            </div>
          </div>
        </div>
      )}

      {/* Cancel Invoice Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl p-8 w-full max-w-md">
            <h2 className="text-xl font-bold text-slate-800 mb-2">Cancel Invoice {cancelTarget.invoice_number}</h2>
            <p className="text-sm text-slate-600 mb-4">Only unpaid invoices with zero receipts can be cancelled.</p>
            {cancelError && <div className="mb-3 text-sm text-red-600">{cancelError}</div>}
            <input
              type="text"
              placeholder="Reason for cancellation"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full px-3 py-2 border rounded-lg mb-4"
            />
            <div className="flex gap-3">
              <button onClick={() => setCancelTarget(null)} className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Close</button>
              <button onClick={handleCancelInvoice} disabled={submitting} className="flex-1 py-2 rounded-xl bg-red-600 text-white hover:bg-red-700 font-semibold">
                {submitting ? "Cancelling..." : "Confirm Cancel"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Company Profile Modal */}
      {companyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-lg p-8 relative max-h-[90vh] overflow-y-auto">
            <button onClick={() => setCompanyModalOpen(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
            <h2 className="text-2xl font-bold text-slate-800 mb-4">Company Billing Profile</h2>
            {companyError && <div className="mb-3 p-2 bg-red-50 text-red-700 text-sm rounded">{companyError}</div>}
            {companyLookupNotice && <div className="mb-3 p-2 bg-emerald-50 text-emerald-800 text-xs rounded border border-emerald-200">{companyLookupNotice}</div>}
            <form onSubmit={handleSaveCompany} className="space-y-3 text-sm">
              <div>
                <label className="block font-medium mb-1">Company Name</label>
                <input value={companyForm.company_name || ""} onChange={(e) => setCompanyForm({ ...companyForm, company_name: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">GSTIN</label>
                  <input value={companyForm.gstin || ""} onChange={(e) => setCompanyForm({ ...companyForm, gstin: e.target.value.toUpperCase() })} className="w-full px-3 py-2 border rounded-lg font-mono uppercase" />
                </div>
                <div>
                  <label className="block font-medium mb-1">State Code (2-digit)</label>
                  <input maxLength={2} value={companyForm.state_code || ""} onChange={(e) => setCompanyForm({ ...companyForm, state_code: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">PIN Code (required for e-Way Bill)</label>
                  <div className="flex gap-1.5">
                    <input maxLength={6} placeholder="400093" value={companyForm.pincode || ""} onChange={(e) => setCompanyForm({ ...companyForm, pincode: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" />
                    <button type="button" onClick={handleCompanyPinLookup} className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold whitespace-nowrap">PIN</button>
                  </div>
                </div>
                <div>
                  <label className="block font-medium mb-1">City</label>
                  <input value={companyForm.city || ""} onChange={(e) => setCompanyForm({ ...companyForm, city: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Drug License # (20B/21B)</label>
                <input value={companyForm.drug_license_number || ""} onChange={(e) => setCompanyForm({ ...companyForm, drug_license_number: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div>
                <label className="block font-medium mb-1">Registered Address</label>
                <textarea rows={2} value={companyForm.address || ""} onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium mb-1">IFSC (RBI Lookup)</label>
                  <div className="flex gap-1">
                    <input maxLength={11} value={companyForm.bank_ifsc || ""} onChange={(e) => setCompanyForm({ ...companyForm, bank_ifsc: e.target.value.toUpperCase() })} className="w-full px-2 py-2 border rounded-lg font-mono uppercase text-xs" />
                    <button type="button" onClick={handleCompanyIfscLookup} className="px-2 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold">Go</button>
                  </div>
                </div>
                <div>
                  <label className="block font-medium mb-1">Bank Name</label>
                  <input value={companyForm.bank_name || ""} onChange={(e) => setCompanyForm({ ...companyForm, bank_name: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Account #</label>
                  <input value={companyForm.bank_account_number || ""} onChange={(e) => setCompanyForm({ ...companyForm, bank_account_number: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-4">
                <button type="button" onClick={() => setCompanyModalOpen(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                <button type="submit" disabled={submitting} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold">Save Profile</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NIC e-Way Bill Modal */}
      <Modal
        open={!!ewbInvoice}
        onClose={() => setEwbInvoice(null)}
        title={ewbInvoice ? `e-Way Bill — ${ewbInvoice.invoice_number}` : "e-Way Bill"}
        maxWidth="2xl"
        disabled={ewbBusy}
      >
        {ewbInvoice && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div>
                <div className="font-semibold text-slate-800">{ewbInvoice.customer_name}</div>
                <div className="text-xs text-slate-500">
                  Invoice Total: <span className="font-semibold text-slate-700">₹{ewbInvoice.total_amount}</span> ·{" "}
                  From PIN <span className="font-mono">{company?.pincode || "MISSING"}</span> → To PIN{" "}
                  <span className="font-mono">{ewbInvoice.customer?.pincode || "MISSING"}</span>
                </div>
              </div>
              <StatusBadge
                status={ewbInvoice.eway_bill_status === "generated" ? "active" : ewbInvoice.eway_bill_status === "cancelled" ? "cancelled" : "pending"}
                label={
                  ewbInvoice.eway_bill_status === "generated"
                    ? `EWB #${ewbInvoice.eway_bill_number}`
                    : ewbInvoice.eway_bill_status === "cancelled"
                      ? "EWB Cancelled"
                      : "Not Generated"
                }
              />
            </div>

            {ewbError && <div className="p-3 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs">{ewbError}</div>}
            {ewbSuccess && <div className="p-3 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs">{ewbSuccess}</div>}

            {/* Active EWB summary */}
            {ewbInvoice.eway_bill_status === "generated" && ewbInvoice.eway_bill_number && (
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase text-emerald-700">Active NIC e-Way Bill</div>
                  <div className="text-lg font-mono font-bold text-emerald-900">{ewbInvoice.eway_bill_number}</div>
                  <div className="text-xs text-emerald-800">
                    Generated: {ewbInvoice.eway_bill_date ? new Date(ewbInvoice.eway_bill_date).toLocaleString("en-IN") : "--"}
                    {ewbInvoice.eway_bill_valid_upto
                      ? ` · Valid Upto: ${new Date(ewbInvoice.eway_bill_valid_upto).toLocaleString("en-IN")}`
                      : ""}
                  </div>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={ewbBusy}
                    onClick={handleCancelEwb}
                    className="px-3.5 py-2 rounded-lg bg-red-100 text-red-700 hover:bg-red-200 text-xs font-semibold disabled:opacity-50"
                  >
                    Cancel e-Way Bill
                  </button>
                )}
              </div>
            )}

            {/* Transport Details */}
            <div className="space-y-3">
              <div className="font-semibold text-slate-700">1. Dispatch & Transport Details (Part-B)</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Transport Mode</label>
                  <select
                    value={ewbForm.transport_mode}
                    onChange={(e) => setEwbForm({ ...ewbForm, transport_mode: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  >
                    {TRANSPORT_MODES.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Vehicle Number</label>
                  <input
                    placeholder="MH12AB4321"
                    value={ewbForm.vehicle_number}
                    onChange={(e) => setEwbForm({ ...ewbForm, vehicle_number: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border rounded-lg font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Approx Distance (km)</label>
                  <input
                    type="number"
                    min={0}
                    value={ewbForm.distance_km}
                    onChange={(e) => setEwbForm({ ...ewbForm, distance_km: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Transporter Name</label>
                  <input
                    placeholder="e.g. BlueDart ColdChain"
                    value={ewbForm.transporter_name}
                    onChange={(e) => setEwbForm({ ...ewbForm, transporter_name: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Transporter GSTIN / ID</label>
                  <input
                    maxLength={15}
                    placeholder="15-digit Transporter GSTIN"
                    value={ewbForm.transporter_id}
                    onChange={(e) => setEwbForm({ ...ewbForm, transporter_id: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border rounded-lg font-mono uppercase"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={ewbBusy}
                  onClick={handleSaveTransport}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold disabled:opacity-50"
                >
                  Save Transport Only
                </button>
                <button
                  type="button"
                  disabled={ewbBusy}
                  onClick={handleDownloadNicJson}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  Download NIC JSON (Free)
                </button>
                {ewbInvoice.eway_bill_status !== "generated" && (
                  <button
                    type="button"
                    disabled={ewbBusy}
                    onClick={() => handleGenerateEwb("live")}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {ewbBusy ? "Working..." : "Generate Live via GSP"}
                  </button>
                )}
              </div>
              {govStatus && !govStatus.eway_bill_live_enabled && (
                <p className="text-[11px] text-slate-500">
                  Live GSP API is not configured yet (blank in <code>.env</code>). Use{" "}
                  <strong>Download NIC JSON (Free)</strong> to upload on{" "}
                  <a href="https://ewaybillgst.gov.in" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                    ewaybillgst.gov.in ↗
                  </a>{" "}
                  or follow <code>docs/GSP_SETUP_GUIDE.md</code> to activate 1-click generation.
                </p>
              )}
            </div>

            {/* Manual Portal Recording */}
            {ewbInvoice.eway_bill_status !== "generated" && (
              <div className="border-t pt-4 space-y-3">
                <div className="font-semibold text-slate-700">2. Record Official EWB # from NIC Portal</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">12-Digit EWB Number</label>
                    <input
                      placeholder="181009988776"
                      value={ewbForm.manual_ewb_number}
                      onChange={(e) => setEwbForm({ ...ewbForm, manual_ewb_number: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Valid Upto (optional)</label>
                    <input
                      type="datetime-local"
                      value={ewbForm.manual_valid_upto}
                      onChange={(e) => setEwbForm({ ...ewbForm, manual_valid_upto: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={ewbBusy || !ewbForm.manual_ewb_number.trim()}
                    onClick={() => handleGenerateEwb("manual")}
                    className="px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    Record Portal EWB #
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </MainLayout>
  );
}
