import { useCallback, useEffect, useState } from "react";
import MainLayout from "../components/MainLayout";
import ProductInventoryDetailModal from "../components/ProductInventoryDetailModal";
import { ConfirmDialog, StatusBadge } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import {
  apiFetch,
  getAccessToken,
  unwrapList,
  type Batch,
  type Manufacturer,
  type Product,
} from "../lib/api";

const EMPTY_PRODUCT_FORM = {
  name: "",
  generic_name: "",
  category: "",
  dosage_form: "tablet",
  pack_size: "",
  hsn_code: "",
  unit: "strip",
  mrp: "0",
  gst_rate: "12.00",
  drug_schedule: "H",
  storage_condition: "ambient",
  reorder_level: "10",
  is_active: true,
};

export default function Inventory() {
  const { user } = useAuth();
  const canManageInventory = user?.role === "admin" || user?.role === "inventory_manager";
  const isAdmin = user?.role === "admin";

  const [activeTab, setActiveTab] = useState<"products" | "batches">("products");

  // Products state
  const [products, setProducts] = useState<Product[]>([]);
  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [selectedManufacturer, setSelectedManufacturer] = useState<string>("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Batches state
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchSearch, setBatchSearch] = useState("");
  const [adjustBatch, setAdjustBatch] = useState<Batch | null>(null);
  const [adjustDelta, setAdjustDelta] = useState("");
  const [adjustRemarks, setAdjustRemarks] = useState("");
  const [adjustQcStatus, setAdjustQcStatus] = useState("approved");
  const [adjustCoa, setAdjustCoa] = useState("");
  const [adjustError, setAdjustError] = useState("");
  const [adjustSaving, setAdjustSaving] = useState(false);

  // Product modals
  const [showModal, setShowModal] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [form, setForm] = useState(EMPTY_PRODUCT_FORM);
  const [formError, setFormError] = useState("");
  const [formLoading, setFormLoading] = useState(false);

  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteProduct, setDeleteProduct] = useState<Product | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailProductId, setDetailProductId] = useState<number | null>(null);

  useEffect(() => {
    if (!getAccessToken()) return;
    apiFetch<Manufacturer[] | { results: Manufacturer[] }>("/api/inventory/manufacturers/")
      .then((data) => setManufacturers(unwrapList(data)))
      .catch(() => setError("Could not load manufacturers"));
  }, []);

  const fetchProducts = useCallback(async (manufacturerId: string, searchTerm: string) => {
    if (!getAccessToken()) return;
    setLoading(true);
    setError("");
    try {
      const url = manufacturerId
        ? `/api/inventory/products/by-manufacturer/?manufacturer=${encodeURIComponent(manufacturerId)}`
        : "/api/inventory/products/";
      const data = await apiFetch<Product[] | { results: Product[] }>(url);
      let list = unwrapList(data);
      const term = searchTerm.trim().toLowerCase();
      if (term) {
        list = list.filter(
          (p) =>
            p.name.toLowerCase().includes(term) ||
            (p.generic_name && p.generic_name.toLowerCase().includes(term)) ||
            (p.category && p.category.toLowerCase().includes(term)) ||
            (p.hsn_code && p.hsn_code.toLowerCase().includes(term))
        );
      }
      setProducts(list);
    } catch (err: any) {
      setError(err?.message || "Could not load products");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchBatches = useCallback(async () => {
    if (!getAccessToken()) return;
    setBatchesLoading(true);
    try {
      const data = await apiFetch<Batch[] | { results: Batch[] }>("/api/inventory/batches/");
      setBatches(unwrapList(data));
    } catch (err: any) {
      setError(err?.message || "Could not load batches");
    } finally {
      setBatchesLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchProducts(selectedManufacturer, search);
    }, 250);
    return () => clearTimeout(timer);
  }, [selectedManufacturer, search, fetchProducts]);

  useEffect(() => {
    if (activeTab === "batches") {
      fetchBatches();
    }
  }, [activeTab, fetchBatches]);

  function openCreateModal() {
    setEditProduct(null);
    setForm(EMPTY_PRODUCT_FORM);
    setFormError("");
    setShowModal(true);
  }

  function openEditModal(product: Product) {
    setEditProduct(product);
    setForm({
      name: product.name || "",
      generic_name: product.generic_name || "",
      category: product.category || "",
      dosage_form: product.dosage_form || "tablet",
      pack_size: product.pack_size || "",
      hsn_code: product.hsn_code || "",
      unit: product.unit || "strip",
      mrp: String(product.mrp ?? "0"),
      gst_rate: String(product.gst_rate ?? "12.00"),
      drug_schedule: product.drug_schedule || "H",
      storage_condition: product.storage_condition || "ambient",
      reorder_level: String(product.reorder_level ?? "10"),
      is_active: product.is_active,
    });
    setFormError("");
    setShowModal(true);
  }

  function handleFormChange(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const { name, value, type } = e.target;
    const fieldValue = type === "checkbox" && e.target instanceof HTMLInputElement ? e.target.checked : value;
    setForm((prev) => ({ ...prev, [name]: fieldValue }));
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setFormLoading(true);
    setFormError("");
    const payload = {
      ...form,
      mrp: Number(form.mrp || 0),
      gst_rate: Number(form.gst_rate || 0),
      reorder_level: Number(form.reorder_level || 0),
    };
    try {
      if (editProduct) {
        await apiFetch(`/api/inventory/products/${editProduct.id}/`, { method: "PATCH", body: payload });
      } else {
        await apiFetch("/api/inventory/products/", { method: "POST", body: payload });
      }
      setShowModal(false);
      fetchProducts(selectedManufacturer, search);
    } catch (err: any) {
      setFormError(err?.message || "Failed to save product");
    } finally {
      setFormLoading(false);
    }
  }

  async function confirmDelete() {
    if (!deleteProduct) return;
    setDeletingId(deleteProduct.id);
    setDeleteError("");
    try {
      await apiFetch(`/api/inventory/products/${deleteProduct.id}/`, { method: "DELETE" });
      setDeleteProduct(null);
      fetchProducts(selectedManufacturer, search);
    } catch (err: any) {
      setDeleteError(err?.message || "Failed to delete product");
    } finally {
      setDeletingId(null);
    }
  }

  function openAdjustModal(b: Batch) {
    setAdjustBatch(b);
    setAdjustDelta("");
    setAdjustRemarks("");
    setAdjustQcStatus(b.qc_status || "approved");
    setAdjustCoa(b.coa_reference || "");
    setAdjustError("");
  }

  async function handleBatchUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustBatch) return;
    setAdjustSaving(true);
    setAdjustError("");
    try {
      // Update QC status / COA if changed
      if (adjustQcStatus !== adjustBatch.qc_status || adjustCoa !== (adjustBatch.coa_reference || "")) {
        await apiFetch(`/api/inventory/batches/${adjustBatch.id}/`, {
          method: "PATCH",
          body: { qc_status: adjustQcStatus, coa_reference: adjustCoa },
        });
      }
      // Perform stock delta adjustment if non-zero
      if (adjustDelta.trim() !== "" && Number(adjustDelta) !== 0) {
        await apiFetch(`/api/inventory/batches/${adjustBatch.id}/adjust-stock/`, {
          method: "POST",
          body: { delta: Number(adjustDelta), remarks: adjustRemarks },
        });
      }
      setAdjustBatch(null);
      fetchBatches();
    } catch (err: any) {
      setAdjustError(err?.message || "Failed to update batch");
    } finally {
      setAdjustSaving(false);
    }
  }

  const filteredBatches = batches.filter((b) => {
    const q = batchSearch.trim().toLowerCase();
    return (
      !q ||
      b.batch_number.toLowerCase().includes(q) ||
      (b.product?.name || "").toLowerCase().includes(q) ||
      (b.coa_reference || "").toLowerCase().includes(q)
    );
  });

  return (
    <MainLayout active="inventory">
      <ProductInventoryDetailModal
        open={detailModalOpen}
        onClose={() => {
          setDetailModalOpen(false);
          setDetailProductId(null);
        }}
        productId={detailProductId}
      />

      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
          <div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 to-blue-700 bg-clip-text text-transparent">
              Inventory & Batch QC
            </h1>
            <p className="text-slate-600 mt-2">
              Manage pharmaceutical SKUs, GST slabs, schedules, FEFO batches, and QC quarantine.
            </p>
          </div>
          {canManageInventory && activeTab === "products" && (
            <button
              onClick={openCreateModal}
              className="px-6 py-3 bg-gradient-to-r from-blue-500 to-green-500 text-white rounded-xl shadow-lg hover:from-blue-600 hover:to-green-600 font-semibold"
            >
              + Add Product
            </button>
          )}
        </div>

        {/* Tabs */}
        <div className="flex gap-2 mb-6">
          <button
            className={`px-6 py-3 rounded-t-xl font-semibold border-b-2 ${
              activeTab === "products"
                ? "bg-gradient-to-r from-blue-100 to-green-100 text-blue-700 border-blue-500 shadow"
                : "bg-white/70 text-slate-600 border-transparent hover:bg-blue-50"
            }`}
            onClick={() => setActiveTab("products")}
          >
            Products ({products.length})
          </button>
          <button
            className={`px-6 py-3 rounded-t-xl font-semibold border-b-2 ${
              activeTab === "batches"
                ? "bg-gradient-to-r from-blue-100 to-green-100 text-blue-700 border-blue-500 shadow"
                : "bg-white/70 text-slate-600 border-transparent hover:bg-blue-50"
            }`}
            onClick={() => setActiveTab("batches")}
          >
            Batches & QC (FEFO)
          </button>
        </div>

        {activeTab === "products" ? (
          <>
            {/* Filters */}
            <div className="bg-white/70 rounded-2xl shadow border border-blue-100/50 p-6 mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">Manufacturer</label>
                <select
                  className="w-full px-4 py-2.5 border border-blue-200/50 rounded-xl bg-white text-slate-700"
                  value={selectedManufacturer}
                  onChange={(e) => setSelectedManufacturer(e.target.value)}
                >
                  <option value="">All Manufacturers</option>
                  {manufacturers.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">Search</label>
                <input
                  type="text"
                  className="w-full px-4 py-2.5 border border-blue-200/50 rounded-xl bg-white text-slate-700"
                  placeholder="Search by product name, generic salt, category, or HSN..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            {/* Products Table */}
            <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="bg-gradient-to-r from-slate-50/80 to-blue-50/80">
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">Product & Salt</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">Category / Schedule</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">HSN / GST</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">MRP / Pack</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">Reorder / Storage</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading ? (
                      <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">Loading products...</td></tr>
                    ) : error ? (
                      <tr><td colSpan={6} className="px-4 py-10 text-center text-red-600">{error}</td></tr>
                    ) : products.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No products found</td></tr>
                    ) : (
                      products.map((p) => (
                        <tr key={p.id} className="hover:bg-blue-50/30">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">{p.name}</div>
                            <div className="text-xs text-slate-500">{p.generic_name || "--"}</div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="px-2.5 py-0.5 bg-blue-100 text-blue-700 rounded-full text-xs font-medium mr-1">
                              {p.category || "--"}
                            </span>
                            {p.drug_schedule && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                                  p.drug_schedule === "H1" || p.drug_schedule === "X"
                                    ? "bg-red-100 text-red-700"
                                    : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                Sch {p.drug_schedule}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700">
                            <div>{p.hsn_code || "--"}</div>
                            <div className="text-slate-500">GST {p.gst_rate ?? "12"}%</div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">
                            <div className="font-semibold">₹{p.mrp || "0.00"} / {p.unit}</div>
                            <div className="text-slate-500">{p.pack_size || p.dosage_form || "--"}</div>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="text-slate-700">Min: {p.reorder_level ?? 10}</div>
                            {p.storage_condition === "cold_chain" && (
                              <span className="px-2 py-0.5 bg-cyan-100 text-cyan-800 rounded-full font-medium">
                                Cold Chain 2-8°C
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1.5">
                              <button
                                className="px-3 py-1 bg-blue-100 text-blue-700 rounded-md hover:bg-blue-200 text-xs font-semibold"
                                onClick={() => {
                                  setDetailProductId(p.id);
                                  setDetailModalOpen(true);
                                }}
                              >
                                View
                              </button>
                              {canManageInventory && (
                                <button
                                  className="px-3 py-1 bg-green-100 text-green-700 rounded-md hover:bg-green-200 text-xs font-semibold"
                                  onClick={() => openEditModal(p)}
                                >
                                  Edit
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  className="px-3 py-1 bg-red-100 text-red-700 rounded-md hover:bg-red-200 text-xs font-semibold"
                                  onClick={() => {
                                    setDeleteProduct(p);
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
          </>
        ) : (
          /* Batches & QC Tab */
          <div>
            <div className="bg-white/70 rounded-2xl shadow border border-blue-100/50 p-5 mb-6">
              <input
                type="text"
                value={batchSearch}
                onChange={(e) => setBatchSearch(e.target.value)}
                placeholder="Search by batch #, product name, or COA reference..."
                className="w-full px-4 py-2.5 border border-blue-200/50 rounded-xl bg-white text-slate-700"
              />
            </div>
            <div className="bg-white/70 rounded-2xl shadow-lg border border-blue-100/50 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="bg-gradient-to-r from-slate-50/80 to-blue-50/80">
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">Batch #</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">Product</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">Mfg / Exp Date</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">Available Qty</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">QC & COA</th>
                      <th className="px-4 py-3 text-left font-semibold text-slate-600">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batchesLoading ? (
                      <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">Loading batches...</td></tr>
                    ) : filteredBatches.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No batches found</td></tr>
                    ) : (
                      filteredBatches.map((b) => (
                        <tr key={b.id} className="hover:bg-blue-50/30">
                          <td className="px-4 py-3 font-mono font-semibold text-slate-800">{b.batch_number}</td>
                          <td className="px-4 py-3 font-medium text-slate-700">{b.product?.name}</td>
                          <td className="px-4 py-3 text-xs">
                            <div>Mfg: {b.manufacture_date}</div>
                            <div className={b.is_expired ? "text-red-600 font-semibold" : "text-slate-600"}>
                              Exp: {b.expiry_date} {b.is_expired ? "(EXPIRED)" : ""}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-800">{b.quantity}</td>
                          <td className="px-4 py-3 text-xs">
                            <StatusBadge status={b.qc_status || "approved"} />
                            {b.coa_reference && <div className="font-mono text-slate-500 mt-0.5">{b.coa_reference}</div>}
                          </td>
                          <td className="px-4 py-3">
                            {canManageInventory && (
                              <button
                                onClick={() => openAdjustModal(b)}
                                className="px-3 py-1 bg-indigo-100 text-indigo-700 rounded-md hover:bg-indigo-200 text-xs font-semibold"
                              >
                                Adjust / QC
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Create / Edit Product Modal */}
        {showModal && (
          <div className="fixed inset-0 flex items-center justify-center bg-black/30 backdrop-blur-sm z-50 p-4">
            <div className="bg-white text-slate-900 rounded-2xl shadow-2xl p-8 w-full max-w-xl max-h-[90vh] overflow-y-auto relative">
              <button onClick={() => setShowModal(false)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
              <h2 className="text-2xl font-bold text-slate-800 mb-5">
                {editProduct ? `Edit ${editProduct.name}` : "Add New Product"}
              </h2>
              {formError && <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-sm">{formError}</div>}
              <form onSubmit={handleSaveProduct} className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Brand / Product Name *</label>
                    <input name="name" value={form.name} onChange={handleFormChange} required className="w-full px-3 py-2 border rounded-lg" />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Generic / Salt Composition</label>
                    <input name="generic_name" value={form.generic_name} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg" />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Category</label>
                    <input name="category" value={form.category} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg" />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Dosage Form</label>
                    <select name="dosage_form" value={form.dosage_form} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg">
                      <option value="tablet">Tablet</option>
                      <option value="capsule">Capsule</option>
                      <option value="syrup">Syrup / Suspension</option>
                      <option value="injection">Injection / Vial</option>
                      <option value="ointment">Ointment / Cream</option>
                      <option value="drops">Drops</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Pack Size</label>
                    <input name="pack_size" placeholder="10x10 strips" value={form.pack_size} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg" />
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium mb-1">HSN Code</label>
                    <input name="hsn_code" value={form.hsn_code} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Unit</label>
                    <input name="unit" value={form.unit} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg" />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">MRP (₹)</label>
                    <input type="number" min={0} step="0.01" name="mrp" value={form.mrp} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg" />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">GST %</label>
                    <select name="gst_rate" value={form.gst_rate} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg">
                      <option value="0.00">0%</option>
                      <option value="5.00">5%</option>
                      <option value="12.00">12%</option>
                      <option value="18.00">18%</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Drug Schedule</label>
                    <select name="drug_schedule" value={form.drug_schedule} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg">
                      <option value="OTC">OTC</option>
                      <option value="H">Schedule H</option>
                      <option value="H1">Schedule H1</option>
                      <option value="X">Schedule X</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Storage</label>
                    <select name="storage_condition" value={form.storage_condition} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg">
                      <option value="ambient">Ambient (15-25°C)</option>
                      <option value="cold_chain">Cold Chain (2-8°C)</option>
                      <option value="controlled">Controlled (&lt;25°C Dry)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Reorder Level</label>
                    <input type="number" min={0} name="reorder_level" value={form.reorder_level} onChange={handleFormChange} className="w-full px-3 py-2 border rounded-lg" />
                  </div>
                </div>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="is_active" checked={form.is_active} onChange={handleFormChange} />
                  Active SKU
                </label>
                <div className="flex justify-end gap-3 pt-4">
                  <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                  <button type="submit" disabled={formLoading} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50">
                    {formLoading ? "Saving..." : "Save Product"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Batch Adjust Stock & QC Modal */}
        {adjustBatch && (
          <div className="fixed inset-0 flex items-center justify-center bg-black/30 backdrop-blur-sm z-50 p-4">
            <div className="bg-white text-slate-900 rounded-2xl shadow-2xl p-8 w-full max-w-md relative">
              <button onClick={() => setAdjustBatch(null)} className="absolute top-4 right-4 text-slate-400 text-2xl">×</button>
              <h2 className="text-xl font-bold text-slate-800 mb-1">Batch {adjustBatch.batch_number}</h2>
              <p className="text-xs text-slate-500 mb-4">
                {adjustBatch.product?.name} · Current Qty: <span className="font-bold text-slate-800">{adjustBatch.quantity}</span>
              </p>
              {adjustError && <div className="mb-3 p-2 bg-red-50 text-red-700 text-sm rounded">{adjustError}</div>}
              <form onSubmit={handleBatchUpdate} className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1">QC Status</label>
                    <select value={adjustQcStatus} onChange={(e) => setAdjustQcStatus(e.target.value)} className="w-full px-3 py-2 border rounded-lg">
                      <option value="approved">QC Approved</option>
                      <option value="quarantined">Quarantined (Hold)</option>
                      <option value="recalled">Recalled</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">COA Reference</label>
                    <input value={adjustCoa} onChange={(e) => setAdjustCoa(e.target.value)} placeholder="COA-2026-..." className="w-full px-3 py-2 border rounded-lg font-mono" />
                  </div>
                </div>
                <div className="border-t pt-3">
                  <label className="block font-medium mb-1">Stock Adjustment Delta (optional, e.g. -2 or +5)</label>
                  <input type="number" step={1} value={adjustDelta} onChange={(e) => setAdjustDelta(e.target.value)} placeholder="0 (no change)" className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Adjustment Reason / Remarks</label>
                  <input value={adjustRemarks} onChange={(e) => setAdjustRemarks(e.target.value)} placeholder="Breakage, recount, sample write-off..." className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div className="flex justify-end gap-3 pt-3">
                  <button type="button" onClick={() => setAdjustBatch(null)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium">Cancel</button>
                  <button type="submit" disabled={adjustSaving} className="px-5 py-2 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50">
                    {adjustSaving ? "Saving..." : "Apply Update"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        <ConfirmDialog
          open={!!deleteProduct}
          title="Delete Product"
          message={
            <>
              Are you sure you want to delete{" "}
              <span className="font-semibold text-red-600">{deleteProduct?.name}</span>?
            </>
          }
          loading={deletingId === deleteProduct?.id}
          error={deleteError}
          onCancel={() => setDeleteProduct(null)}
          onConfirm={confirmDelete}
        />
      </div>
    </MainLayout>
  );
}
