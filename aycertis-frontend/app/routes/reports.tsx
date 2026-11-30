import { useCallback, useEffect, useState } from "react";
import MainLayout from "../components/MainLayout";
import { useAuth } from "../context/AuthContext";
import { apiFetch, getAccessToken, unwrapList, type AuditLogEntry, type Batch } from "../lib/api";

type ReportTab = "low_stock" | "expiry" | "stock_summary" | "aging" | "audit";

export default function Reports() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [activeTab, setActiveTab] = useState<ReportTab>("low_stock");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Low Stock
  const [customThreshold, setCustomThreshold] = useState("");
  const [lowStockRows, setLowStockRows] = useState<any[]>([]);

  // Expiry
  const [expiryDays, setExpiryDays] = useState("60");
  const [expiredBatches, setExpiredBatches] = useState<Batch[]>([]);
  const [expiringSoonBatches, setExpiringSoonBatches] = useState<Batch[]>([]);

  // Stock Summary
  const [stockSummary, setStockSummary] = useState<any[]>([]);

  // Receivables Aging
  const [agingData, setAgingData] = useState<any>(null);

  // Audit Trail (Admin only)
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const loadReport = useCallback(async () => {
    if (!getAccessToken()) return;
    setLoading(true);
    setError("");
    try {
      if (activeTab === "low_stock") {
        const url = customThreshold.trim()
          ? `/api/inventory/reports/low-stock/?threshold=${encodeURIComponent(customThreshold.trim())}`
          : "/api/inventory/reports/low-stock/";
        const data = await apiFetch<any[]>(url);
        setLowStockRows(Array.isArray(data) ? data : []);
      } else if (activeTab === "expiry") {
        const data = await apiFetch<{ expired: Batch[]; expiring_soon: Batch[] }>(
          `/api/inventory/reports/expired-stock/?days=${encodeURIComponent(expiryDays)}`
        );
        setExpiredBatches(data.expired || []);
        setExpiringSoonBatches(data.expiring_soon || []);
      } else if (activeTab === "stock_summary") {
        const data = await apiFetch<any[]>("/api/inventory/reports/stock-summary/");
        setStockSummary(Array.isArray(data) ? data : []);
      } else if (activeTab === "aging") {
        const data = await apiFetch<any>("/api/billing/reports/receivables-aging/");
        setAgingData(data);
      } else if (activeTab === "audit" && isAdmin) {
        const data = await apiFetch<AuditLogEntry[] | { results: AuditLogEntry[] }>(
          "/api/inventory/audit-logs/?limit=100"
        );
        setAuditLogs(unwrapList(data));
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load report");
    } finally {
      setLoading(false);
    }
  }, [activeTab, customThreshold, expiryDays, isAdmin]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const tabs: Array<{ key: ReportTab; label: string; adminOnly?: boolean }> = [
    { key: "low_stock", label: "Low Stock & Reorder" },
    { key: "expiry", label: "Expired & Near-Expiry" },
    { key: "stock_summary", label: "Stock Summary (FEFO)" },
    { key: "aging", label: "Receivables Aging" },
    { key: "audit", label: "Audit Trail", adminOnly: true },
  ];

  return (
    <MainLayout active="reports">
      <div className="max-w-7xl mx-auto">
        <div className="mb-8">
          <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 to-blue-700 bg-clip-text text-transparent">
            Reports & Compliance Analytics
          </h1>
          <p className="text-slate-600 mt-2">
            Monitor reorder alerts, pharma shelf-life risks, FEFO stock, hospital receivables aging, and audit trails.
          </p>
        </div>

        {/* Report Tabs */}
        <div className="flex flex-wrap gap-2 mb-6">
          {tabs
            .filter((t) => !t.adminOnly || isAdmin)
            .map((t) => (
              <button
                key={t.key}
                onClick={() => setActiveTab(t.key)}
                className={`px-5 py-2.5 rounded-xl font-semibold text-sm transition-all ${
                  activeTab === t.key
                    ? "bg-gradient-to-r from-blue-600 to-green-600 text-white shadow"
                    : "bg-white/70 text-slate-600 hover:bg-blue-50"
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>

        {error && <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700">{error}</div>}

        {/* Low Stock Tab */}
        {activeTab === "low_stock" && (
          <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 p-6">
            <div className="flex flex-wrap justify-between items-center gap-4 mb-4">
              <div>
                <h2 className="text-xl font-bold text-slate-800">Low Stock & Reorder Alerts</h2>
                <p className="text-xs text-slate-500">
                  Defaults to each product's configured reorder level; enter a threshold to override.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  placeholder="Default: per-SKU reorder"
                  value={customThreshold}
                  onChange={(e) => setCustomThreshold(e.target.value)}
                  className="px-3 py-2 border rounded-xl text-sm bg-white w-52"
                />
                {customThreshold && (
                  <button onClick={() => setCustomThreshold("")} className="text-xs text-blue-600 underline">
                    Reset
                  </button>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Product</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Category</th>
                    <th className="px-4 py-3 text-right font-semibold text-slate-600">Usable Stock</th>
                    <th className="px-4 py-3 text-right font-semibold text-slate-600">Reorder Level</th>
                    <th className="px-4 py-3 text-left font-semibold text-slate-600">Urgency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={5} className="p-6 text-center text-slate-500">Loading...</td></tr>
                  ) : lowStockRows.length === 0 ? (
                    <tr><td colSpan={5} className="p-6 text-center text-emerald-700">All active products are above reorder levels.</td></tr>
                  ) : (
                    lowStockRows.map((row) => (
                      <tr key={row.product__id}>
                        <td className="px-4 py-3 font-semibold text-slate-800">{row.product__name}</td>
                        <td className="px-4 py-3 text-slate-600">{row.category || "--"}</td>
                        <td className="px-4 py-3 text-right font-bold text-red-600">
                          {row.total_quantity} {row.unit || ""}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-700">{row.reorder_level ?? "--"}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                              row.total_quantity === 0 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
                            }`}
                          >
                            {row.total_quantity === 0 ? "OUT OF STOCK" : "Reorder Soon"}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Expiry Tab */}
        {activeTab === "expiry" && (
          <div className="space-y-6">
            <div className="bg-white/70 rounded-2xl shadow p-5 flex items-center justify-between">
              <div className="font-semibold text-slate-800">Near-Expiry Lookahead Window</div>
              <div className="flex gap-2">
                {["30", "60", "90", "180"].map((d) => (
                  <button
                    key={d}
                    onClick={() => setExpiryDays(d)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      expiryDays === d ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {d} Days
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white/70 rounded-2xl shadow-lg border border-red-100 p-6">
              <h2 className="text-lg font-bold text-red-700 mb-3">Expired Batches ({expiredBatches.length})</h2>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="bg-red-50">
                      <th className="px-4 py-2 text-left">Product</th>
                      <th className="px-4 py-2 text-left">Batch #</th>
                      <th className="px-4 py-2 text-left">Expiry Date</th>
                      <th className="px-4 py-2 text-right">Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {expiredBatches.length === 0 ? (
                      <tr><td colSpan={4} className="p-4 text-center text-slate-500">No expired batches on hand</td></tr>
                    ) : (
                      expiredBatches.map((b) => (
                        <tr key={b.id}>
                          <td className="px-4 py-2 font-semibold">{b.product?.name}</td>
                          <td className="px-4 py-2 font-mono">{b.batch_number}</td>
                          <td className="px-4 py-2 text-red-600 font-semibold">{b.expiry_date}</td>
                          <td className="px-4 py-2 text-right font-bold">{b.quantity}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white/70 rounded-2xl shadow-lg border border-amber-100 p-6">
              <h2 className="text-lg font-bold text-amber-700 mb-3">
                Expiring Within {expiryDays} Days ({expiringSoonBatches.length})
              </h2>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="bg-amber-50">
                      <th className="px-4 py-2 text-left">Product</th>
                      <th className="px-4 py-2 text-left">Batch #</th>
                      <th className="px-4 py-2 text-left">Expiry Date</th>
                      <th className="px-4 py-2 text-right">Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {expiringSoonBatches.length === 0 ? (
                      <tr><td colSpan={4} className="p-4 text-center text-slate-500">No batches expiring within {expiryDays} days</td></tr>
                    ) : (
                      expiringSoonBatches.map((b) => (
                        <tr key={b.id}>
                          <td className="px-4 py-2 font-semibold">{b.product?.name}</td>
                          <td className="px-4 py-2 font-mono">{b.batch_number}</td>
                          <td className="px-4 py-2 text-amber-700 font-semibold">{b.expiry_date}</td>
                          <td className="px-4 py-2 text-right font-bold">{b.quantity}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Stock Summary Tab */}
        {activeTab === "stock_summary" && (
          <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 p-6">
            <h2 className="text-xl font-bold text-slate-800 mb-4">Active Stock Summary (FEFO Order)</h2>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="px-4 py-3 text-left">Product</th>
                    <th className="px-4 py-3 text-left">Batch #</th>
                    <th className="px-4 py-3 text-left">Expiry Date</th>
                    <th className="px-4 py-3 text-right">Available Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {loading ? (
                    <tr><td colSpan={4} className="p-6 text-center text-slate-500">Loading...</td></tr>
                  ) : stockSummary.length === 0 ? (
                    <tr><td colSpan={4} className="p-6 text-center text-slate-500">No active stock</td></tr>
                  ) : (
                    stockSummary.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-3 font-semibold text-slate-800">{row.product__name}</td>
                        <td className="px-4 py-3 font-mono">{row.batch_number}</td>
                        <td className="px-4 py-3">{row.expiry_date}</td>
                        <td className="px-4 py-3 text-right font-bold text-blue-700">{row.total_quantity}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Receivables Aging Tab */}
        {activeTab === "aging" && (
          <div className="space-y-6">
            {agingData && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                  {[
                    { label: "Current (Not Due)", val: agingData.buckets?.current, color: "text-emerald-700" },
                    { label: "1 - 30 Days Overdue", val: agingData.buckets?.days_1_30, color: "text-blue-700" },
                    { label: "31 - 60 Days Overdue", val: agingData.buckets?.days_31_60, color: "text-amber-700" },
                    { label: "61 - 90 Days Overdue", val: agingData.buckets?.days_61_90, color: "text-orange-700" },
                    { label: "90+ Days Overdue", val: agingData.buckets?.days_90_plus, color: "text-red-700" },
                  ].map((b) => (
                    <div key={b.label} className="bg-white/80 rounded-2xl shadow p-4 border border-slate-100">
                      <div className="text-xs text-slate-500 font-medium">{b.label}</div>
                      <div className={`text-xl font-bold mt-1 ${b.color}`}>₹{Number(b.val || 0).toLocaleString("en-IN")}</div>
                    </div>
                  ))}
                </div>
                <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 p-6">
                  <h2 className="text-lg font-bold text-slate-800 mb-4">
                    Unpaid Invoices (Total Receivable: ₹{Number(agingData.total_receivable || 0).toLocaleString("en-IN")})
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead>
                        <tr className="bg-slate-50">
                          <th className="px-4 py-2 text-left">Invoice #</th>
                          <th className="px-4 py-2 text-left">Customer</th>
                          <th className="px-4 py-2 text-left">Due Date</th>
                          <th className="px-4 py-2 text-right">Overdue Days</th>
                          <th className="px-4 py-2 text-right">Balance Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {(agingData.invoices || []).length === 0 ? (
                          <tr><td colSpan={5} className="p-6 text-center text-emerald-700">No unpaid invoices!</td></tr>
                        ) : (
                          agingData.invoices.map((inv: any) => (
                            <tr key={inv.invoice_id}>
                              <td className="px-4 py-2 font-mono font-semibold text-blue-700">{inv.invoice_number}</td>
                              <td className="px-4 py-2 font-medium">{inv.customer_name}</td>
                              <td className="px-4 py-2">{inv.due_date}</td>
                              <td className={`px-4 py-2 text-right font-semibold ${inv.overdue_days > 0 ? "text-red-600" : "text-emerald-600"}`}>
                                {inv.overdue_days}d
                              </td>
                              <td className="px-4 py-2 text-right font-bold text-amber-700">₹{inv.balance_due}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Audit Trail Tab (Admin Only) */}
        {activeTab === "audit" && isAdmin && (
          <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 p-6">
            <h2 className="text-xl font-bold text-slate-800 mb-4">Compliance Audit Trail (Latest 100)</h2>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="px-3 py-2 text-left">Timestamp</th>
                    <th className="px-3 py-2 text-left">User</th>
                    <th className="px-3 py-2 text-left">Action</th>
                    <th className="px-3 py-2 text-left">Record</th>
                    <th className="px-3 py-2 text-left">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-3 py-2 text-slate-600">{new Date(log.timestamp).toLocaleString()}</td>
                      <td className="px-3 py-2 font-medium">{log.username || "system"}</td>
                      <td className="px-3 py-2">
                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-semibold uppercase">
                          {log.action}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono">{log.model_name}#{log.object_id}</td>
                      <td className="px-3 py-2 text-slate-600">{log.remarks || "--"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
