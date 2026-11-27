import type { Route } from "./+types/home";
import { useEffect, useState } from "react";
import { redirect } from "react-router";
import MainLayout from "../components/MainLayout";
import { useAuth } from "../context/AuthContext";
import {
  apiFetch,
  getAccessToken,
  unwrapList,
  type InventoryTransaction,
  type Product,
  type PurchaseOrder,
  type SaleOrder,
} from "../lib/api";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Dashboard | Aycertis" },
    { name: "description", content: "Aycertis Inventory Dashboard" },
  ];
}

interface ExpiredStockReport {
  expired?: unknown[];
  expiring_soon?: unknown[];
  total_count?: number;
}

interface OutstandingPaymentsReport {
  total?: string;
  total_payables?: string;
  total_receivables?: string;
}

export default function Home() {
  const { user } = useAuth();

  // Dashboard data states
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState("");
  const [totalProducts, setTotalProducts] = useState<number | null>(null);
  const [lowStock, setLowStock] = useState<number | null>(null);
  const [expiredStock, setExpiredStock] = useState<number | null>(null);
  const [outstandingPayments, setOutstandingPayments] = useState<string | null>(null);
  const [recentMovements, setRecentMovements] = useState<InventoryTransaction[]>([]);

  // Sales & Purchase Orders
  const [salesOrders, setSalesOrders] = useState<SaleOrder[]>([]);
  const [salesOrdersLoading, setSalesOrdersLoading] = useState(true);
  const [salesOrdersError, setSalesOrdersError] = useState("");
  const [salesOrdersKPIs, setSalesOrdersKPIs] = useState({ total: 0, pending: 0, totalValue: 0 });

  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseOrdersLoading, setPurchaseOrdersLoading] = useState(true);
  const [purchaseOrdersError, setPurchaseOrdersError] = useState("");
  const [purchaseOrdersKPIs, setPurchaseOrdersKPIs] = useState({ total: 0, pending: 0, totalValue: 0 });

  // Accordion states
  const [showInventory, setShowInventory] = useState(true);
  const [showSales, setShowSales] = useState(false);
  const [showPurchase, setShowPurchase] = useState(false);

  useEffect(() => {
    if (!getAccessToken()) return;
    let cancelled = false;

    setDashboardLoading(true);
    setDashboardError("");
    Promise.all([
      apiFetch<Product[] | { results: Product[]; count: number }>("/api/inventory/products/"),
      apiFetch<unknown[]>("/api/inventory/reports/low-stock/"),
      apiFetch<ExpiredStockReport>("/api/inventory/reports/expired-stock/"),
      apiFetch<OutstandingPaymentsReport>("/api/inventory/reports/outstanding-payments/"),
      apiFetch<InventoryTransaction[] | { results: InventoryTransaction[] }>("/api/inventory/inventory-transactions/?limit=5"),
    ])
      .then(([products, lowStockRes, expiredRes, paymentsRes, movementsRes]) => {
        if (cancelled) return;
        const productsList = unwrapList(products);
        setTotalProducts(Array.isArray(products) ? products.length : products.count ?? productsList.length);
        setLowStock(Array.isArray(lowStockRes) ? lowStockRes.length : 0);

        const expiredCount =
          typeof expiredRes?.total_count === "number"
            ? expiredRes.total_count
            : (expiredRes?.expired?.length || 0) + (expiredRes?.expiring_soon?.length || 0);
        setExpiredStock(expiredCount);

        const totalOutstanding = Number.parseFloat(paymentsRes?.total || "0");
        setOutstandingPayments(`₹${totalOutstanding.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

        setRecentMovements(unwrapList(movementsRes).slice(0, 5));
        setDashboardLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setDashboardError(err?.message || "Could not load dashboard data");
        setDashboardLoading(false);
      });

    // Fetch Sales Orders (all for accurate KPIs, display latest 5)
    setSalesOrdersLoading(true);
    setSalesOrdersError("");
    apiFetch<SaleOrder[] | { results: SaleOrder[] }>("/api/inventory/sale-orders/")
      .then((data) => {
        if (cancelled) return;
        const orders = unwrapList(data);
        setSalesOrders(orders.slice(0, 5));
        setSalesOrdersKPIs({
          total: orders.length,
          pending: orders.filter((o) => o.status === "pending").length,
          totalValue: orders
            .filter((o) => o.status !== "cancelled")
            .reduce((sum, o) => sum + Number.parseFloat(o.total_amount || "0"), 0),
        });
        setSalesOrdersLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setSalesOrdersError(err?.message || "Could not load sales orders");
        setSalesOrdersLoading(false);
      });

    // Fetch Purchase Orders (all for accurate KPIs, display latest 5)
    setPurchaseOrdersLoading(true);
    setPurchaseOrdersError("");
    apiFetch<PurchaseOrder[] | { results: PurchaseOrder[] }>("/api/inventory/purchase-orders/")
      .then((data) => {
        if (cancelled) return;
        const orders = unwrapList(data);
        setPurchaseOrders(orders.slice(0, 5));
        setPurchaseOrdersKPIs({
          total: orders.length,
          pending: orders.filter((o) => o.status === "pending").length,
          totalValue: orders
            .filter((o) => o.status !== "cancelled")
            .reduce((sum, o) => sum + Number.parseFloat(o.total_amount || "0"), 0),
        });
        setPurchaseOrdersLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setPurchaseOrdersError(err?.message || "Could not load purchase orders");
        setPurchaseOrdersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <MainLayout active="dashboard">
      {/* Top Bar */}
      <div className="flex justify-between items-center mb-10">
        <div>
          <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 to-blue-700 bg-clip-text text-transparent">
            Dashboard
          </h1>
          <p className="text-slate-600 mt-2 text-lg">
            Welcome{user?.first_name ? `, ${user.first_name}` : ""}! Here's your business overview.
          </p>
        </div>
      </div>

      {/* Dashboard Widgets */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 mb-10">
        {/* Total Products Card */}
        <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-blue-100/50 p-6 hover:shadow-xl transition-all duration-300 group">
          <div className="flex items-center justify-between mb-4">
            <span className="text-slate-500 text-sm font-medium">Total Products</span>
            <div className="w-10 h-10 bg-gradient-to-br from-blue-100 to-blue-200 rounded-xl flex items-center justify-center group-hover:from-blue-200 group-hover:to-blue-300 transition-all duration-300">
              <div className="w-4 h-4 bg-blue-500 rounded-sm"></div>
            </div>
          </div>
          <span className="text-3xl font-bold text-slate-800">
            {dashboardLoading ? (
              <span className="animate-pulse text-slate-400">...</span>
            ) : totalProducts !== null ? (
              totalProducts.toLocaleString()
            ) : (
              "--"
            )}
          </span>
        </div>

        {/* Low Stock Card */}
        <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-amber-100/50 p-6 hover:shadow-xl transition-all duration-300 group">
          <div className="flex items-center justify-between mb-4">
            <span className="text-slate-500 text-sm font-medium">Low Stock</span>
            <div className="w-10 h-10 bg-gradient-to-br from-amber-100 to-amber-200 rounded-xl flex items-center justify-center group-hover:from-amber-200 group-hover:to-amber-300 transition-all duration-300">
              <div className="w-4 h-4 bg-amber-500 rounded-sm"></div>
            </div>
          </div>
          <span className="text-3xl font-bold text-amber-600">
            {dashboardLoading ? (
              <span className="animate-pulse text-slate-400">...</span>
            ) : lowStock !== null ? (
              lowStock.toLocaleString()
            ) : (
              "--"
            )}
          </span>
        </div>

        {/* Expired/Expiring Stock Card */}
        <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-red-100/50 p-6 hover:shadow-xl transition-all duration-300 group">
          <div className="flex items-center justify-between mb-4">
            <span className="text-slate-500 text-sm font-medium">Expiring/Expired</span>
            <div className="w-10 h-10 bg-gradient-to-br from-red-100 to-red-200 rounded-xl flex items-center justify-center group-hover:from-red-200 group-hover:to-red-300 transition-all duration-300">
              <div className="w-4 h-4 bg-red-500 rounded-sm"></div>
            </div>
          </div>
          <span className="text-3xl font-bold text-red-600">
            {dashboardLoading ? (
              <span className="animate-pulse text-slate-400">...</span>
            ) : expiredStock !== null ? (
              expiredStock.toLocaleString()
            ) : (
              "--"
            )}
          </span>
        </div>

        {/* Outstanding Payments Card */}
        <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-green-100/50 p-6 hover:shadow-xl transition-all duration-300 group">
          <div className="flex items-center justify-between mb-4">
            <span className="text-slate-500 text-sm font-medium">Outstanding Payments</span>
            <div className="w-10 h-10 bg-gradient-to-br from-green-100 to-green-200 rounded-xl flex items-center justify-center group-hover:from-green-200 group-hover:to-green-300 transition-all duration-300">
              <div className="w-4 h-4 bg-green-500 rounded-sm"></div>
            </div>
          </div>
          <span className="text-3xl font-bold text-green-600">
            {dashboardLoading ? (
              <span className="animate-pulse text-slate-400">...</span>
            ) : outstandingPayments !== null ? (
              outstandingPayments
            ) : (
              "--"
            )}
          </span>
        </div>

        {/* Sales Orders Card */}
        <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-emerald-100/50 p-6 hover:shadow-xl transition-all duration-300 col-span-1">
          <div className="flex items-center justify-between mb-4">
            <span className="text-slate-500 text-sm font-medium">Sales Orders</span>
            <div className="w-10 h-10 bg-gradient-to-br from-emerald-100 to-emerald-200 rounded-xl flex items-center justify-center">
              <div className="w-4 h-4 bg-emerald-500 rounded-sm"></div>
            </div>
          </div>
          {salesOrdersLoading ? (
            <span className="animate-pulse text-slate-400 text-3xl font-bold">...</span>
          ) : salesOrdersError ? (
            <span className="text-red-600 text-sm">{salesOrdersError}</span>
          ) : (
            <div className="space-y-2">
              <span className="text-3xl font-bold text-emerald-600">{salesOrdersKPIs.total.toLocaleString()}</span>
              <div className="space-y-1">
                <div className="text-xs text-slate-500">
                  Pending: <span className="font-medium text-slate-700">{salesOrdersKPIs.pending}</span>
                </div>
                <div className="text-xs text-slate-500">
                  Total Value:{" "}
                  <span className="font-medium text-slate-700">₹{salesOrdersKPIs.totalValue.toLocaleString("en-IN")}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Purchase Orders Card */}
        <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-indigo-100/50 p-6 hover:shadow-xl transition-all duration-300 col-span-1">
          <div className="flex items-center justify-between mb-4">
            <span className="text-slate-500 text-sm font-medium">Purchase Orders</span>
            <div className="w-10 h-10 bg-gradient-to-br from-indigo-100 to-indigo-200 rounded-xl flex items-center justify-center">
              <div className="w-4 h-4 bg-indigo-500 rounded-sm"></div>
            </div>
          </div>
          {purchaseOrdersLoading ? (
            <span className="animate-pulse text-slate-400 text-3xl font-bold">...</span>
          ) : purchaseOrdersError ? (
            <span className="text-red-600 text-sm">{purchaseOrdersError}</span>
          ) : (
            <div className="space-y-2">
              <span className="text-3xl font-bold text-indigo-600">{purchaseOrdersKPIs.total.toLocaleString()}</span>
              <div className="space-y-1">
                <div className="text-xs text-slate-500">
                  Pending: <span className="font-medium text-slate-700">{purchaseOrdersKPIs.pending}</span>
                </div>
                <div className="text-xs text-slate-500">
                  Total Value:{" "}
                  <span className="font-medium text-slate-700">
                    ₹{purchaseOrdersKPIs.totalValue.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Inventory Movements Accordion */}
      <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-blue-100/50 mb-8 overflow-hidden">
        <button
          className={`w-full flex justify-between items-center px-8 py-6 focus:outline-none text-xl font-semibold transition-all duration-300 ${
            showInventory
              ? "bg-gradient-to-r from-green-50 to-blue-50 text-green-700 border-b border-green-100/50"
              : "text-slate-700 hover:bg-gradient-to-r hover:from-blue-50 hover:to-green-50 hover:text-blue-700"
          }`}
          onClick={() => setShowInventory((v) => !v)}
          aria-expanded={showInventory}
          aria-controls="inventory-accordion"
        >
          <span className="flex items-center">
            <div
              className={`w-3 h-3 rounded-full mr-4 transition-colors duration-300 ${showInventory ? "bg-green-500" : "bg-slate-300"}`}
            ></div>
            Recent Inventory Movements
          </span>
          <span className={`text-2xl transition-transform duration-300 ${showInventory ? "rotate-45" : ""}`}>+</span>
        </button>
        {showInventory && (
          <div id="inventory-accordion" className="px-8 pb-8">
            {dashboardLoading ? (
              <div className="text-slate-500 py-8 text-center">Loading...</div>
            ) : dashboardError ? (
              <div className="text-red-600 py-8 text-center">{dashboardError}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Date</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Type</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Product</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Batch</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Quantity</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentMovements.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-slate-500 text-center">
                          No recent movements
                        </td>
                      </tr>
                    ) : (
                      recentMovements.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/50 transition-colors duration-200">
                          <td className="px-4 py-4 text-slate-700">
                            {item.date ? new Date(item.date).toLocaleString() : "--"}
                          </td>
                          <td className="px-4 py-4">
                            <span
                              className={`px-3 py-1 rounded-full text-xs font-medium ${
                                item.transaction_type === "IN"
                                  ? "bg-green-100 text-green-700"
                                  : item.transaction_type === "OUT"
                                    ? "bg-amber-100 text-amber-700"
                                    : "bg-blue-100 text-blue-700"
                              }`}
                            >
                              {item.transaction_type || "--"}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-slate-700 font-medium">
                            {item.product_name || item.batch?.product?.name || "--"}
                          </td>
                          <td className="px-4 py-4 text-slate-600 text-sm">
                            {item.batch_number || item.batch?.batch_number || "--"}
                          </td>
                          <td className="px-4 py-4 text-slate-700">{item.quantity ?? "--"}</td>
                          <td className="px-4 py-4 text-slate-600 text-sm">{item.remarks || "--"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Recent Sales Orders Accordion */}
      <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-green-100/50 mb-8 overflow-hidden">
        <button
          className={`w-full flex justify-between items-center px-8 py-6 focus:outline-none text-xl font-semibold transition-all duration-300 ${
            showSales
              ? "bg-gradient-to-r from-green-50 to-emerald-50 text-green-700 border-b border-green-100/50"
              : "text-slate-700 hover:bg-gradient-to-r hover:from-green-50 hover:to-emerald-50 hover:text-green-700"
          }`}
          onClick={() => setShowSales((v) => !v)}
          aria-expanded={showSales}
          aria-controls="sales-accordion"
        >
          <span className="flex items-center">
            <div
              className={`w-3 h-3 rounded-full mr-4 transition-colors duration-300 ${showSales ? "bg-green-500" : "bg-slate-300"}`}
            ></div>
            Recent Sales Orders
          </span>
          <span className={`text-2xl transition-transform duration-300 ${showSales ? "rotate-45" : ""}`}>+</span>
        </button>
        {showSales && (
          <div id="sales-accordion" className="px-8 pb-8">
            {salesOrdersLoading ? (
              <div className="text-slate-500 py-8 text-center">Loading...</div>
            ) : salesOrdersError ? (
              <div className="text-red-600 py-8 text-center">{salesOrdersError}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Date</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Customer</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Status</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesOrders.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-slate-500 text-center">
                          No recent sales orders
                        </td>
                      </tr>
                    ) : (
                      salesOrders.map((order) => (
                        <tr key={order.id} className="hover:bg-slate-50/50 transition-colors duration-200">
                          <td className="px-4 py-4 text-slate-700">{order.order_date || "--"}</td>
                          <td className="px-4 py-4 text-slate-700 font-medium">
                            {order.customer_name || order.customer?.name || "--"}
                          </td>
                          <td className="px-4 py-4">
                            <span className="px-3 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">
                              {order.status || "--"}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-slate-700 font-semibold">₹{order.total_amount || "--"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Recent Purchase Orders Accordion */}
      <div className="bg-white/70 backdrop-blur-sm rounded-2xl shadow-lg border border-indigo-100/50 mb-8 overflow-hidden">
        <button
          className={`w-full flex justify-between items-center px-8 py-6 focus:outline-none text-xl font-semibold transition-all duration-300 ${
            showPurchase
              ? "bg-gradient-to-r from-blue-50 to-indigo-50 text-blue-700 border-b border-blue-100/50"
              : "text-slate-700 hover:bg-gradient-to-r hover:from-blue-50 hover:to-indigo-50 hover:text-blue-700"
          }`}
          onClick={() => setShowPurchase((v) => !v)}
          aria-expanded={showPurchase}
          aria-controls="purchase-accordion"
        >
          <span className="flex items-center">
            <div
              className={`w-3 h-3 rounded-full mr-4 transition-colors duration-300 ${showPurchase ? "bg-blue-500" : "bg-slate-300"}`}
            ></div>
            Recent Purchase Orders
          </span>
          <span className={`text-2xl transition-transform duration-300 ${showPurchase ? "rotate-45" : ""}`}>+</span>
        </button>
        {showPurchase && (
          <div id="purchase-accordion" className="px-8 pb-8">
            {purchaseOrdersLoading ? (
              <div className="text-slate-500 py-8 text-center">Loading...</div>
            ) : purchaseOrdersError ? (
              <div className="text-red-600 py-8 text-center">{purchaseOrdersError}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Date</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Supplier</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Status</th>
                      <th className="px-4 py-4 text-left text-sm font-semibold text-slate-600">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {purchaseOrders.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-slate-500 text-center">
                          No recent purchase orders
                        </td>
                      </tr>
                    ) : (
                      purchaseOrders.map((order) => (
                        <tr key={order.id} className="hover:bg-slate-50/50 transition-colors duration-200">
                          <td className="px-4 py-4 text-slate-700">{order.order_date || "--"}</td>
                          <td className="px-4 py-4 text-slate-700 font-medium">
                            {order.manufacturer_name || order.manufacturer?.name || "--"}
                          </td>
                          <td className="px-4 py-4">
                            <span className="px-3 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                              {order.status || "--"}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-slate-700 font-semibold">₹{order.total_amount || "--"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </MainLayout>
  );
}

export async function clientLoader() {
  if (!getAccessToken()) {
    throw redirect("/login");
  }
  return null;
}
