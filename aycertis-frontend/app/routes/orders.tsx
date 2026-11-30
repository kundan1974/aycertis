import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import MainLayout from "../components/MainLayout";
import SalesOrderFormModal from "../components/SalesOrderFormModal";
import SalesOrderViewModal from "../components/SalesOrderViewModal";
import { ConfirmDialog, StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { apiFetch, getAccessToken, unwrapList, type SaleOrder } from "../lib/api";
import { PurchaseOrdersTab } from "./purchase-orders";

function SalesOrdersTab() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const canManageSales = user?.role === "admin" || user?.role === "sales";

  // Search/filter states
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");

  // Data states
  const [orders, setOrders] = useState<SaleOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<SaleOrder | null>(null);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editOrder, setEditOrder] = useState<SaleOrder | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const [deleteTarget, setDeleteTarget] = useState<SaleOrder | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [invoicingId, setInvoicingId] = useState<number | null>(null);
  const [invoiceBanner, setInvoiceBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const fetchOrders = useCallback(async () => {
    if (!getAccessToken()) return;
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch<SaleOrder[] | { results: SaleOrder[] }>("/api/inventory/sale-orders/");
      setOrders(unwrapList(data));
    } catch (err: any) {
      setError(err?.message || "Could not load sales orders");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  function openCreateModal() {
    setEditOrder(null);
    setFormError(undefined);
    setFormModalOpen(true);
  }

  function openEditModal(order: SaleOrder) {
    setEditOrder(order);
    setFormError(undefined);
    setFormModalOpen(true);
  }

  async function handleFormSubmit(data: any) {
    setFormLoading(true);
    setFormError(undefined);
    try {
      if (editOrder) {
        await apiFetch(`/api/inventory/sale-orders/${editOrder.id}/`, {
          method: "PUT",
          body: data,
        });
      } else {
        await apiFetch("/api/inventory/sale-orders/", {
          method: "POST",
          body: data,
        });
      }
      setFormModalOpen(false);
      setEditOrder(null);
      fetchOrders();
    } catch (err: any) {
      setFormError(err?.message || "Failed to save sales order");
    } finally {
      setFormLoading(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await apiFetch(`/api/inventory/sale-orders/${deleteTarget.id}/`, { method: "DELETE" });
      setDeleteTarget(null);
      fetchOrders();
    } catch (err: any) {
      setDeleteError(err?.message || "Failed to delete sales order");
    } finally {
      setDeleting(false);
    }
  }

  async function handleQuickGenerateInvoice(order: SaleOrder) {
    setInvoicingId(order.id);
    setInvoiceBanner(null);
    try {
      const inv = await apiFetch<{ invoice_number: string }>("/api/billing/invoices/", {
        method: "POST",
        body: { sale_order_id: order.id },
      });
      setInvoiceBanner({
        type: "ok",
        text: `Generated GST Tax Invoice ${inv.invoice_number} for SO#${order.id}. View or print it in Billing & GST.`,
      });
      fetchOrders();
    } catch (err: any) {
      setInvoiceBanner({
        type: "err",
        text: err?.message || "Failed to generate invoice",
      });
    } finally {
      setInvoicingId(null);
    }
  }

  // Filtered orders
  const filteredOrders = orders.filter((order) => {
    const customerText = order.customer_name || order.customer?.name || "";
    const matchesSearch =
      !search ||
      customerText.toLowerCase().includes(search.toLowerCase()) ||
      order.id.toString().includes(search);
    const matchesStatus = !status || order.status === status;
    const matchesPayment = !paymentStatus || order.payment_status === paymentStatus;
    return matchesSearch && matchesStatus && matchesPayment;
  });

  return (
    <div className="max-w-7xl mx-auto">
      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Sales Order"
        message={
          <>
            Delete <span className="font-semibold text-red-600">SO#{deleteTarget?.id}</span>? Any deducted batch stock will be automatically restored.
          </>
        }
        loading={deleting}
        error={deleteError}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteError("");
        }}
        onConfirm={confirmDelete}
      />

      {/* Header Section */}
      {invoiceBanner && (
        <div
          className={`mb-6 p-4 rounded-xl border text-sm font-medium flex justify-between items-center ${
            invoiceBanner.type === "ok"
              ? "bg-green-50 border-green-200 text-green-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          <span>{invoiceBanner.text}</span>
          <div className="flex items-center gap-3">
            {invoiceBanner.type === "ok" && (
              <Link to="/billing" className="underline font-semibold">
                Open Billing
              </Link>
            )}
            <button onClick={() => setInvoiceBanner(null)} className="text-lg leading-none">
              ×
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-10">
        <div>
          <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 to-blue-700 bg-clip-text text-transparent">
            Sales Orders
          </h1>
          <p className="text-slate-600 mt-2">View, create, and manage sales orders placed by customers</p>
        </div>
        {canManageSales && (
          <button
            className="px-8 py-3 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-xl shadow-lg hover:from-blue-600 hover:to-green-600 hover:shadow-xl transition-all duration-300 font-semibold flex items-center gap-2"
            onClick={openCreateModal}
          >
            <span className="text-lg">+</span>
            Add Sales Order
          </button>
        )}
      </div>

      {/* Filters Section */}
      <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-blue-100/50 p-6 mb-8">
        <h3 className="text-lg font-semibold text-slate-700 mb-4 flex items-center gap-2">
          <div className="w-2 h-2 bg-blue-500 rounded-full"></div>
          Filters
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-600">Search</label>
            <input
              type="text"
              placeholder="Search by customer or order #"
              className="w-full px-4 py-3 border border-blue-200/50 rounded-xl bg-white/80 backdrop-blur-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent transition-all duration-300"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-600">Status</label>
            <div className="relative">
              <select
                className="w-full px-4 py-3 pr-10 border border-blue-200/50 rounded-xl bg-white/80 backdrop-blur-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent transition-all duration-300 appearance-none cursor-pointer"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="dispatched">Dispatched</option>
                <option value="paid">Paid</option>
                <option value="cancelled">Cancelled</option>
              </select>
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
                <svg className="w-5 h-5 text-blue-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </span>
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-600">Payment Status</label>
            <div className="relative">
              <select
                className="w-full px-4 py-3 pr-10 border border-blue-200/50 rounded-xl bg-white/80 backdrop-blur-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent transition-all duration-300 appearance-none cursor-pointer"
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value)}
              >
                <option value="">All Payment Statuses</option>
                <option value="pending">Pending</option>
                <option value="partial">Partial</option>
                <option value="paid">Paid</option>
              </select>
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
                <svg className="w-5 h-5 text-blue-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Sales Orders Table */}
      <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
        <div className="px-6 py-4 bg-gradient-to-r from-blue-50/80 to-green-50/80 border-b border-blue-100/50">
          <h3 className="text-lg font-semibold text-slate-700 flex items-center gap-2">
            <div className="w-2 h-2 bg-green-500 rounded-full"></div>
            Sales Orders ({filteredOrders.length} items)
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full">
            <thead>
              <tr className="bg-gradient-to-r from-slate-50/80 to-blue-50/80">
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider">Order #</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider">Date</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider">Customer</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider">Status</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider">Payment Status</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider">Total Amount</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider">Due Date</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/50">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500"></div>
                      <span className="text-slate-500 text-sm">Loading sales orders...</span>
                    </div>
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-8 h-8 bg-red-100 rounded-full flex items-center justify-center">
                        <span className="text-red-500 text-lg">!</span>
                      </div>
                      <span className="text-red-600 font-medium text-sm">{error}</span>
                    </div>
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-8 h-8 bg-slate-100 rounded-full flex items-center justify-center">
                        <span className="text-slate-400 text-lg">📋</span>
                      </div>
                      <span className="text-slate-500 text-sm">No sales orders found</span>
                      {canManageSales && (
                        <button
                          onClick={openCreateModal}
                          className="mt-2 px-3 py-1 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-md text-xs hover:from-blue-600 hover:to-green-600 transition-all duration-300"
                        >
                          Create your first order
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order, index) => (
                  <tr
                    key={order.id}
                    className={`hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-green-50/30 transition-all duration-200 ${
                      index % 2 === 0 ? "bg-white/50" : "bg-slate-50/30"
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-gradient-to-br from-blue-100 to-green-100 rounded-lg flex items-center justify-center">
                          <span className="text-blue-600 font-semibold text-xs">#{order.id}</span>
                        </div>
                        <div>
                          <div className="font-semibold text-slate-800 text-sm">#{order.id}</div>
                          <div className="text-xs text-slate-500">Order ID</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-slate-700 font-medium text-sm">{order.order_date || "--"}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 bg-gradient-to-br from-green-100 to-blue-100 rounded-lg flex items-center justify-center">
                          <span className="text-green-600 font-semibold text-xs">
                            {(order.customer_name || order.customer?.name || "C").charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <span className="text-slate-700 font-medium text-sm">
                          {order.customer_name || order.customer?.name || "--"}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={order.status} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={order.payment_status} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-slate-700 font-semibold text-sm">₹{order.total_amount || "--"}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-slate-700 text-sm">{order.payment_due_date || "--"}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <button
                          className="px-3 py-1 bg-gradient-to-r from-blue-100 to-blue-200 text-blue-700 rounded-md hover:from-blue-200 hover:to-blue-300 transition-all duration-300 text-xs font-semibold shadow-sm hover:shadow-md"
                          onClick={() => {
                            setSelectedOrder(order);
                            setViewModalOpen(true);
                          }}
                        >
                          View
                        </button>
                        {order.invoice_number ? (
                          <Link
                            to="/billing"
                            className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-md hover:bg-emerald-200 text-xs font-mono font-semibold"
                            title="View GST Invoice in Billing"
                          >
                            {order.invoice_number}
                          </Link>
                        ) : (
                          canManageSales &&
                          order.status !== "cancelled" && (
                            <button
                              className="px-3 py-1 bg-indigo-100 text-indigo-700 rounded-md hover:bg-indigo-200 text-xs font-semibold disabled:opacity-50"
                              onClick={() => handleQuickGenerateInvoice(order)}
                              disabled={invoicingId === order.id}
                            >
                              {invoicingId === order.id ? "Billing..." : "Invoice"}
                            </button>
                          )
                        )}
                        {canManageSales && order.status !== "cancelled" && (
                          <button
                            className="px-3 py-1 bg-gradient-to-r from-green-100 to-green-200 text-green-700 rounded-md hover:from-green-200 hover:to-green-300 transition-all duration-300 text-xs font-semibold shadow-sm hover:shadow-md"
                            onClick={() => openEditModal(order)}
                          >
                            Edit
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            className="px-3 py-1 bg-gradient-to-r from-red-100 to-red-200 text-red-700 rounded-md hover:from-red-200 hover:to-red-300 transition-all duration-300 text-xs font-semibold shadow-sm hover:shadow-md"
                            onClick={() => {
                              setDeleteTarget(order);
                              setDeleteError("");
                            }}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SalesOrderViewModal
        open={viewModalOpen}
        onClose={() => setViewModalOpen(false)}
        order={selectedOrder}
        loading={false}
        error={undefined}
      />
      <SalesOrderFormModal
        open={formModalOpen}
        onClose={() => {
          setFormModalOpen(false);
          setEditOrder(null);
          setFormError(undefined);
        }}
        initialData={editOrder}
        onSubmit={handleFormSubmit}
        loading={formLoading}
        error={formError}
      />
    </div>
  );
}

export default function Orders() {
  const [activeTab, setActiveTab] = useState<"purchase" | "sales">("purchase");

  return (
    <MainLayout active="orders">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
          <div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 to-blue-700 bg-clip-text text-transparent">
              Orders
            </h1>
            <p className="text-slate-600 mt-2">Manage purchase and sales orders in one place.</p>
          </div>
        </div>
        {/* Tabs */}
        <div className="flex gap-2 mb-8">
          <button
            className={`px-6 py-3 rounded-t-xl font-semibold text-base transition-all duration-200 border-b-2 ${
              activeTab === "purchase"
                ? "bg-gradient-to-r from-blue-100 to-green-100 text-blue-700 border-blue-500 shadow"
                : "bg-white/70 text-slate-600 border-transparent hover:bg-blue-50 hover:text-blue-700"
            }`}
            onClick={() => setActiveTab("purchase")}
          >
            Purchase Orders
          </button>
          <button
            className={`px-6 py-3 rounded-t-xl font-semibold text-base transition-all duration-200 border-b-2 ${
              activeTab === "sales"
                ? "bg-gradient-to-r from-blue-100 to-green-100 text-blue-700 border-blue-500 shadow"
                : "bg-white/70 text-slate-600 border-transparent hover:bg-blue-50 hover:text-blue-700"
            }`}
            onClick={() => setActiveTab("sales")}
          >
            Sales Orders
          </button>
        </div>
        {/* Tab Content */}
        <div>{activeTab === "purchase" ? <PurchaseOrdersTab /> : <SalesOrdersTab />}</div>
      </div>
    </MainLayout>
  );
}
